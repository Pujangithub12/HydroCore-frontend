/**
 * Scheduling logic for the Gantt planner: task tree (groups / sub-tasks), roll-ups,
 * finish-to-start dependencies, auto-scheduling and the critical path.
 * Dates are yyyy-mm-dd; a task occupies every day from startDate to endDate inclusive.
 */
import type { Task } from "./types";
import { addDays, daysBetween, parseDate } from "./utils";

export type GanttRow = { task: Task; depth: number; wbs: string; hasChildren: boolean };

export const isMilestone = (t: Task) => t.kind === "milestone";
export const hasDates = (t: Task) => !!parseDate(t.startDate) && !!parseDate(t.endDate);

const byOrder = (a: Task, b: Task) =>
  (a.order ?? 1e9) - (b.order ?? 1e9) ||
  (a.startDate ?? "").localeCompare(b.startDate ?? "") ||
  a.createdAt.localeCompare(b.createdAt);

/** Children of each task, sorted; key "" holds the top-level tasks. Orphans go to the top level. */
export function childrenMap(tasks: Task[]) {
  const ids = new Set(tasks.map((t) => t.id));
  const map = new Map<string, Task[]>();
  for (const t of tasks) {
    const p = t.parentId && ids.has(t.parentId) && t.parentId !== t.id ? t.parentId : "";
    if (!map.has(p)) map.set(p, []);
    map.get(p)!.push(t);
  }
  for (const list of map.values()) list.sort(byOrder);
  return map;
}

/** Every task below `id` (children, grandchildren…). */
export function descendants(tasks: Task[], id: string): Task[] {
  const kids = childrenMap(tasks);
  const out: Task[] = [];
  const seen = new Set<string>();
  const walk = (pid: string) => {
    for (const c of kids.get(pid) ?? []) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      out.push(c);
      walk(c.id);
    }
  };
  walk(id);
  return out;
}

/**
 * Groups take their dates and progress from their sub-tasks:
 * start = earliest child start, finish = latest child finish, progress = duration-weighted.
 */
export function rollup(tasks: Task[]): Task[] {
  const kids = childrenMap(tasks);
  const out = new Map<string, Task>();
  const visiting = new Set<string>();

  const calc = (t: Task): { t: Task; work: number; done: number } => {
    const children = kids.get(t.id) ?? [];
    if (!children.length || visiting.has(t.id)) {
      const work = isMilestone(t) || !hasDates(t) ? 0 : daysBetween(t.startDate, t.endDate) + 1;
      out.set(t.id, t);
      return { t, work, done: (work * Number(t.progress || 0)) / 100 };
    }
    visiting.add(t.id);
    const parts = children.map(calc);
    visiting.delete(t.id);
    const dated = parts.filter((p) => hasDates(p.t));
    const work = parts.reduce((s, p) => s + p.work, 0);
    const done = parts.reduce((s, p) => s + p.done, 0);
    const milestonesDone = parts.every((p) => Number(p.t.progress || 0) >= 100);
    const rolled: Task = {
      ...t,
      kind: "task",
      startDate: dated.length ? dated.reduce((m, p) => (p.t.startDate < m ? p.t.startDate : m), dated[0].t.startDate) : t.startDate,
      endDate: dated.length ? dated.reduce((m, p) => (p.t.endDate > m ? p.t.endDate : m), dated[0].t.endDate) : t.endDate,
      progress: work ? Math.round((done / work) * 1000) / 10 : milestonesDone ? 100 : 0,
    };
    out.set(t.id, rolled);
    return { t: rolled, work, done };
  };

  for (const t of kids.get("") ?? []) calc(t);
  return tasks.map((t) => out.get(t.id) ?? t);
}

/** Rows in display order, skipping the insides of collapsed groups. */
export function flatten(tasks: Task[], collapsed: Set<string> = new Set()): GanttRow[] {
  const kids = childrenMap(tasks);
  const rows: GanttRow[] = [];
  const seen = new Set<string>();
  const walk = (pid: string, depth: number, prefix: string) => {
    (kids.get(pid) ?? []).forEach((t, i) => {
      if (seen.has(t.id)) return;
      seen.add(t.id);
      const wbs = prefix ? `${prefix}.${i + 1}` : String(i + 1);
      const hasChildren = (kids.get(t.id) ?? []).length > 0;
      rows.push({ task: t, depth, wbs, hasChildren });
      if (hasChildren && !collapsed.has(t.id)) walk(t.id, depth + 1, wbs);
    });
  };
  walk("", 0, "");
  return rows;
}

