import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Construction, Plus, Printer, Trash2, X } from "lucide-react";
import "../runningBill.css";
import "../inventory.css";
import "../construction.css";
import { useApp } from "../context";
import { useCollection } from "../useCollection";
import { records } from "../api";
import type { Base, DailyHeader, EquipmentLine, EquipmentSheet, ManpowerLine, ManpowerSheet, WorksItem, WorksSheet } from "../types";
import { newItemId } from "../billCalc";
import { UNITS } from "../inventoryCalc";
import {
  CONDITIONS,
  MANPOWER_CATEGORIES,
  STARTER_EQUIPMENT,
  SECTIONS,
  STATUSES,
  STRUCTURES,
  calcWorks,
  categoryKey,
  daysInMonth,
  equipmentCum,
  fmtMonth,
  manHrsOf,
  manpowerCum,
  nextEquipmentFrom,
  nextManpowerFrom,
  nextWorksFrom,
  prevMonthsQty,
  utilizationOf,
} from "../constructionCalc";
import InventoryPage from "./Inventory";
import { askConfirm } from "../confirm";
import { printDoc } from "../print";
import { fmtDate, today } from "../utils";
import { gridKeys } from "../sheetGrid";
import Num from "../components/NumCell";
import HalfScrollBar from "../components/HalfScrollBar";
import SheetFilterBar, { DailyPeriodSummary } from "../components/SheetFilterBar";
import { NO_FILTER, focusRow, inPeriodOf, isRanged, matchesWords, periodOf, periodSums, type DailyPeriod, type SheetFilter } from "../sheetFilter";
import HelpButton, { EquipmentHelp, ManpowerHelp, WorksHelp } from "../components/ConstructionHelp";
import { Empty, NeedProject } from "../components/ui";

/** Tab id of a sheet not saved yet. */
const NEW = "__new";
const MANPOWER = "manpower";
const EQUIPMENT = "equipment";
const INVENTORY = "inventory";
/** The tabs of each area: one per structure, then the daily records (as in the DSR workbook). */
const PARTS = [
  ...STRUCTURES.map((s) => ({ id: s.id as string, label: s.label as string })),
  { id: MANPOWER, label: "Manpower Deployed" },
  { id: EQUIPMENT, label: "Equipment Deployed" },
  { id: INVENTORY, label: "Material Inventory" },
];
/** Weir, Desander and Gravel Trap are headworks structures: Penstock and Powerhouse have only the daily records. */
const partsOf = (section: string) => (section === "headworks" ? PARTS : PARTS.filter((p) => !STRUCTURES.some((s) => s.id === p.id)));

const fmtNum = (n: number | null | undefined) => (n == null ? "" : n.toLocaleString("en-IN", { maximumFractionDigits: 3 }));
const fmtMoney = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const fmtPct = (n: number) => `${(n * 100).toLocaleString("en-IN", { maximumFractionDigits: 1, minimumFractionDigits: 1 })}%`;
const dd = (d: number) => String(d).padStart(2, "0");
/** A day of a "YYYY-MM" month as a date: { label: "01 Dec", weekday: "Tue", full: "Tue, 01 Dec 2026" }. */
const dayOf = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y || 2000, (m || 1) - 1, n);
  return {
    label: d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }),
    weekday: d.toLocaleDateString("en-GB", { weekday: "short" }),
    full: d.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric" }),
  };
};
const statusClass = (s?: string) => `hw-st-${(s ?? "").toLowerCase().replace(/\s+/g, "-")}`;
/** Equipment condition colours: Working green, Idle amber, Breakdown red, Under Maintenance blue. */
const conditionClass = (c?: string) => `hw-cond-${(c ?? "").toLowerCase().replace(/\s+/g, "-")}`;

/** Ask before unsaved changes are thrown away. */
async function leaveOk(dirtyRef: { current: boolean }) {
  if (!dirtyRef.current) return true;
  const ok = await askConfirm({
    title: "Leave without saving?",
    message: "You have unsaved changes on this sheet. They will be lost.",
    confirmLabel: "Leave without saving",
    cancelLabel: "Keep editing",
    danger: true,
  });
  if (ok) dirtyRef.current = false;
  return ok;
}

