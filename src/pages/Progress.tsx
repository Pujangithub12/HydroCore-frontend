import { useCallback, useState } from "react";
import { useApp } from "../context";
import { useCollection } from "../useCollection";
import type { Task, TaskCategory } from "../types";
import {
  CATEGORY_COLOR,
  TASK_CATEGORIES,
  fmtDate,
  plannedPct,
  taskDuration,
} from "../utils";
import { confirmDelete } from "../confirm";
import { autoSchedule, childrenMap, createsCycle, descendants, flatten, isMilestone, rollup, withAncestors } from "../gantt";
import Modal from "../components/Modal";
import RecordForm, { type Field, type Values } from "../components/RecordForm";
import GanttPlanner from "../components/GanttPlanner";
import { Badge, Empty, NeedProject, Tabs } from "../components/ui";

type View = "gantt" | "table";

export default function Progress() {
  const { project } = useApp();
  const filter = project ? { projectId: project.id } : null;
  const { rows, create, update, remove, error } = useCollection("tasks", filter);
  const contractors = useCollection("contractors", filter).rows;
  const [view, setView] = useState<View>("gantt");
  const [cat, setCat] = useState<TaskCategory | "">("");
  const [editing, setEditing] = useState<Task | "new" | null>(null);
  const [quick, setQuick] = useState<Record<string, number>>({});
  const keep = useCallback((t: Task) => !cat || t.category === cat, [cat]);

  if (!project) return <NeedProject />;

  const contractorName = (id?: string) => contractors.find((c) => c.id === id)?.name ?? "—";
  const kids = childrenMap(rows);
  const isGroup = (id: string) => (kids.get(id) ?? []).length > 0;

  // ------------------------------------------------------------ saving
  const saveChanges = async (changes: Record<string, Partial<Task>>) => {
    await Promise.all(Object.entries(changes).map(([id, patch]) => update(id, patch)));
  };

  const deleteTask = async (t: Task) => {
    const below = descendants(rows, t.id);
    const what = below.length
      ? `“${t.name}” and its ${below.length} sub-task${below.length > 1 ? "s" : ""}`
      : `“${t.name}”`;
    if (!(await confirmDelete(what))) return;
    const gone = new Set([t.id, ...below.map((b) => b.id)]);
    for (const b of [...below].reverse()) await remove(b.id);
    await remove(t.id);
    // drop links that pointed at the deleted tasks
    const fixes = rows
      .filter((r) => !gone.has(r.id) && (r.dependencies ?? []).some((d) => gone.has(d)))
      .map((r) => update(r.id, { dependencies: (r.dependencies ?? []).filter((d) => !gone.has(d)) }));
    await Promise.all(fixes);
  };

  // ------------------------------------------------------------ details form
  const current = editing && editing !== "new" ? editing : null;
  const group = current ? isGroup(current.id) : false;
  const blocked = new Set(current ? [current.id, ...descendants(rows, current.id).map((d) => d.id)] : []);
  const fields: Field[] = [
    { name: "name", label: group ? "Group name" : "Task name", required: true, placeholder: "e.g. Headworks: diversion weir concreting", full: true },
    ...(group
      ? []
      : ([
          {
            name: "kind",
            label: "Type",
            type: "select",
            required: true,
            options: [
              { value: "task", label: "Task (has a duration)" },
              { value: "milestone", label: "Milestone (a single date)" },
            ],
          },
        ] as Field[])),
    { name: "category", label: "Category", type: "select", required: true, options: TASK_CATEGORIES },
    {
      name: "parentId",
      label: "Part of (group)",
      type: "select",
      options: rows.filter((r) => !blocked.has(r.id) && !isMilestone(r)).map((r) => ({ value: r.id, label: r.name })),
      emptyLabel: "— None (top level) —",
      help: "Choose a task to put this one under it. That task becomes a group.",
    },
    { name: "contractorId", label: "Contractor", type: "select", options: contractors.map((c) => ({ value: c.id, label: c.name })) },
    ...(group
      ? []
      : ([
          { name: "startDate", label: "Start", type: "date", required: true },
          { name: "endDate", label: "Finish", type: "date", required: true, showIf: (v: Values) => v.kind !== "milestone" },
          { name: "progress", label: "Progress (%)", type: "number", min: 0, max: 100, required: true },
          {
            name: "dependencies",
            label: "Starts after (predecessors)",
            type: "checklist",
            options: rows
              .filter((r) => !blocked.has(r.id) && !isGroup(r.id) && !(current && createsCycle(rows, r.id, current.id)))
              .sort((a, b) => a.startDate.localeCompare(b.startDate))
              .map((r) => ({ value: r.id, label: `${r.name} (finishes ${fmtDate(r.endDate)})` })),
          },
        ] as Field[])),
    { name: "notes", label: "Notes", type: "textarea" },
  ];
  const validate = (v: Values) => {
    if (!group && v.kind !== "milestone" && String(v.endDate) < String(v.startDate)) return "Finish date is before start date";
    const p = Number(v.progress);
    if (!group && (p < 0 || p > 100)) return "Progress must be between 0 and 100";
  };

  const saveQuick = async (t: Task) => {
    const p = quick[t.id];
    if (p == null || p === t.progress) return;
    await update(t.id, { progress: Math.min(Math.max(p, 0), 100) });
    setQuick(({ [t.id]: _drop, ...rest }) => {
      void _drop;
      return rest;
    });
  };

  const tableRows = flatten(withAncestors(rollup(rows), keep));

  return (
    <>
      {error && <p className="form-error">{error}</p>}
      <div className="filters progress-filters">
        <Tabs
          tabs={[
            { value: "gantt" as const, label: "Gantt chart" },
            { value: "table" as const, label: "Activity list" },
          ]}
          value={view}
          onChange={setView}
        />
        <select value={cat} onChange={(e) => setCat(e.target.value as TaskCategory | "")} aria-label="Category">
          <option value="">All categories</option>
          {TASK_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        <button className="btn primary progress-add" onClick={() => setEditing("new")}>
          + Add activity
        </button>
      </div>

      {view === "gantt" ? (
        <div className="card gp-card">
          <GanttPlanner
            tasks={rows}
            contractors={contractors}
            keep={cat ? keep : undefined}
            defaultCategory={cat || "civil"}
            onSave={saveChanges}
            onCreate={(data) => create({ ...data, projectId: project.id })}
            onDelete={deleteTask}
            onOpen={(t) => setEditing(rows.find((r) => r.id === t.id) ?? t)}
          />
        </div>
      ) : !tableRows.length ? (
        <Empty>No activities yet. Add them here or in the Gantt chart.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Activity</th>
                <th>Contractor</th>
                <th>Start</th>
                <th>Finish</th>
                <th className="num">Days</th>
                <th>Progress</th>
                <th>Plan</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {tableRows.map(({ task: t, depth, wbs, hasChildren }) => {
                const ms = isMilestone(t);
                const planned = plannedPct(t);
                const late = !ms && t.progress < 100 && t.progress + 0.5 < planned;
                return (
                  <tr key={t.id} className={hasChildren ? "group-row" : ""}>
                    <td className="muted">{wbs}</td>
                    <td style={{ paddingLeft: 12 + depth * 20 }}>
                      {ms ? (
                        <span className="gp-ms-icon">◆</span>
                      ) : (
                        <span className="dot" style={{ background: hasChildren ? "#3d4450" : CATEGORY_COLOR[t.category] }} />
                      )}{" "}
                      {hasChildren ? <strong>{t.name}</strong> : t.name}
                      {t.notes && <div className="muted small">{t.notes}</div>}
                    </td>
                    <td>{t.contractorId ? contractorName(t.contractorId) : "—"}</td>
                    <td>{fmtDate(t.startDate)}</td>
                    <td>{ms ? "—" : fmtDate(t.endDate)}</td>
                    <td className="num">{ms ? "0" : taskDuration(t)}</td>
                    <td>
                      {hasChildren ? (
                        <span>{Math.round(t.progress)}%</span>
                      ) : (
                        <div className="quick-progress">
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            value={quick[t.id] ?? t.progress}
                            onChange={(e) => setQuick((q) => ({ ...q, [t.id]: Number(e.target.value) }))}
                            onMouseUp={() => saveQuick(t)}
                            onTouchEnd={() => saveQuick(t)}
                            onKeyUp={() => saveQuick(t)}
                            aria-label={`Progress of ${t.name}`}
                          />
                          <span>{quick[t.id] ?? t.progress}%</span>
                        </div>
                      )}
                    </td>
                    <td>
                      {t.progress >= 100 ? (
                        <Badge tone="good">Done</Badge>
                      ) : late ? (
                        <Badge tone="critical">Behind ({Math.round(planned)}% planned)</Badge>
                      ) : (
                        <Badge tone="info">On track</Badge>
                      )}
                    </td>
                    <td>
                      <div className="row-actions">
                        <button className="btn small ghost" onClick={() => setEditing(rows.find((r) => r.id === t.id) ?? t)}>
                          Edit
                        </button>
                        <button className="btn small danger-ghost" onClick={() => deleteTask(t)}>
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <Modal title={editing === "new" ? "Add activity" : group ? "Edit group" : "Edit activity"} onClose={() => setEditing(null)}>
          <RecordForm
            fields={fields}
            validate={validate}
            initial={
              editing === "new"
                ? { kind: "task", category: cat || "civil", progress: 0, dependencies: [] }
                : { ...editing, kind: editing.kind ?? "task", dependencies: editing.dependencies ?? [] }
            }
            onCancel={() => setEditing(null)}
            onSubmit={async (v) => {
              const data = { ...(v as Partial<Task>), projectId: project.id };
              if (data.kind === "milestone") data.endDate = data.startDate;
              const parentChanged = editing === "new" || (editing.parentId ?? "") !== (data.parentId ?? "");
              if (parentChanged) data.order = (kids.get(data.parentId ?? "") ?? []).length;
              if (editing === "new") {
                const made = await create(data);
                const pushed = autoSchedule([...rows, made], {});
                await saveChanges(pushed);
              } else {
                // save the edit, then push any task that now has to start later
                await saveChanges(autoSchedule(rows, { [editing.id]: data }));
              }
              setEditing(null);
            }}
          />
        </Modal>
      )}
    </>
  );
}