/** Tasks matching `keep`, plus the groups they sit in (so the tree still makes sense). */
export function withAncestors(tasks: Task[], keep: (t: Task) => boolean): Task[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const ids = new Set<string>();
  for (const t of tasks) {
    if (!keep(t)) continue;
    let cur: Task | undefined = t;
    while (cur && !ids.has(cur.id)) {
      ids.add(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
  }
  return tasks.filter((t) => ids.has(t.id));
}

/** Gap in days a successor must leave after a predecessor's finish. */
const lag = (pred: Task) => (isMilestone(pred) ? 0 : 1);

/** Earliest start a task may have given its predecessors, or undefined if it has none. */
function earliestStart(t: Task, byId: Map<string, Task>) {
  let min: string | undefined;
  for (const pid of t.dependencies ?? []) {
    const p = byId.get(pid);
    if (!p || !hasDates(p)) continue;
    const s = addDays(p.endDate, lag(p));
    if (!min || s > min) min = s;
  }
  return min;
}

/** True when the successor starts before its predecessor allows. */
export function violates(pred: Task, succ: Task) {
  return hasDates(pred) && hasDates(succ) && succ.startDate < addDays(pred.endDate, lag(pred));
}

/** Would making `to` depend on `from` create a loop? */
export function createsCycle(tasks: Task[], from: string, to: string) {
  if (from === to) return true;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const stack = [from];
  const seen = new Set<string>();
  while (stack.length) {
    const id = stack.pop()!;
    if (id === to) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(byId.get(id)?.dependencies ?? []));
  }
  return false;
}

/**
 * Apply `patches`, then push any dependent task that now starts too early forward,
 * keeping its duration. Returns every change to save (the given ones plus the pushes).
 */
export function autoSchedule(tasks: Task[], patches: Record<string, Partial<Task>>): Record<string, Partial<Task>> {
  const byId = new Map(tasks.map((t) => [t.id, { ...t, ...(patches[t.id] ?? {}) }]));
  const changes: Record<string, Partial<Task>> = { ...patches };
  const parents = new Set(tasks.map((t) => t.parentId).filter(Boolean));
  for (let pass = 0; pass < tasks.length + 1; pass++) {
    let moved = false;
    for (const t of byId.values()) {
      if (parents.has(t.id) || !hasDates(t) || !t.dependencies?.length) continue;
      const min = earliestStart(t, byId);
      if (!min || t.startDate >= min) continue;
      const shift = daysBetween(t.startDate, min);
      const next = { ...t, startDate: min, endDate: addDays(t.endDate, shift) };
      byId.set(t.id, next);
      changes[t.id] = { ...(changes[t.id] ?? {}), startDate: next.startDate, endDate: next.endDate };
      moved = true;
    }
    if (!moved) break;
  }
  return changes;
}

/**
 * Critical path: tasks with no slack, i.e. any delay to them delays the project finish.
 * Uses the dependency links between real tasks (groups are ignored).
 */
export function criticalPath(tasks: Task[]): Set<string> {
  const parents = new Set(tasks.map((t) => t.parentId).filter(Boolean));
  const work = tasks.filter((t) => !parents.has(t.id) && hasDates(t));
  if (!work.length) return new Set();
  const byId = new Map(work.map((t) => [t.id, t]));
  const base = work.reduce((m, t) => (t.startDate < m ? t.startDate : m), work[0].startDate);
  const idx = (d: string) => daysBetween(base, d);
  const projectEnd = Math.max(...work.map((t) => idx(t.endDate)));

  const successors = new Map<string, Task[]>();
  for (const t of work)
    for (const p of t.dependencies ?? []) {
      if (!byId.has(p)) continue;
      if (!successors.has(p)) successors.set(p, []);
      successors.get(p)!.push(t);
    }

  // Latest finish (day index) each task can have without delaying the project.
  const lateFinish = new Map<string, number>();
  const visiting = new Set<string>();
  const lf = (t: Task): number => {
    if (lateFinish.has(t.id)) return lateFinish.get(t.id)!;
    if (visiting.has(t.id)) return projectEnd;
    visiting.add(t.id);
    let v = projectEnd;
    for (const s of successors.get(t.id) ?? []) {
      const lateStart = lf(s) - (isMilestone(s) ? 0 : daysBetween(s.startDate, s.endDate));
      v = Math.min(v, lateStart - lag(t));
    }
    visiting.delete(t.id);
    lateFinish.set(t.id, v);
    return v;
  };
  const out = new Set<string>();
  for (const t of work) if (lf(t) - idx(t.endDate) <= 0) out.add(t.id);
  return out;
}

/** New `order` values so `list` keeps its current sequence; returns only rows that change. */
export function renumber(list: Task[]): Record<string, Partial<Task>> {
  const out: Record<string, Partial<Task>> = {};
  list.forEach((t, i) => {
    if (t.order !== i) out[t.id] = { order: i };
  });
  return out;
}