export default function ConstructionActivitiesPage() {
  const { project } = useApp();
  const [section, setSection] = useState<string>(SECTIONS[0].id);
  const [part, setPart] = useState<string>(STRUCTURES[0].id);
  const dirtyRef = useRef(false);

  if (!project) return <NeedProject />;

  const sectionLabel = SECTIONS.find((s) => s.id === section)?.label ?? section;
  const partLabel = PARTS.find((p) => p.id === part)?.label ?? part;
  const go = async (s: string, wanted: string) => {
    // an area without the open tab opens on its first one
    const p = partsOf(s).some((x) => x.id === wanted) ? wanted : partsOf(s)[0]!.id;
    if ((s === section && p === part) || !(await leaveOk(dirtyRef))) return;
    setSection(s);
    setPart(p);
  };

  return (
    <>
      <div className="hw-top">
        <h1>
          <Construction size={22} aria-hidden /> Construction Activities
        </h1>
        <div className="hw-sections" role="tablist" aria-label="Construction area">
          {SECTIONS.map((s) => (
            <button key={s.id} role="tab" aria-selected={section === s.id} className={`hw-section ${section === s.id ? "on" : ""}`} onClick={() => void go(s.id, part)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <div className="tabs hw-parts" role="tablist" aria-label={`${sectionLabel} sheets`}>
        {partsOf(section).map((p) => (
          <button key={p.id} role="tab" aria-selected={part === p.id} className={`tab ${part === p.id ? "active" : ""}`} onClick={() => void go(section, p.id)}>
            {p.label}
          </button>
        ))}
      </div>
      {part === MANPOWER ? (
        <ManpowerPart key={section} projectId={project.id} section={section} where={sectionLabel} dirtyRef={dirtyRef} />
      ) : part === EQUIPMENT ? (
        <EquipmentPart key={section} projectId={project.id} section={section} where={sectionLabel} dirtyRef={dirtyRef} />
      ) : part === INVENTORY ? (
        <InventoryPage key={section} section={section} where={`${sectionLabel} — Central Store`} dirtyRef={dirtyRef} />
      ) : (
        <WorksPart
          key={`${section}/${part}`}
          projectId={project.id}
          section={section}
          structure={part}
          label={partLabel}
          where={`${sectionLabel} — ${partLabel}`}
          dirtyRef={dirtyRef}
        />
      )}
    </>
  );
}

/** Section ids sheets were saved under before a tab was renamed ("Construction" became "Headworks"). */
const OLD_SECTION_ID: Record<string, string> = { headworks: "construction" };

/** Sheets saved under a section's old id are moved to its new id the first time the tab opens. */
function useMoveOldSection(name: "worksProgress" | "manpower", filter: Record<string, string>, section: string, reload: () => Promise<void>) {
  const oldId = OLD_SECTION_ID[section];
  const old = useCollection(name, oldId ? { ...filter, section: oldId } : null);
  useEffect(() => {
    if (!old.rows.length) return;
    void Promise.all(old.rows.map((r) => records.update(name, r.id, { section }))).then(() => reload());
  }, [old.rows, name, section, reload]);
}

/** The sheet tabs of one part: the saved sheets, a new unsaved one, and + for the next. */
function useSheetTabs<T extends Base>(rows: T[], order: (a: T, b: T) => number, make: (latest?: T) => T, dirtyRef: { current: boolean }) {
  const [active, setActive] = useState("");
  const [draft, setDraft] = useState<T | null>(null);
  const tabs = [...rows].sort(order);
  const latest = tabs[tabs.length - 1];
  const current = active === NEW && draft ? NEW : rows.some((r) => r.id === active) ? active : (latest?.id ?? (draft ? NEW : ""));
  const open = current === NEW ? draft : (tabs.find((r) => r.id === current) ?? null);
  return {
    tabs,
    draft,
    current,
    open,
    goTo: async (tab: string) => {
      if (tab === current || !(await leaveOk(dirtyRef))) return;
      if (current === NEW) setDraft(null);
      setActive(tab);
    },
    addNew: async () => {
      if (!(await leaveOk(dirtyRef))) return;
      setDraft(make(latest));
      setActive(NEW);
    },
    discardNew: async () => {
      if (current === NEW && !(await leaveOk(dirtyRef))) return;
      setDraft(null);
      if (active === NEW) setActive("");
    },
    saved: (id: string) => {
      dirtyRef.current = false;
      setDraft(null);
      setActive(id);
    },
  };
}

function SheetTabs<T extends Base>({
  t,
  label,
  name,
  addTitle,
  show,
}: {
  t: ReturnType<typeof useSheetTabs<T>>;
  label: (s: T) => string;
  name: string;
  addTitle: string;
  /** Only these sheets get a tab (the open one always does), e.g. the days in the period chosen. */
  show?: (s: T) => boolean;
}) {
  return (
    <div className="rb-sheets">
      <div className="rb-sheet-list" role="tablist" aria-label={name}>
        {t.tabs.filter((s) => !show || show(s) || s.id === t.current).map((s) => (
          <button key={s.id} role="tab" aria-selected={t.current === s.id} className={`rb-sheet ${t.current === s.id ? "on" : ""}`} onClick={() => void t.goTo(s.id)}>
            {label(s)}
          </button>
        ))}
        {t.draft && (
          <span className={`rb-sheet rb-sheet-new ${t.current === NEW ? "on" : ""}`}>
            <button role="tab" aria-selected={t.current === NEW} onClick={() => void t.goTo(NEW)}>
              {label(t.draft)} <em>not saved</em>
            </button>
            <button className="rb-sheet-x" aria-label="Discard the new sheet" title="Discard the new sheet" onClick={() => void t.discardNew()}>
              <X size={13} />
            </button>
          </span>
        )}
        <button className="rb-sheet-add" aria-label={addTitle} title={addTitle} onClick={() => void t.addNew()}>
          <Plus size={17} />
        </button>
      </div>
    </div>
  );
}

/** Editing state shared by both editors: the draft, whether it is saved, and the warning on leaving. */
function useDraft<T>(initial: T, isNew: boolean, dirtyRef: { current: boolean }) {
  const [value, setValue] = useState(initial);
  const [dirty, setDirty] = useState(isNew);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty, dirtyRef]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  return {
    value,
    dirty,
    saving,
    error,
    note,
    setError,
    edit: (patch: Partial<T>) => {
      setValue((v) => ({ ...v, ...patch }));
      setDirty(true);
      setNote("");
    },
    save: async (run: () => Promise<T>) => {
      setSaving(true);
      try {
        setValue(await run());
        setDirty(false);
        setNote("Saved");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save");
      } finally {
        setSaving(false);
      }
    },
  };
}

/** Strip the fields the server keeps, then create or update. */
async function store<T extends Base>(d: T, col: { create: (x: Partial<T>) => Promise<T>; update: (id: string, x: Partial<T>) => Promise<T> }) {
  const { id, createdAt, updatedAt, ...data } = d;
  void createdAt;
  void updatedAt;
  return id ? col.update(id, data as Partial<T>) : col.create(data as Partial<T>);
}

function EditorHead({
  title,
  d,
  onPrint,
  onSave,
  extra,
  help,
}: {
  /** Left out on the monthly sheets: the tabs above already say which one it is. */
  title?: string;
  /** The "?" button's text: how the tab works and its formulas. */
  help?: { title: string; body: ReactNode };
  d: { dirty: boolean; note: string; saving: boolean; error: string };
  onPrint: () => void;
  onSave: () => void;
  extra?: ReactNode;
}) {
  return (
    <>
      <div className="page-header hw-head">
        <div>
          {title && <h2>{title}</h2>}
          <p className="muted">{d.dirty ? d.note || "Unsaved changes" : d.note || "All changes saved"}</p>
        </div>
        <div className="page-actions">
          {extra}
          <button className="btn ghost" onClick={onPrint}>
            <Printer size={16} /> Print
          </button>
          {help && <HelpButton title={help.title}>{help.body}</HelpButton>}
          <button className="btn primary" onClick={onSave} disabled={d.saving || !d.dirty}>
            {d.saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
      {d.error && <p className="form-error">{d.error}</p>}
    </>
  );
}

function Section({
  step,
  title,
  hint,
  children,
  extra,
  className = "",
}: {
  step: number;
  title: string;
  hint: ReactNode;
  children: ReactNode;
  extra?: ReactNode;
  className?: string;
}) {
  return (
    <section className={`card rb-section ${className}`}>
      <div className="rb-section-head">
        <span className="rb-step">{step}</span>
        <div>
          <h2>{title}</h2>
          <p className="muted">{hint}</p>
        </div>
        {extra}
      </div>
      {children}
    </section>
  );
}

/* ------------------------------------------------------------------ Weir / Desander / Gravel Trap */

function WorksPart({
  projectId,
  section,
  structure,
  label,
  where,
  dirtyRef,
}: {
  projectId: string;
  section: string;
  structure: string;
  label: string;
  where: string;
  dirtyRef: { current: boolean };
}) {
  const sheets = useCollection("worksProgress", { projectId, section, structure });
  useMoveOldSection("worksProgress", { projectId, structure }, section, sheets.reload);
  const t = useSheetTabs(
    sheets.rows,
    (a, b) => a.month.localeCompare(b.month) || a.createdAt.localeCompare(b.createdAt),
    (latest) => nextWorksFrom(latest, projectId, section, structure),
    dirtyRef,
  );
  const open = t.open;
  // kept here, so the period and the search stay as they are when another month is opened
  const [filter, setFilter] = useState<SheetFilter>(NO_FILTER);
  const [lo, hi] = periodOf(filter);
  const monthsInPeriod = t.tabs
    .filter((s) => (lo || hi) && (!hi || `${s.month}-01` <= hi) && (!lo || `${s.month}-${dd(daysInMonth(s.month))}` >= lo))
    .map((s) => ({ id: s.id, label: fmtMonth(s.month) }));
  return (
    <>
      <SheetTabs t={t} label={(s) => fmtMonth(s.month)} name={`${label} months`} addTitle="Add the next month (same BOQ items)" />
      {sheets.error && <p className="form-error">{sheets.error}</p>}
      {open ? (
        <WorksEditor
          key={open.id || NEW}
          initial={open}
          others={sheets.rows.filter((s) => s.id !== open.id)}
          label={label}
          where={where}
          dirtyRef={dirtyRef}
          filter={filter}
          setFilter={setFilter}
          monthsInPeriod={monthsInPeriod}
          openMonth={(id) => void t.goTo(id)}
          onSave={async (d) => {
            const saved = await store(d, sheets);
            if (!d.id) t.saved(saved.id);
            return saved;
          }}
        />
      ) : sheets.loading ? (
        <p className="muted">Loading…</p>
      ) : (
        <Empty
          action={
            <button className="btn primary" onClick={() => void t.addNew()}>
              + Start this month's {label} sheet
            </button>
          }
        >
          No {label} progress sheets yet. A sheet holds one month: the BOQ items with the quantity done each day. It starts with the usual {label}{" "}
          items, which you can change.
        </Empty>
      )}
    </>
  );
}

function WorksEditor({
  initial,
  others,
  label,
  where,
  dirtyRef,
  filter,
  setFilter,
  monthsInPeriod,
  openMonth,
  onSave,
}: {
  initial: WorksSheet;
  /** The structure's other months, for the quantities done before. */
  others: WorksSheet[];
  label: string;
  where: string;
  dirtyRef: { current: boolean };
  filter: SheetFilter;
  setFilter: (f: SheetFilter) => void;
  /** The saved months with days in the chosen period. */
  monthsInPeriod: { id: string; label: string }[];
  openMonth: (id: string) => void;
  onSave: (d: WorksSheet) => Promise<WorksSheet>;
}) {
  const { project } = useApp();
  const d = useDraft(initial, !initial.id, dirtyRef);
  const sheet = d.value;
  const docRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const prev = useMemo(() => prevMonthsQty(others, sheet.month), [others, sheet.month]);
  const c = calcWorks(sheet, prev);
  const days = daysInMonth(sheet.month);
  const dayNos = Array.from({ length: days }, (_, i) => i + 1);
  const todayNo = today().startsWith(sheet.month) ? Number(today().slice(8, 10)) : 0;
  const prefix = STRUCTURES.find((s) => s.id === sheet.structure)?.prefix ?? "I";

  // the date filter: only the days of the period, and what was done in it (in every month of the structure)
  const [lo, hi] = periodOf(filter);
  const ranged = Boolean(lo || hi);
  const inPeriod = (date: string) => (!lo || date >= lo) && (!hi || date <= hi);
  const shown = dayNos.filter((n) => inPeriod(`${sheet.month}-${dd(n)}`));
  const periodQty = useMemo(() => {
    const out = new Map<string, number>();
    if (!lo && !hi) return out;
    for (const s of [...others, sheet])
      for (const it of s.items)
        for (const [k, v] of Object.entries(it.days ?? {}))
          if ((!lo || `${s.month}-${dd(Number(k))}` >= lo) && (!hi || `${s.month}-${dd(Number(k))}` <= hi)) out.set(it.id, (out.get(it.id) ?? 0) + (Number(v) || 0));
    return out;
  }, [others, sheet, lo, hi]);
  const periodValue = sheet.items.reduce((s, it) => s + (periodQty.get(it.id) ?? 0) * (it.rate ?? 0), 0);
  // the description search: only the rows with every word typed
  const visible = sheet.items.map((it, i) => ({ it, i })).filter(({ it }) => matchesWords(`${it.itemNo ?? ""} ${it.description}`, filter.q));
  const pickItem = (id: string) => {
    const input = wrapRef.current?.querySelector<HTMLInputElement>(`tr[data-row="${id}"] td[data-col="2"] input`);
    input?.scrollIntoView({ block: "nearest" });
    input?.focus({ preventScroll: true });
  };

  const editItem = (id: string, patch: Partial<WorksItem>) => d.edit({ items: sheet.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) });
  const setDay = (it: WorksItem, day: number, v?: number) => {
    const next = { ...it.days };
    if (v == null) delete next[day];
    else next[day] = v;
    editItem(it.id, { days: next });
  };
  const addItem = () => {
    const n = sheet.items.reduce((m, it) => Math.max(m, Number(it.itemNo?.match(/(\d+)\s*$/)?.[1]) || 0), 0) + 1;
    d.edit({ items: [...sheet.items, { id: newItemId(), itemNo: `${prefix}-${dd(n)}`, description: "", days: {}, status: "Not Started" }] });
    // the new blank row would be hidden by a search
    if (filter.q) setFilter({ ...filter, q: "" });
  };

  const save = () => {
    d.setError("");
    if (!/^\d{4}-\d{2}$/.test(sheet.month)) return d.setError("Choose the month of this sheet");
    if (others.some((s) => s.month === sheet.month)) return d.setError(`There is already a ${label} sheet for ${fmtMonth(sheet.month)}`);
    const blank = sheet.items.findIndex((it) => !it.description.trim() && (it.qty != null || Object.keys(it.days).length));
    if (blank >= 0) return d.setError(`Row ${blank + 1} has figures but no description of work`);
    const items = sheet.items
      .filter((it) => it.description.trim() || it.itemNo?.trim())
      .map((it) => ({ ...it, days: Object.fromEntries(Object.entries(it.days).filter(([k]) => Number(k) <= days)) }));
    void d.save(() => onSave({ ...sheet, items }));
  };

  const docTitle = `${label} progress – ${fmtMonth(sheet.month)}${project ? ` – ${project.name}` : ""}`;
  const dayCols = Math.max(1, shown.length);
  const cols = 4 + 3 + dayCols + 8 + (ranged ? 1 : 0);
  const noDays = (
    <td className="hw-noday muted" title={`No day of ${fmtMonth(sheet.month)} is in the period`}>
      –
    </td>
  );

  return (
    <>
      <EditorHead
        d={d}
        onPrint={() => docRef.current && printDoc(docRef.current, docTitle, "print", "landscape")}
        onSave={save}
        help={{ title: `How the ${label} tab works`, body: <WorksHelp label={label} where={where} /> }}
        extra={
          <label className="hw-month">
            Month
            <input type="month" value={sheet.month} onChange={(e) => d.edit({ month: e.target.value })} />
          </label>
        }
      />
      <div className="rb-sections">
        <section className="card rb-section hw-boq-section">
          <SheetFilterBar
            filter={filter}
            setFilter={setFilter}
            items={sheet.items.map((it) => ({ id: it.id, text: it.description, no: it.itemNo, unit: it.unit }))}
            onPick={pickItem}
            found={visible.length}
            what="description of work"
            noun={["item", "items"]}
            summary={
              ranged ? (
                <>
                  <span>
                    {shown.length
                      ? `${shown.length} day${shown.length === 1 ? "" : "s"} of ${fmtMonth(sheet.month)} shown`
                      : `No day of ${fmtMonth(sheet.month)} is in this period`}
                  </span>
                  {!shown.length && monthsInPeriod.length > 0 && (
                    <span className="hw-filter-months">
                      Open:
                      {monthsInPeriod.map((m) => (
                        <button key={m.id} className="btn small ghost" onClick={() => openMonth(m.id)}>
                          {m.label}
                        </button>
                      ))}
                    </span>
                  )}
                  <span>
                    Work done in the period: <strong>NRs. {fmtMoney(periodValue)}</strong>
                    {c.total ? ` (${fmtPct(periodValue / c.total)} of the contract)` : ""}
                  </span>
                </>
              ) : null
            }
          />
          <div className="rb-wrap rb-cert-wrap" ref={wrapRef}>
            <table className="rb-table xl-sheet hw-table">
              <thead>
                <tr>
                  <th rowSpan={2} className="rb-act-h hw-s1">
                    S.N.
                  </th>
                  <th rowSpan={2} className="hw-s2">
                    Item No.
                  </th>
                  <th rowSpan={2} className="hw-s3">
                    Description of Work
                  </th>
                  <th rowSpan={2} className="hw-s4">Unit</th>
                  <th colSpan={3} className="rb-g-boq hw-s5 hw-boq-h">
                    As per Contract (BOQ)
                  </th>
                  <th colSpan={dayCols} className="rb-g-qty hw-days-h">
                    <span>
                      Daily Work Progress Executed (
                      {shown.length
                        ? `${dayOf(sheet.month, shown[0]!).label} – ${dayOf(sheet.month, shown[shown.length - 1]!).label} ${sheet.month.slice(0, 4)}`
                        : "no day in the period"}
                      )
                    </span>
                  </th>
                  <th colSpan={8 + (ranged ? 1 : 0)} className="rb-g-amt">
                    Cumulative &amp; Physical Progress
                  </th>
                </tr>
                <tr>
                  <th className="hw-s5">Quantity</th>
                  <th className="hw-s6">Rate (NRs.)</th>
                  <th className="hw-s7">Amount (NRs.)</th>
                  {!shown.length && <th className="hw-day">–</th>}
                  {shown.map((n, k) => (
                    <th
                      key={n}
                      className={`hw-day ${n === todayNo ? "hw-today" : ""}`}
                      title={dayOf(sheet.month, n).full}
                      data-jump={k === 0 || dayGroup(shown[k - 1]!) !== dayGroup(n) ? dayGroup(n) : undefined}
                    >
                      {dayOf(sheet.month, n).label}
                      <small className="hw-wd">{dayOf(sheet.month, n).weekday}</small>
                    </th>
                  ))}
                  {ranged && (
                    <th data-jump="progress" className="hw-period-h" title="Done between the From and To dates, in every month">
                      Qty in Period
                    </th>
                  )}
                  <th data-jump={ranged ? undefined : "progress"}>Prev. Months</th>
                  <th>This Month</th>
                  <th>Cum. Qty</th>
                  <th>Balance Qty</th>
                  <th>Weightage %</th>
                  <th>Item Prog. %</th>
                  <th>Wtd. Prog. %</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody onKeyDown={gridKeys}>
                {visible.map(({ it, i }) => {
                  const r = c.rows[i]!;
                  const over = it.qty != null && r.cum > it.qty;
                  return (
                    <tr key={it.id} data-row={it.id}>
                      <td className="rb-actions hw-s1">
                        <span className="rb-rownum">{i + 1}</span>
                        <button className="icon-btn" aria-label="Delete row" title="Delete row" onClick={() => d.edit({ items: sheet.items.filter((x) => x.id !== it.id) })}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                      <td data-col={1} className="hw-s2">
                        <input className="rb-in" aria-label="Item no." value={it.itemNo ?? ""} onChange={(e) => editItem(it.id, { itemNo: e.target.value })} />
                      </td>
                      <td data-col={2} className="hw-s3">
                        <input
                          className="rb-in"
                          aria-label="Description of work"
                          title={it.description}
                          value={it.description}
                          onChange={(e) => editItem(it.id, { description: e.target.value })}
                        />
                      </td>
                      <td data-col={3} className="hw-s4">
                        <select className="rb-in hw-unit" aria-label="Unit" value={it.unit ?? ""} onChange={(e) => editItem(it.id, { unit: e.target.value || undefined })}>
                          <option value="" />
                          {it.unit && !UNITS.includes(it.unit) && <option>{it.unit}</option>}
                          {UNITS.map((u) => (
                            <option key={u}>{u}</option>
                          ))}
                        </select>
                      </td>
                      <td data-col={4} className="hw-s5">
                        <Num label="BOQ quantity" value={it.qty} onChange={(v) => editItem(it.id, { qty: v })} />
                      </td>
                      <td data-col={5} className="hw-s6">
                        <Num label="Rate" value={it.rate} onChange={(v) => editItem(it.id, { rate: v })} />
                      </td>
                      <td className="num rb-calc hw-s7">{r.amount ? fmtMoney(r.amount) : ""}</td>
                      {!shown.length && noDays}
                      {shown.map((n) => (
                        <td key={n} data-col={10 + n} className={`hw-day ${n === todayNo ? "hw-today" : ""}`}>
                          <Num label={`Day ${n}`} value={it.days?.[n]} onChange={(v) => setDay(it, n, v)} />
                        </td>
                      ))}
                      {ranged && <td className="num rb-calc hw-period">{periodQty.get(it.id) ? fmtNum(periodQty.get(it.id)) : ""}</td>}
                      <td className="num rb-calc" title="Done in the earlier months">
                        {r.prev ? fmtNum(r.prev) : ""}
                      </td>
                      <td className="num rb-calc">{r.month ? fmtNum(r.month) : ""}</td>
                      <td className={`num rb-calc ${over ? "hw-over" : ""}`} title={over ? "More than the BOQ quantity" : undefined}>
                        {r.cum ? fmtNum(r.cum) : ""}
                      </td>
                      <td className="num rb-calc">{it.qty != null ? fmtNum(r.balance) : ""}</td>
                      <td className="num rb-calc">{r.amount ? fmtPct(r.weight) : ""}</td>
                      <td className="num rb-calc">{it.qty ? fmtPct(r.progress) : ""}</td>
                      <td className="num rb-calc">{r.weighted ? fmtPct(r.weighted) : ""}</td>
                      <td data-col={50}>
                        <select
                          className={`rb-in hw-status ${statusClass(it.status)}`}
                          aria-label="Status"
                          value={it.status ?? ""}
                          title={r.progress >= 1 && it.status !== "Completed" ? "The full BOQ quantity is done" : undefined}
                          onChange={(e) => editItem(it.id, { status: e.target.value || undefined })}
                        >
                          <option value="" />
                          {STATUSES.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
                {!sheet.items.length && (
                  <tr>
                    <td colSpan={cols}>
                      <Empty>No BOQ items yet. Click “Add item”.</Empty>
                    </td>
                  </tr>
                )}
                {sheet.items.length > 0 && !visible.length && (
                  <tr>
                    <td colSpan={cols}>
                      <Empty>No BOQ item matches “{filter.q.trim()}”.</Empty>
                    </td>
                  </tr>
                )}
                <tr className="hw-total">
                  <td className="hw-s1" />
                  <td className="hw-s2" />
                  <td className="hw-s3">TOTAL — {label.toUpperCase()}</td>
                  <td className="hw-s4" />
                  <td className="hw-s5" />
                  <td className="hw-s6" />
                  <td className="num hw-s7">{fmtMoney(c.total)}</td>
                  {!shown.length && <td />}
                  {shown.map((n) => (
                    <td key={n} />
                  ))}
                  {ranged && <td className="num hw-period">{periodValue ? `NRs. ${fmtMoney(periodValue)}` : ""}</td>}
                  <td />
                  <td />
                  <td />
                  <td />
                  <td className="num">{c.total ? fmtPct(1) : ""}</td>
                  <td className="num" title="Average progress of the items with a quantity">
                    {fmtPct(c.avgProgress)}
                  </td>
                  <td className="num" title="Physical progress of the structure">
                    {fmtPct(c.physical)}
                  </td>
                  <td className="hw-done">
                    {c.completed}/{c.items} Done
                  </td>
                </tr>
                <tr className="rb-add">
                  <td colSpan={cols}>
                    <button className="btn small primary hw-sticky-btn" onClick={addItem}>
                      <Plus size={14} /> Add item
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <HalfScrollBar wrapRef={wrapRef}>
            <SheetJumps wrapRef={wrapRef} month={sheet.month} shown={shown} />
          </HalfScrollBar>
        </section>
      </div>
      <div hidden>
        <WorksDoc sheet={sheet} calc={c} label={label} where={where} docRef={docRef} />
      </div>
    </>
  );
}

/** The day's group for the jump buttons: "1" (days 1–10), "11" (11–20) or "21" (21 to the end). */
const dayGroup = (n: number) => (n <= 10 ? "1" : n <= 20 ? "11" : "21");

function jumpStarts(wrap: HTMLElement) {
  const frozen = wrap.querySelector<HTMLElement>("thead th.hw-s7");
  const frozenRight = frozen ? frozen.getBoundingClientRect().right : wrap.getBoundingClientRect().left;
  return [...wrap.querySelectorAll<HTMLElement>("thead th[data-jump]")].map((th) => ({
    key: th.dataset.jump!,
    at: Math.max(0, wrap.scrollLeft + th.getBoundingClientRect().left - frozenRight),
  }));
}

/** Buttons in the bar under the progress table, like Excel's sheet tabs: straight to a group of days or to the progress columns. */
function SheetJumps({ wrapRef, month, shown }: { wrapRef: RefObject<HTMLDivElement | null>; month: string; shown: number[] }) {
  const [current, setCurrent] = useState("");
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const onScroll = () => {
      let k = "";
      for (const j of jumpStarts(wrap)) if (wrap.scrollLeft >= j.at - 4) k = j.key;
      setCurrent(k);
    };
    wrap.addEventListener("scroll", onScroll);
    return () => wrap.removeEventListener("scroll", onScroll);
  }, [wrapRef]);
  // up to three groups of the days shown (1–10, 11–20, 21–end), then the progress columns
  const groups = [...new Set(shown.map(dayGroup))].map((g) => {
    const ds = shown.filter((n) => dayGroup(n) === g);
    const first = dayOf(month, ds[0]!).label;
    const last = dayOf(month, ds[ds.length - 1]!).label;
    return { key: g, label: first === last ? first : `${first} – ${last}` };
  });
  groups.push({ key: "progress", label: "Progress" });
  const on = current || groups[0]!.key;
  const jump = (key: string) => {
    const wrap = wrapRef.current;
    const at = wrap && jumpStarts(wrap).find((j) => j.key === key)?.at;
    if (wrap && at != null) wrap.scrollLeft = at;
  };
  return (
    <>
      {groups.map((g) => (
        <button key={g.key} className={on === g.key ? "on" : ""} onClick={() => jump(g.key)} title={`Show ${g.key === "progress" ? "the progress columns" : g.label}`}>
          {g.label}
        </button>
      ))}
    </>
  );
}

function DocHead({ kind, docLeft, docRight }: { kind: string; docLeft: [string, string | undefined][]; docRight: [string, string | undefined][] }) {
  const { project } = useApp();
  const capacity = project?.capacityMW ? ` (${project.capacityMW.toLocaleString("en-IN")} MW)` : "";
  const list = (rows: [string, string | undefined][]) =>
    rows.map(([k, v]) => (
      <div key={k}>
        <dt>{k}</dt>
        <dd>{v?.trim() || "—"}</dd>
      </div>
    ));
  return (
    <>
      <header className="rb-doc-head">
        <h3>
          Daily Site Record — {project?.name}
          {capacity}
        </h3>
        <p className="rb-doc-kind">
          <Construction size={13} aria-hidden /> {kind}
        </p>
      </header>
      <div className="rb-doc-parties">
        <dl>{list(docLeft)}</dl>
        <dl className="rb-doc-ipc">{list(docRight)}</dl>
      </div>
    </>
  );
}

function Signs({ s }: { s: { preparedBy?: string; checkedBy?: string; client?: string } }) {
  return (
    <div className="rb-signs inv-signs">
      {(
        [
          ["Prepared By", s.preparedBy],
          ["Checked By", s.checkedBy],
          ["Client / Consultant", s.client],
        ] as const
      ).map(([k, v]) => (
        <div key={k}>
          <span className="rb-sign-line" />
          <span>{k}</span>
          <span>{v}</span>
        </div>
      ))}
    </div>
  );
}

/** A month's progress log as a landscape A4 page, laid out like the workbook's structure tabs. */
function WorksDoc({
  sheet,
  calc,
  label,
  where,
  docRef,
}: {
  sheet: WorksSheet;
  calc: ReturnType<typeof calcWorks>;
  label: string;
  where: string;
  docRef: RefObject<HTMLDivElement | null>;
}) {
  const dayNos = Array.from({ length: daysInMonth(sheet.month) }, (_, i) => i + 1);
  return (
    <div className="rb-doc inv-doc hw-doc" ref={docRef}>
      <DocHead
        kind={`${label} — Bill of Quantities (BOQ) & Daily Physical Progress Log`}
        docLeft={[
          ["Work Location / Component", where],
          ["Contractor / Sub-contractor", sheet.contractorName],
          ["Client / Consultant", sheet.client],
        ]}
        docRight={[
          ["Month", fmtMonth(sheet.month)],
          ["Physical Progress", fmtPct(calc.physical)],
          ["Contract Value (NRs.)", fmtMoney(calc.total)],
        ]}
      />
      <div className="rb-doc-table">
        <table className="rb-ipc inv-print hw-print">
          <colgroup>
            {[32, 112, 22, 36, 36, 50].map((w, i) => (
              <col key={i} style={{ width: w }} />
            ))}
            {dayNos.map((n) => (
              <col key={`d${n}`} />
            ))}
            {[38, 36, 28, 28, 28, 44].map((w, i) => (
              <col key={`c${i}`} style={{ width: w }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th rowSpan={2}>Item No.</th>
              <th rowSpan={2}>Description of Work</th>
              <th rowSpan={2}>Unit</th>
              <th colSpan={3}>As per Contract (BOQ)</th>
              <th colSpan={dayNos.length}>Daily Work Progress Executed — {fmtMonth(sheet.month)}</th>
              <th colSpan={6}>Cumulative &amp; Physical Progress</th>
            </tr>
            <tr>
              <th>Qty</th>
              <th>Rate</th>
              <th>Amount</th>
              {dayNos.map((n) => (
                <th key={n} className="hw-pday" title={dayOf(sheet.month, n).full}>
                  {dd(n)}
                </th>
              ))}
              <th>Cum. Qty</th>
              <th>Balance</th>
              <th>Wt. %</th>
              <th>Prog. %</th>
              <th>Wtd. %</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {sheet.items.map((it, i) => {
              const r = calc.rows[i]!;
              return (
                <tr key={it.id}>
                  <td className="inv-c">{it.itemNo}</td>
                  <td>{it.description}</td>
                  <td className="inv-c">{it.unit}</td>
                  <td className="num">{fmtNum(it.qty)}</td>
                  <td className="num">{fmtNum(it.rate)}</td>
                  <td className="num">{r.amount ? fmtMoney(r.amount) : ""}</td>
                  {dayNos.map((n) => (
                    <td key={n} className="num hw-pday">
                      {it.days?.[n] != null ? String(Math.round(it.days[n]! * 100) / 100) : ""}
                    </td>
                  ))}
                  <td className="num">{r.cum ? fmtNum(r.cum) : ""}</td>
                  <td className="num">{it.qty != null ? fmtNum(r.balance) : ""}</td>
                  <td className="num">{r.amount ? fmtPct(r.weight) : ""}</td>
                  <td className="num">{it.qty ? fmtPct(r.progress) : ""}</td>
                  <td className="num">{r.weighted ? fmtPct(r.weighted) : ""}</td>
                  <td className={`inv-c ${statusClass(it.status)}`}>{it.status}</td>
                </tr>
              );
            })}
            <tr className="hw-print-total">
              <td colSpan={5}>TOTAL — {label.toUpperCase()}</td>
              <td className="num">{fmtMoney(calc.total)}</td>
              <td colSpan={dayNos.length + 2} />
              <td className="num">{calc.total ? fmtPct(1) : ""}</td>
              <td className="num">{fmtPct(calc.avgProgress)}</td>
              <td className="num">{fmtPct(calc.physical)}</td>
              <td className="inv-c">
                {calc.completed}/{calc.items} Done
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <Signs s={sheet} />
    </div>
  );
}

/* ------------------------------------------------------------------ daily sheets (Manpower, Equipment) */

/** The day of a daily sheet, next to Print: every row of the table shows it. */
function DailyDate({ value, onChange }: { value: string; onChange: (date: string) => void }) {
  return (
    <label className="hw-month">
      Date
      <input type="date" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function DailyDocHead({ kind, sheet }: { kind: string; sheet: DailyHeader }) {
  return (
    <DocHead
      kind={kind}
      docLeft={[
        ["Work Location / Component", sheet.location],
        ["Contractor / Sub-contractor", sheet.contractorName],
        ["Prepared By", sheet.preparedBy],
        ["Checked By", sheet.checkedBy],
        ["Client / Consultant", sheet.client],
      ]}
      docRight={[
        ["Date", fmtDate(sheet.date)],
        ["Report No.", sheet.reportNo],
        ["Shift", sheet.shift],
        ["Weather", sheet.weather],
      ]}
    />
  );
}

/* ------------------------------------------------------------------ Manpower Deployed */

function ManpowerPart({
  projectId,
  section,
  where,
  dirtyRef,
}: {
  projectId: string;
  section: string;
  where: string;
  dirtyRef: { current: boolean };
}) {
  const sheets = useCollection("manpower", { projectId, section });
  useMoveOldSection("manpower", { projectId }, section, sheets.reload);
  const t = useSheetTabs(
    sheets.rows,
    (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt),
    (latest) => ({ ...nextManpowerFrom(latest, projectId, section), location: latest?.location ?? where }),
    dirtyRef,
  );
  const open = t.open;
  // kept here, so the period and the search stay as they are when another day is opened
  const [filter, setFilter] = useState<SheetFilter>(NO_FILTER);
  const inPeriod = inPeriodOf(filter);
  return (
    <>
      <SheetTabs t={t} label={(s) => fmtDate(s.date)} name="Manpower days" show={(s) => inPeriod(s.date)} addTitle="Add the next day (today's up-to-date man-hours carry over)" />
      {sheets.error && <p className="form-error">{sheets.error}</p>}
      {open ? (
        <ManpowerEditor
          key={open.id || NEW}
          initial={open}
          others={sheets.rows.filter((s) => s.id !== open.id)}
          dirtyRef={dirtyRef}
          period={{ filter, setFilter, days: t.tabs.filter((s) => inPeriod(s.date)), all: t.tabs.length, openDay: (id) => void t.goTo(id) }}
          onSave={async (d) => {
            const saved = await store(d, sheets);
            if (!d.id) t.saved(saved.id);
            return saved;
          }}
        />
      ) : sheets.loading ? (
        <p className="muted">Loading…</p>
      ) : (
        <Empty
          action={
            <button className="btn primary" onClick={() => void t.addNew()}>
              + New manpower sheet
            </button>
          }
        >
          No manpower sheets yet. Start one for today: it lists the usual trades (engineers, foremen, skilled and unskilled labour, HSE, survey,
          operators), which you can change.
        </Empty>
      )}
    </>
  );
}

function ManpowerEditor({
  initial,
  others,
  dirtyRef,
  period,
  onSave,
}: {
  initial: ManpowerSheet;
  others: ManpowerSheet[];
  dirtyRef: { current: boolean };
  period: DailyPeriod;
  onSave: (d: ManpowerSheet) => Promise<ManpowerSheet>;
}) {
  const { project } = useApp();
  const d = useDraft(initial, !initial.id, dirtyRef);
  const sheet = d.value;
  const docRef = useRef<HTMLDivElement>(null);
  const cum = useMemo(() => manpowerCum([...others, { ...sheet, createdAt: sheet.createdAt || "\uffff" }]), [others, sheet]);
  const categories = [...new Set([...MANPOWER_CATEGORIES, ...others.flatMap((s) => s.lines.map((l) => l.category.trim()))])].filter(Boolean);

  const editLine = (id: string, patch: Partial<ManpowerLine>) => d.edit({ lines: sheet.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) });
  const tot = sheet.lines.reduce(
    (s, l) => {
      const c = cum.get(l.id);
      return { persons: s.persons + (l.persons ?? 0), hrs: s.hrs + manHrsOf(l), prev: s.prev + (c?.prev ?? 0), upto: s.upto + (c?.upto ?? 0) };
    },
    { persons: 0, hrs: 0, prev: 0, upto: 0 },
  );
  const withHrs = sheet.lines.filter((l) => l.shiftHrs != null);
  const avgShift = withHrs.length ? withHrs.reduce((s, l) => s + (l.shiftHrs ?? 0), 0) / withHrs.length : 0;

  // the date filter: the man-hours of each trade over the days of the period; the search: only the trades with every word typed
  const wrapRef = useRef<HTMLDivElement>(null);
  const { filter, setFilter } = period;
  const ranged = isRanged(filter);
  const inPeriod = useMemo(
    () => periodSums([...others, sheet], filter, (l: ManpowerLine) => categoryKey(l.category), (l) => [manHrsOf(l)]),
    [others, sheet, filter],
  );
  const periodHrs = [...inPeriod.values()].reduce((s, [h]) => s + (h ?? 0), 0);
  const visible = sheet.lines.map((l, i) => ({ l, i })).filter(({ l }) => matchesWords(l.category, filter.q));
  const cols = 10 + (ranged ? 1 : 0);
  const addTrade = () => {
    d.edit({ lines: [...sheet.lines, { id: newItemId(), category: "" }] });
    // the new blank row would be hidden by a search
    if (filter.q) setFilter({ ...filter, q: "" });
  };

  const save = () => {
    d.setError("");
    if (!sheet.date) return d.setError("Enter the date of this sheet");
    if (others.some((s) => s.date === sheet.date)) return d.setError(`There is already a manpower sheet for ${fmtDate(sheet.date)}`);
    const blank = sheet.lines.findIndex((l) => !l.category.trim() && (l.persons ?? l.shiftHrs ?? l.prevCumHrs) != null);
    if (blank >= 0) return d.setError(`Row ${blank + 1} has figures but no category / trade`);
    const seen = new Set<string>();
    const dup = sheet.lines.find((l) => {
      const k = categoryKey(l.category);
      if (!k) return false;
      if (seen.has(k)) return true;
      seen.add(k);
      return false;
    });
    if (dup) return d.setError(`“${dup.category}” is on the sheet twice; put it on one row`);
    void d.save(() => onSave({ ...sheet, lines: sheet.lines.filter((l) => l.category.trim()) }));
  };

  const docTitle = `Manpower – ${fmtDate(sheet.date)}${project ? ` – ${project.name}` : ""}`;
  return (
    <>
      <EditorHead title="Manpower Deployment & Cumulative Man-Hours Log" help={{ title: "How the Manpower Deployed tab works", body: <ManpowerHelp where={SECTIONS.find((s) => s.id === sheet.section)?.label ?? ""} /> }} d={d} onPrint={() => docRef.current && printDoc(docRef.current, docTitle)} onSave={save} extra={<DailyDate value={sheet.date} onChange={(date) => d.edit({ date })} />} />
      <div className="rb-sections">

        <Section
          step={1}
          title="Manpower deployment & cumulative man-hours"
          hint="Total Man-Hrs = Persons × Shift Hrs. Prev. Cum. Man-Hrs comes from the day before unless you type a figure; Up-to-Date = Prev. + Today."
        >
          <SheetFilterBar
            filter={filter}
            setFilter={setFilter}
            items={sheet.lines.map((l) => ({ id: l.id, text: l.category }))}
            onPick={(id) => focusRow(wrapRef.current, id)}
            found={visible.length}
            what="category / trade"
            noun={["trade", "trades"]}
            summary={
              <DailyPeriodSummary period={period} date={sheet.date}>
                <span>
                  Man-hours in the period: <strong>{fmtNum(periodHrs)}</strong>
                </span>
              </DailyPeriodSummary>
            }
          />
          <datalist id="hw-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <div className="rb-wrap" ref={wrapRef}>
            <table className="rb-table xl-sheet inv-table hw-mp-table">
              <thead>
                <tr>
                  <th className="rb-act-h">S.N.</th>
                  <th className="hw-date">Date</th>
                  <th className="hw-cat">Category / Trade</th>
                  <th>No. of Persons (Today)</th>
                  <th>Shift Hrs</th>
                  <th>Total Man-Hrs (Today)</th>
                  <th>Prev. Cum. Man-Hrs</th>
                  <th>Up-to-Date Cum. Man-Hrs</th>
                  {ranged && (
                    <th className="hw-period-h" title="The trade's man-hours on the days between the From and To dates">
                      Man-Hrs in Period
                    </th>
                  )}
                  <th className="hw-text">Key Personnel / Specific Post</th>
                  <th className="hw-text">Remarks</th>
                </tr>
              </thead>
              <tbody onKeyDown={gridKeys}>
                {visible.map(({ l, i }) => {
                  const c = cum.get(l.id);
                  return (
                    <tr key={l.id} data-row={l.id}>
                      <td className="rb-actions">
                        <span className="rb-rownum">{i + 1}</span>
                        <button className="icon-btn" aria-label="Delete row" title="Delete row" onClick={() => d.edit({ lines: sheet.lines.filter((x) => x.id !== l.id) })}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                      <td className="rb-calc hw-date" title="The date of this daily entry: change it with Date at the top">
                        {fmtDate(sheet.date)}
                      </td>
                      <td data-col={1} className="hw-cat">
                        <input className="rb-in" list="hw-categories" aria-label="Category / trade" value={l.category} onChange={(e) => editLine(l.id, { category: e.target.value })} />
                      </td>
                      <td data-col={2}>
                        <Num label="Number of persons" value={l.persons} onChange={(v) => editLine(l.id, { persons: v })} />
                      </td>
                      <td data-col={3}>
                        <Num label="Shift hours" value={l.shiftHrs} onChange={(v) => editLine(l.id, { shiftHrs: v })} />
                      </td>
                      <td className="num rb-calc">{l.persons != null && l.shiftHrs != null ? fmtNum(manHrsOf(l)) : ""}</td>
                      <td data-col={4}>
                        <Num
                          label="Previous cumulative man-hours"
                          value={l.prevCumHrs}
                          placeholder={c?.prev ? fmtNum(c.prev) : ""}
                          title="Blank: the up-to-date figure of the day before. Type a figure to set it yourself."
                          onChange={(v) => editLine(l.id, { prevCumHrs: v })}
                        />
                      </td>
                      <td className="num rb-calc">{c?.upto ? fmtNum(c.upto) : ""}</td>
                      {ranged && <td className="num rb-calc hw-period">{fmtNum(inPeriod.get(categoryKey(l.category))?.[0] || null)}</td>}
                      <td data-col={5} className="hw-text">
                        <input className="rb-in" aria-label="Key personnel" value={l.keyPersonnel ?? ""} onChange={(e) => editLine(l.id, { keyPersonnel: e.target.value })} />
                      </td>
                      <td data-col={6} className="hw-text">
                        <input className="rb-in" aria-label="Remarks" value={l.remarks ?? ""} onChange={(e) => editLine(l.id, { remarks: e.target.value })} />
                      </td>
                    </tr>
                  );
                })}
                {!sheet.lines.length && (
                  <tr>
                    <td colSpan={cols}>
                      <Empty>No trades yet. Click “Add trade”.</Empty>
                    </td>
                  </tr>
                )}
                {sheet.lines.length > 0 && !visible.length && (
                  <tr>
                    <td colSpan={cols}>
                      <Empty>No trade matches “{filter.q.trim()}”.</Empty>
                    </td>
                  </tr>
                )}
                <tr className="hw-total">
                  <td />
                  <td />
                  <td>TOTAL MANPOWER DEPLOYED</td>
                  <td className="num">{fmtNum(tot.persons)}</td>
                  <td className="num" title="Average shift hours">
                    {avgShift ? fmtNum(Math.round(avgShift * 10) / 10) : ""}
                  </td>
                  <td className="num">{fmtNum(tot.hrs)}</td>
                  <td className="num">{fmtNum(tot.prev)}</td>
                  <td className="num">{fmtNum(tot.upto)}</td>
                  {ranged && <td className="num hw-period">{fmtNum(periodHrs)}</td>}
                  <td />
                  <td />
                </tr>
                <tr className="rb-add">
                  <td colSpan={cols}>
                    <button className="btn small primary" onClick={addTrade}>
                      <Plus size={14} /> Add trade
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </Section>
      </div>
      <div hidden>
        <div className="rb-doc inv-doc" ref={docRef}>
          <DailyDocHead kind="Manpower Deployment & Cumulative Man-Hours Log" sheet={sheet} />
          <div className="rb-doc-table">
            <table className="rb-ipc inv-print">
              <thead>
                <tr>
                  <th>S.N.</th>
                  <th>Date</th>
                  <th>Category / Trade</th>
                  <th>No. of Persons</th>
                  <th>Shift Hrs</th>
                  <th>Total Man-Hrs (Today)</th>
                  <th>Prev. Cum. Man-Hrs</th>
                  <th>Up-to-Date Cum. Man-Hrs</th>
                  <th>Key Personnel / Specific Post</th>
                  <th>Remarks</th>
                </tr>
              </thead>
              <tbody>
                {sheet.lines
                  .filter((l) => l.category.trim())
                  .map((l, i) => (
                    <tr key={l.id}>
                      <td className="inv-c">{i + 1}</td>
                      <td className="inv-c">{fmtDate(sheet.date)}</td>
                      <td>{l.category}</td>
                      <td className="num">{fmtNum(l.persons)}</td>
                      <td className="num">{fmtNum(l.shiftHrs)}</td>
                      <td className="num">{fmtNum(manHrsOf(l))}</td>
                      <td className="num">{fmtNum(cum.get(l.id)?.prev ?? 0)}</td>
                      <td className="num">{fmtNum(cum.get(l.id)?.upto ?? 0)}</td>
                      <td>{l.keyPersonnel}</td>
                      <td>{l.remarks}</td>
                    </tr>
                  ))}
                <tr className="hw-print-total">
                  <td colSpan={3}>TOTAL MANPOWER DEPLOYED</td>
                  <td className="num">{fmtNum(tot.persons)}</td>
                  <td className="num">{avgShift ? fmtNum(Math.round(avgShift * 10) / 10) : ""}</td>
                  <td className="num">{fmtNum(tot.hrs)}</td>
                  <td className="num">{fmtNum(tot.prev)}</td>
                  <td className="num">{fmtNum(tot.upto)}</td>
                  <td colSpan={2} />
                </tr>
              </tbody>
            </table>
          </div>
          <Signs s={sheet} />
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ Equipment Deployed */

function EquipmentPart({
  projectId,
  section,
  where,
  dirtyRef,
}: {
  projectId: string;
  section: string;
  where: string;
  dirtyRef: { current: boolean };
}) {
  const sheets = useCollection("equipment", { projectId, section });
  const t = useSheetTabs(
    sheets.rows,
    (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt),
    (latest) => ({ ...nextEquipmentFrom(latest, projectId, section), location: latest?.location ?? where }),
    dirtyRef,
  );
  const open = t.open;
  // kept here, so the period and the search stay as they are when another day is opened
  const [filter, setFilter] = useState<SheetFilter>(NO_FILTER);
  const inPeriod = inPeriodOf(filter);
  return (
    <>
      <SheetTabs t={t} label={(s) => fmtDate(s.date)} name="Equipment days" show={(s) => inPeriod(s.date)} addTitle="Add the next day (today's up-to-date working hours carry over)" />
      {sheets.error && <p className="form-error">{sheets.error}</p>}
      {open ? (
        <EquipmentEditor
          key={open.id || NEW}
          initial={open}
          others={sheets.rows.filter((s) => s.id !== open.id)}
          dirtyRef={dirtyRef}
          period={{ filter, setFilter, days: t.tabs.filter((s) => inPeriod(s.date)), all: t.tabs.length, openDay: (id) => void t.goTo(id) }}
          onSave={async (d) => {
            const saved = await store(d, sheets);
            if (!d.id) t.saved(saved.id);
            return saved;
          }}
        />
      ) : sheets.loading ? (
        <p className="muted">Loading…</p>
      ) : (
        <Empty
          action={
            <button className="btn primary" onClick={() => void t.addNew()}>
              + New equipment sheet
            </button>
          }
        >
          No equipment sheets yet. Start one for today: it lists the usual plant (excavators, batching plant, tippers, drills and compressors,
          generators and pumps), which you can change.
        </Empty>
      )}
    </>
  );
}

function EquipmentEditor({
  initial,
  others,
  dirtyRef,
  period,
  onSave,
}: {
  initial: EquipmentSheet;
  others: EquipmentSheet[];
  dirtyRef: { current: boolean };
  period: DailyPeriod;
  onSave: (d: EquipmentSheet) => Promise<EquipmentSheet>;
}) {
  const { project } = useApp();
  const d = useDraft(initial, !initial.id, dirtyRef);
  const sheet = d.value;
  const docRef = useRef<HTMLDivElement>(null);
  const cum = useMemo(() => equipmentCum([...others, { ...sheet, createdAt: sheet.createdAt || "\uffff" }]), [others, sheet]);
  const names = [...new Set([...STARTER_EQUIPMENT, ...others.flatMap((s) => s.lines.map((l) => l.equipment.trim()))])].filter(Boolean);

  const editLine = (id: string, patch: Partial<EquipmentLine>) => d.edit({ lines: sheet.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) });
  const tot = sheet.lines.reduce(
    (s, l) => {
      const c = cum.get(l.id);
      return {
        qty: s.qty + (l.qty ?? 0),
        working: s.working + (l.workingHrs ?? 0),
        idle: s.idle + (l.idleHrs ?? 0),
        prev: s.prev + (c?.prev ?? 0),
        upto: s.upto + (c?.upto ?? 0),
      };
    },
    { qty: 0, working: 0, idle: 0, prev: 0, upto: 0 },
  );
  const util = utilizationOf(tot.working, tot.idle);
  const named = sheet.lines.filter((l) => l.equipment.trim());
  const active = named.filter((l) => l.condition === "Working").length;
  const pct = (u: number | null) => (u == null ? "" : fmtPct(u));

  // the date filter: the working and idle hours of each machine over the days of the period; the search: only the machines with every word typed
  const wrapRef = useRef<HTMLDivElement>(null);
  const { filter, setFilter } = period;
  const ranged = isRanged(filter);
  const inPeriod = useMemo(
    () => periodSums([...others, sheet], filter, (l: EquipmentLine) => categoryKey(l.equipment), (l) => [l.workingHrs ?? 0, l.idleHrs ?? 0]),
    [others, sheet, filter],
  );
  const periodTot = [...inPeriod.values()].reduce((s, [w, i]) => ({ working: s.working + (w ?? 0), idle: s.idle + (i ?? 0) }), { working: 0, idle: 0 });
  const periodUtil = utilizationOf(periodTot.working, periodTot.idle);
  const visible = sheet.lines.map((l, i) => ({ l, i })).filter(({ l }) => matchesWords(l.equipment, filter.q));
  const cols = 10 + (ranged ? 1 : 0);
  const addEquipment = () => {
    d.edit({ lines: [...sheet.lines, { id: newItemId(), equipment: "" }] });
    // the new blank row would be hidden by a search
    if (filter.q) setFilter({ ...filter, q: "" });
  };

  const save = () => {
    d.setError("");
    if (!sheet.date) return d.setError("Enter the date of this sheet");
    if (others.some((s) => s.date === sheet.date)) return d.setError(`There is already an equipment sheet for ${fmtDate(sheet.date)}`);
    const blank = sheet.lines.findIndex((l) => !l.equipment.trim() && (l.qty ?? l.workingHrs ?? l.idleHrs ?? l.prevCumHrs) != null);
    if (blank >= 0) return d.setError(`Row ${blank + 1} has figures but no equipment / plant description`);
    const seen = new Set<string>();
    const dup = sheet.lines.find((l) => {
      const k = categoryKey(l.equipment);
      if (!k) return false;
      if (seen.has(k)) return true;
      seen.add(k);
      return false;
    });
    if (dup) return d.setError(`“${dup.equipment}” is on the sheet twice; put it on one row`);
    void d.save(() => onSave({ ...sheet, lines: sheet.lines.filter((l) => l.equipment.trim()) }));
  };

  const docTitle = `Equipment – ${fmtDate(sheet.date)}${project ? ` – ${project.name}` : ""}`;
  return (
    <>
      <EditorHead title="Plant, Machinery & Equipment Utilization Log" help={{ title: "How the Equipment Deployed tab works", body: <EquipmentHelp where={SECTIONS.find((s) => s.id === sheet.section)?.label ?? ""} /> }} d={d} onPrint={() => docRef.current && printDoc(docRef.current, docTitle)} onSave={save} extra={<DailyDate value={sheet.date} onChange={(date) => d.edit({ date })} />} />
      <div className="rb-sections">

        <Section
          step={1}
          title="Plant, machinery & equipment utilization"
          hint="Utilization % = Working Hrs ÷ (Working + Idle / Down Hrs). Prev. Cum. Working Hrs comes from the day before unless you type a figure; Up-to-Date = Prev. + Today’s working hours."
        >
          <SheetFilterBar
            filter={filter}
            setFilter={setFilter}
            items={sheet.lines.map((l) => ({ id: l.id, text: l.equipment }))}
            onPick={(id) => focusRow(wrapRef.current, id)}
            found={visible.length}
            what="equipment / plant"
            noun={["machine", "machines"]}
            summary={
              <DailyPeriodSummary period={period} date={sheet.date}>
                <span>
                  Working hours in the period: <strong>{fmtNum(periodTot.working)}</strong>
                  {periodUtil != null ? ` (utilization ${fmtPct(periodUtil)})` : ""}
                </span>
              </DailyPeriodSummary>
            }
          />
          <datalist id="hw-equipment">
            {names.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <div className="rb-wrap" ref={wrapRef}>
            <table className="rb-table xl-sheet inv-table hw-mp-table">
              <thead>
                <tr>
                  <th className="rb-act-h">S.N.</th>
                  <th className="hw-date">Date</th>
                  <th className="hw-cat">Equipment / Plant Description</th>
                  <th>Qty (Nos.)</th>
                  <th>Working Hrs (Today)</th>
                  <th>Idle / Down Hrs</th>
                  <th>Utilization %</th>
                  <th>Condition</th>
                  <th>Prev. Cum. Working Hrs</th>
                  <th>Up-to-Date Cum. Hrs</th>
                  {ranged && (
                    <th className="hw-period-h" title="The machine's working hours on the days between the From and To dates">
                      Working Hrs in Period
                    </th>
                  )}
                </tr>
              </thead>
              <tbody onKeyDown={gridKeys}>
                {visible.map(({ l, i }) => {
                  const c = cum.get(l.id);
                  return (
                    <tr key={l.id} data-row={l.id}>
                      <td className="rb-actions">
                        <span className="rb-rownum">{i + 1}</span>
                        <button className="icon-btn" aria-label="Delete row" title="Delete row" onClick={() => d.edit({ lines: sheet.lines.filter((x) => x.id !== l.id) })}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                      <td className="rb-calc hw-date" title="The date of this daily entry: change it with Date at the top">
                        {fmtDate(sheet.date)}
                      </td>
                      <td data-col={1} className="hw-cat">
                        <input className="rb-in" list="hw-equipment" aria-label="Equipment / plant" value={l.equipment} onChange={(e) => editLine(l.id, { equipment: e.target.value })} />
                      </td>
                      <td data-col={2}>
                        <Num label="Quantity (Nos.)" value={l.qty} onChange={(v) => editLine(l.id, { qty: v })} />
                      </td>
                      <td data-col={3}>
                        <Num label="Working hours today" value={l.workingHrs} onChange={(v) => editLine(l.id, { workingHrs: v })} />
                      </td>
                      <td data-col={4}>
                        <Num label="Idle / down hours" value={l.idleHrs} onChange={(v) => editLine(l.id, { idleHrs: v })} />
                      </td>
                      <td className="num rb-calc">{pct(utilizationOf(l.workingHrs, l.idleHrs))}</td>
                      <td data-col={5}>
                        <select
                          className={`rb-in hw-status ${conditionClass(l.condition)}`}
                          aria-label="Condition"
                          value={l.condition ?? ""}
                          onChange={(e) => editLine(l.id, { condition: e.target.value || undefined })}
                        >
                          <option value="" />
                          {CONDITIONS.map((x) => (
                            <option key={x}>{x}</option>
                          ))}
                        </select>
                      </td>
                      <td data-col={6}>
                        <Num
                          label="Previous cumulative working hours"
                          value={l.prevCumHrs}
                          placeholder={c?.prev ? fmtNum(c.prev) : ""}
                          title="Blank: the up-to-date figure of the day before. Type a figure to set it yourself."
                          onChange={(v) => editLine(l.id, { prevCumHrs: v })}
                        />
                      </td>
                      <td className="num rb-calc">{c?.upto ? fmtNum(c.upto) : ""}</td>
                      {ranged && <td className="num rb-calc hw-period">{fmtNum(inPeriod.get(categoryKey(l.equipment))?.[0] || null)}</td>}
                    </tr>
                  );
                })}
                {!sheet.lines.length && (
                  <tr>
                    <td colSpan={cols}>
                      <Empty>No equipment yet. Click “Add equipment”.</Empty>
                    </td>
                  </tr>
                )}
                {sheet.lines.length > 0 && !visible.length && (
                  <tr>
                    <td colSpan={cols}>
                      <Empty>No equipment matches “{filter.q.trim()}”.</Empty>
                    </td>
                  </tr>
                )}
                <tr className="hw-total">
                  <td />
                  <td />
                  <td>TOTAL PLANT &amp; EQUIPMENT</td>
                  <td className="num">{fmtNum(tot.qty)}</td>
                  <td className="num">{fmtNum(tot.working)}</td>
                  <td className="num">{fmtNum(tot.idle)}</td>
                  <td className="num">{pct(util)}</td>
                  <td className="hw-done">
                    {active}/{named.length} Active
                  </td>
                  <td className="num">{fmtNum(tot.prev)}</td>
                  <td className="num">{fmtNum(tot.upto)}</td>
                  {ranged && <td className="num hw-period">{fmtNum(periodTot.working)}</td>}
                </tr>
                <tr className="rb-add">
                  <td colSpan={cols}>
                    <button className="btn small primary" onClick={addEquipment}>
                      <Plus size={14} /> Add equipment
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </Section>
      </div>
      <div hidden>
        <div className="rb-doc inv-doc" ref={docRef}>
          <DailyDocHead kind="Plant, Machinery & Equipment Utilization Log" sheet={sheet} />
          <div className="rb-doc-table">
            <table className="rb-ipc inv-print">
              <thead>
                <tr>
                  <th>S.N.</th>
                  <th>Date</th>
                  <th>Equipment / Plant Description</th>
                  <th>Qty (Nos.)</th>
                  <th>Working Hrs (Today)</th>
                  <th>Idle / Down Hrs</th>
                  <th>Utilization %</th>
                  <th>Condition</th>
                  <th>Prev. Cum. Working Hrs</th>
                  <th>Up-to-Date Cum. Hrs</th>
                </tr>
              </thead>
              <tbody>
                {named.map((l, i) => (
                  <tr key={l.id}>
                    <td className="inv-c">{i + 1}</td>
                      <td className="inv-c">{fmtDate(sheet.date)}</td>
                    <td>{l.equipment}</td>
                    <td className="num">{fmtNum(l.qty)}</td>
                    <td className="num">{fmtNum(l.workingHrs)}</td>
                    <td className="num">{fmtNum(l.idleHrs)}</td>
                    <td className="num">{pct(utilizationOf(l.workingHrs, l.idleHrs))}</td>
                    <td className={`inv-c ${conditionClass(l.condition)}`}>{l.condition}</td>
                    <td className="num">{fmtNum(cum.get(l.id)?.prev ?? 0)}</td>
                    <td className="num">{fmtNum(cum.get(l.id)?.upto ?? 0)}</td>
                  </tr>
                ))}
                <tr className="hw-print-total">
                  <td colSpan={3}>TOTAL PLANT &amp; EQUIPMENT</td>
                  <td className="num">{fmtNum(tot.qty)}</td>
                  <td className="num">{fmtNum(tot.working)}</td>
                  <td className="num">{fmtNum(tot.idle)}</td>
                  <td className="num">{pct(util)}</td>
                  <td className="inv-c">
                    {active}/{named.length} Active
                  </td>
                  <td className="num">{fmtNum(tot.prev)}</td>
                  <td className="num">{fmtNum(tot.upto)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <Signs s={sheet} />
        </div>
      </div>
    </>
  );
}
