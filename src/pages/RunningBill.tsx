import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { BadgeCheck, Download, FileDown, Heading, MapPin, Plus, Printer, Receipt, Ruler, Sigma, Table2, Trash2, Upload, X, Zap } from "lucide-react";
import BillCharts from "../components/BillCharts";
import "../runningBill.css";
import { records } from "../api";
import { useApp } from "../context";
import { useCollection } from "../useCollection";
import type { BillItem, Contractor, MeasureMain, MeasureRow, RunningBill } from "../types";
import {
  DEFAULT_ELECTRICAL_PCT,
  DEFAULT_PLUMBING_PCT,
  DEFAULT_VAT_PCT,
  DEFAULT_ADVANCE_PCT,
  DEFAULT_INCOME_TAX_PCT,
  DEFAULT_RETENTION_PCT,
  amountInWords,
  billSections,
  calcIpc,
  billName,
  calcItem,
  defaultBillName,
  ipcNoText,
  linkAll,
  linkToPrevious,
  newItemId,
  nextBillFrom,
  previousBill,
  certification,
  certTotals,
  type Amounts,
  type BillSection,
  type CertFigures,
  type CertRow,
  type IpcTotals,
} from "../billCalc";
import { exportBill, importBill } from "../billExcel";
import { fmtDate, today } from "../utils";
import { askConfirm, confirmDelete } from "../confirm";
import { printDoc } from "../print";
import { Empty, NeedProject, Tabs } from "../components/ui";
import Modal from "../components/Modal";
import RecordForm from "../components/RecordForm";
import { CONTRACTOR_FIELDS } from "../contractorFields";

const money = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Amount in a table cell: blank instead of 0.00 until there is something to show. */
const cellMoney = (n: number) => (n ? money(n) : "");
/** Physical progress: amount up to date / amount as per BoQ, e.g. "66.00%"; blank until there is progress. */
const progress = (done: number, boq: number) => (done && boq ? `${((done / boq) * 100).toFixed(2)}%` : "");

type Draft = RunningBill;

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Column letters over the 14 columns of the abstract of cost, like a spreadsheet. */
const COL_LETTERS = "ABCDEFGHIJKLMN".split("");

/** The column number of the table cell a focused element sits in (0 if none). */
const colOf = (el: EventTarget) =>
  el instanceof HTMLElement ? Number(el.closest<HTMLElement>("td[data-col]")?.dataset.col ?? 0) : 0;

function NumInput({
  value,
  onChange,
  label,
  invalid,
  placeholder,
}: {
  value?: number;
  onChange: (v: number | undefined) => void;
  label: string;
  invalid?: string;
  /** Shown greyed while the cell is blank. */
  placeholder?: string;
}) {
  return (
    <input
      className={`rb-in num ${invalid ? "rb-bad" : ""}`}
      title={invalid}
      type="number"
      step="any"
      aria-label={label}
      placeholder={placeholder}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
    />
  );
}

/** The selected project's location and capacity, as small chips (the project name is already in the top bar). */
function ProjectMeta() {
  const { project } = useApp();
  if (!project) return null;
  const missing = (
    <a className="rb-meta-missing" href="#/projects" title="Add it in Projects">
      not set
    </a>
  );
  return (
    <div className="rb-meta" aria-label="Project details">
      <span className="rb-meta-chip">
        <MapPin size={15} aria-hidden />
        <span className="rb-meta-label">Location</span>
        {project.location?.trim() ? <strong>{project.location}</strong> : missing}
      </span>
      <span className="rb-meta-chip">
        <Zap size={15} aria-hidden />
        <span className="rb-meta-label">Capacity</span>
        {project.capacityMW ? <strong>{project.capacityMW.toLocaleString("en-IN")} MW</strong> : missing}
      </span>
    </div>
  );
}

/** Tab ids besides the bills' own ids. */
const NEW = "__new";

/** The parts of one IPC, like the sheets of the IPC workbook. */
type Part = "boq" | "invoice" | "measurements" | "summary" | "certification";
const PARTS: { value: Part; label: ReactNode }[] = [
  { value: "boq", label: <><Table2 size={15} aria-hidden /> BOQ</> },
  { value: "invoice", label: <><Receipt size={15} aria-hidden /> Invoice</> },
  { value: "measurements", label: <><Ruler size={15} aria-hidden /> Measurements</> },
  { value: "summary", label: <><Sigma size={15} aria-hidden /> Summary</> },
  { value: "certification", label: <><BadgeCheck size={15} aria-hidden /> Certification</> },
];

export default function RunningBillPage() {
  const { project } = useApp();
  const filter = project ? { projectId: project.id } : null;
  const bills = useCollection("runningBills", filter);
  const contractorList = useCollection("contractors", filter);
  const contractors = contractorList.rows;
  /** The open tab: a bill id, or NEW (a bill not saved yet). Empty = the latest bill. */
  const [active, setActive] = useState("");
  /** An Excel file read for a new IPC, shown in the import preview. */
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [newDraft, setNewDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  /** BOQ, Invoice, Measurements or Summary: stays the same when you switch between bills. */
  const [part, setPart] = useState<Part>("boq");
  const importRef = useRef<HTMLInputElement>(null);
  /** The open bill has unsaved changes (kept up to date by the editor). */
  const dirtyRef = useRef(false);

  // When an earlier bill has changed, save the new "Cumulative upto previous bill" figures of the
  // later bills straight away, so opening a bill never starts with changes you did not make.
  const syncing = useRef(new Set<string>());
  const { rows, reload } = bills;
  useEffect(() => {
    const stale = linkAll(rows).changed.filter((b) => !syncing.current.has(b.id));
    if (!stale.length) return;
    stale.forEach((b) => syncing.current.add(b.id));
    void Promise.allSettled(stale.map((b) => records.update("runningBills", b.id, { items: b.items }))).then((res) => {
      // A bill that could not be saved is not retried (no loop); it updates when you save it yourself.
      res.forEach((r, i) => r.status === "fulfilled" && syncing.current.delete(stale[i]!.id));
      return reload();
    });
  }, [rows, reload]);

  if (!project) return <NeedProject />;

  // Each bill's "Cumulative upto previous bill" follows the bill before it.
  const linked = linkAll(bills.rows).bills;
  const tabs = [...linked].sort((a, b) => a.ipcNo - b.ipcNo);
  const latest = tabs[tabs.length - 1];
  const current =
    active === NEW && newDraft
      ? NEW
      : bills.rows.some((b) => b.id === active)
        ? active
        : (latest?.id ?? (newDraft ? NEW : ""));

  const blank = (): Draft => ({
    id: "",
    createdAt: "",
    updatedAt: "",
    projectId: project.id,
    billDate: today(),
    ...nextBillFrom(latest),
  });

  /** Leave the open bill, after asking if it has unsaved changes. */
  const leave = async () => {
    if (!dirtyRef.current) return true;
    const ok = await askConfirm({
      title: "Leave without saving?",
      message: "You have unsaved changes in this bill. They will be lost.",
      confirmLabel: "Leave without saving",
      cancelLabel: "Keep editing",
      danger: true,
    });
    if (ok) dirtyRef.current = false;
    return ok;
  };
  const goTo = async (tab: string) => {
    if (tab === current || !(await leave())) return;
    if (current === NEW) setNewDraft(null); // an unsaved new bill is dropped when you leave it
    setActive(tab);
  };
  const addNew = async (draft?: Draft) => {
    if (!(await leave())) return;
    setNewDraft(draft ?? blank());
    setActive(NEW);
  };
  const discardNew = async () => {
    if (current === NEW && !(await leave())) return;
    setNewDraft(null);
    if (active === NEW) setActive("");
  };

  /** Read the file and show what it holds; the new IPC opens only after "Import" in the preview. */
  const importNew = async (file: File) => {
    setError("");
    try {
      const data = await importBill(file);
      const base = blank();
      const draft: Draft = { ...base, ...stripUndefined(data), ipcNo: data.ipcNo ?? base.ipcNo, items: data.items };
      const prev = previousBill(draft, linked);
      setPendingImport({
        fileName: file.name,
        bill: { ...draft, items: linkToPrevious(draft.items, prev).items },
        replacing: 0,
        apply: () => void addNew(draft),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read that file");
    }
  };

  const open: Draft | null =
    current === NEW ? newDraft : current ? (linked.find((r) => r.id === current) ?? null) : null;

  const sheetBar = (
    <div className="rb-sheets">
      <div className="rb-sheet-list" role="tablist" aria-label="Running bills">
        {tabs.map((b) => (
          <button
            key={b.id}
            role="tab"
            aria-selected={current === b.id}
            className={`rb-sheet ${current === b.id ? "on" : ""}`}
            onClick={() => void goTo(b.id)}
            title={`${billName(b)}${b.billDate ? ` · ${fmtDate(b.billDate)}` : ""}`}
          >
            {billName(b)}
          </button>
        ))}
        {newDraft && (
          <span className={`rb-sheet rb-sheet-new ${current === NEW ? "on" : ""}`}>
            <button role="tab" aria-selected={current === NEW} onClick={() => void goTo(NEW)}>
              {billName(newDraft)} <em>not saved</em>
            </button>
            <button className="rb-sheet-x" aria-label="Discard the new bill" title="Discard the new bill" onClick={() => void discardNew()}>
              <X size={13} />
            </button>
          </span>
        )}
        <button className="rb-sheet-add" aria-label="Add a running bill" title="Add the next IPC" onClick={() => void addNew()}>
          <Plus size={17} />
        </button>
      </div>
    </div>
  );

  return (
    <>
      {sheetBar}
      <input
        ref={importRef}
        type="file"
        accept=".xlsx"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void importNew(f);
        }}
      />
      {error && <p className="form-error">{error}</p>}
      {bills.error && <p className="form-error">{bills.error}</p>}
      {pendingImport && <ImportPreview pending={pendingImport} onCancel={() => setPendingImport(null)} />}
      {open ? (
        <BillEditor
          key={open.id || NEW}
          initial={open}
          contractors={contractors}
          onAddContractor={(data) => contractorList.create({ ...data, projectId: project.id })}
          allBills={bills.rows}
          dirtyRef={dirtyRef}
          part={part}
          onPart={setPart}
          onSave={async (d) => {
            const { id, createdAt, updatedAt, ...data } = d;
            void createdAt;
            void updatedAt;
            const saved = id ? await bills.update(id, data) : await bills.create(data);
            // Carry the new quantities into the later bills (2nd -> 3rd -> ...).
            const others = bills.rows.filter((b) => b.id !== saved.id);
            for (const b of linkAll([...others, saved]).changed) {
              if (b.id !== saved.id) await bills.update(b.id, { items: b.items });
            }
            if (!id) {
              // the new tab becomes a normal bill tab
              dirtyRef.current = false;
              setNewDraft(null);
              setActive(saved.id);
            }
            return saved;
          }}
          onDelete={
            open.id
              ? async () => {
                  await bills.remove(open.id);
                  dirtyRef.current = false;
                  setActive("");
                }
              : undefined
          }
        />
      ) : bills.loading ? (
        <p className="muted">Loading running bills…</p>
      ) : (
        <>
          <ProjectMeta />
          <Empty
            action={
              <>
                <button className="btn primary" onClick={() => void addNew()}>
                  + New running bill
                </button>{" "}
                <button className="btn ghost" onClick={() => importRef.current?.click()}>
                  <Upload size={16} /> Import Excel
                </button>
              </>
            }
          >
            No running bills yet. Start IPC : 01, or import it from Excel.
          </Empty>
        </>
      )}
    </>
  );
}

const stripUndefined = <T extends object>(o: T): Partial<T> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "")) as Partial<T>;

function BillEditor({
  initial,
  contractors,
  onAddContractor,
  allBills,
  dirtyRef,
  part,
  onPart,
  onSave,
  onDelete,
}: {
  initial: Draft;
  contractors: Contractor[];
  /** Saves a new contractor of this project (the "+" next to Contractor). */
  onAddContractor: (data: Partial<Contractor>) => Promise<Contractor>;
  /** Every bill of the project, to take "Cumulative upto previous bill" from the bill before this one. */
  allBills: RunningBill[];
  /** Kept equal to "this bill has unsaved changes", so the tabs can ask before leaving it. */
  dirtyRef: { current: boolean };
  part: Part;
  onPart: (p: Part) => void;
  onSave: (d: Draft) => Promise<Draft>;
  onDelete?: () => Promise<void>;
}) {
  const chain = useMemo(() => linkAll(allBills).bills, [allBills]);
  /** Copy the previous bill's cumulative quantities into this one. */
  const relink = (b: Draft) => {
    const l = linkToPrevious(b.items, previousBill(b, chain));
    return { bill: l.changed ? { ...b, items: l.items } : b, changed: l.changed };
  };
  const [start] = useState(() => relink({ ...initial, name: billName(initial) }));
  const [bill, setBill] = useState<Draft>(start.bill);
  const [dirty, setDirty] = useState(!initial.id || start.changed);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState(
    initial.id && start.changed ? "Cumulative upto previous bill updated from the previous IPC. Save to keep it." : "",
  );
  const [focusRow, setFocusRow] = useState("");
  const [activeCol, setActiveCol] = useState(0);
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty, dirtyRef]);

  const t = useMemo(() => calcIpc(bill), [bill]);
  const sections = useMemo(() => billSections(bill.items), [bill.items]);
  /** Sub-total rows go under each section of the BOQ, when the bill has headings. */
  const subTotalAt = new Map(sections.some((s) => s.id) ? sections.map((s) => [s.end, s] as const) : []);
  const prevBill = previousBill(bill, chain);
  /** Complete Certification: this IPC and every saved IPC before it, oldest first. */
  const cert = useMemo<CertData>(() => {
    const bills = [...chain.filter((b) => b.id !== bill.id && b.ipcNo < bill.ipcNo), bill].sort((a, b) => a.ipcNo - b.ipcNo);
    return { bills, rows: certification(bills) };
  }, [chain, bill]);
  /** Items whose previous quantity comes from the previous bill (shown read-only). */
  const fromPrev = linkToPrevious(bill.items, prevBill).linked;
  const name = billName(bill);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // After "+ Add row", jump to the new row so you can start typing straight away.
  useEffect(() => {
    if (!focusRow) return;
    const row = document.querySelector<HTMLElement>(`[data-row="${focusRow}"]`);
    row?.scrollIntoView({ block: "center", behavior: "smooth" });
    row?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
    setFocusRow("");
  }, [focusRow]);

  const edit = (patch: Partial<Draft>) => {
    setBill((b) => relink({ ...b, ...patch }).bill);
    setDirty(true);
    setNote("");
  };
  const editItem = (id: string, patch: Partial<BillItem>) => edit({ items: bill.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) });
  const addRow = () => {
    const id = newItemId();
    edit({ items: [...bill.items, { id, kind: "item", code: "", description: "" }] });
    setFocusRow(id);
  };
  /**
   * Spreadsheet keys in the table: Enter / Shift+Enter and the up / down arrows move to the
   * same column in the next / previous row (heading rows only have Item no and Description);
   * the left / right arrows move to the next cell you can type in on the same row (grey cells are skipped).
   * Number cells move straight away, as in Excel. In a text cell the caret moves first and the arrow
   * leaves the cell from the start / end of the text (or when all of it is selected).
   * In a description, Alt+Enter starts a new line, and up / down move between lines first.
   */
  const gridKeysFor = (setText: (rowId: string, value: string) => void) => (e: ReactKeyboardEvent<HTMLTableSectionElement>) => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
    const td = el.closest<HTMLElement>("td[data-col]");
    const tr = td?.closest<HTMLElement>("tr[data-row]");
    if (!td || !tr) return;
    const isText = el instanceof HTMLTextAreaElement;

    if (isText && e.key === "Enter" && e.altKey) {
      e.preventDefault();
      const { selectionStart: s, selectionEnd: f, value } = el;
      setText(tr.dataset.row!, value.slice(0, s) + "\n" + value.slice(f));
      requestAnimationFrame(() => el.setSelectionRange(s + 1, s + 1));
      return;
    }

    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
      const fwd = e.key === "ArrowRight";
      if (el.type !== "number") {
        const s = el.selectionStart ?? 0;
        const f = el.selectionEnd ?? 0;
        const len = el.value.length;
        const allSelected = s === 0 && f === len;
        if (!allSelected && (fwd ? f < len : s > 0)) return; // still room to move the caret
      }
      const cells = [...tr.querySelectorAll<HTMLElement>("td[data-col]")];
      const step = fwd ? 1 : -1;
      for (let j = cells.indexOf(td) + step; j >= 0 && j < cells.length; j += step) {
        const target = cells[j]!.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
        if (target) {
          e.preventDefault();
          target.focus();
          target.select();
          return;
        }
      }
      return;
    }

    let dir = 0;
    if (e.key === "Enter" && !e.altKey && !e.ctrlKey && !e.metaKey) dir = e.shiftKey ? -1 : 1;
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      dir = e.key === "ArrowDown" ? 1 : -1;
      // Inside a multi-line description, only leave the cell from its first / last line.
      if (isText) {
        const before = el.value.slice(0, el.selectionStart);
        const after = el.value.slice(el.selectionEnd);
        if (dir < 0 ? before.includes("\n") : after.includes("\n")) return;
      }
    }
    if (!dir) return;
    e.preventDefault();

    const col = td.dataset.col;
    let next = (dir > 0 ? tr.nextElementSibling : tr.previousElementSibling) as HTMLElement | null;
    while (next) {
      const target = next.querySelector<HTMLInputElement | HTMLTextAreaElement>(`td[data-col="${col}"] :is(input, textarea)`);
      if (target) {
        target.focus();
        target.select();
        return;
      }
      next = (dir > 0 ? next.nextElementSibling : next.previousElementSibling) as HTMLElement | null;
    }
  };

  const gridKeys = gridKeysFor((id, description) => editItem(id, { description }));
  const removeRow = (id: string) => edit({ items: bill.items.filter((it) => it.id !== id) });
  const addHeading = () => {
    const id = newItemId();
    edit({ items: [...bill.items, { id, kind: "group", code: "", description: "" }] });
    setFocusRow(id);
  };

  /** Changing the IPC number also changes the name, unless you gave the bill a name of your own. */
  const setIpcNo = (ipcNo: number) => {
    const wasDefault = billName(bill) === defaultBillName(bill.ipcNo);
    edit({ ipcNo, ...(wasDefault && ipcNo >= 1 ? { name: defaultBillName(ipcNo) } : {}) });
  };

  const save = async () => {
    setError("");
    if (!Number.isInteger(bill.ipcNo) || bill.ipcNo < 1) return setError("IPC No. must be 1 or more");
    setSaving(true);
    try {
      const saved = await onSave({ ...bill, name: name });
      setBill(saved);
      setDirty(false);
      setNote("Saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  /** Read the file, then show what it holds; nothing changes until "Import" in the preview. */
  const doImport = async (file: File) => {
    setError("");
    try {
      const data = await importBill(file);
      // This bill keeps its own IPC No. and name; the file only fills in the rows and details.
      const { ipcNo: fileIpc, name: _fileName, ...rest } = stripUndefined(data);
      void _fileName;
      const patch = { ...rest, items: data.items };
      setPendingImport({
        fileName: file.name,
        bill: relink({ ...bill, ...patch }).bill,
        replacing: bill.items.length,
        otherIpc: fileIpc !== undefined && fileIpc !== bill.ipcNo ? fileIpc : undefined,
        apply: () => {
          edit(patch);
          setNote(`Imported ${data.items.filter((i) => i.kind === "item").length} items. Check them, then Save.`);
        },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read that file");
    }
  };

  const doExport = async () => {
    setError("");
    try {
      await exportBill({ ...bill, name });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create the Excel file");
    }
  };

  const [addingContractor, setAddingContractor] = useState(false);
  /** The read-only copy of the abstract of cost that "Print" prints. */
  const boqDocRef = useRef<HTMLDivElement>(null);
  const fullDocRef = useRef<HTMLDivElement>(null);
  const { project } = useApp();
  const pick = (id: string) => {
    const c = contractors.find((x) => x.id === id);
    edit({ contractorId: id || undefined, contractorName: c?.name });
  };

  const itemCount = bill.items.filter((i) => i.kind === "item").length;

  // ---- Measurements: its own sheet of main points (1, 2, …) and sub points (1.1, 1.2, …)
  const ms = bill.measurements ?? [];
  const setMs = (next: MeasureMain[]) => edit({ measurements: next });
  const mTotal = measureTotal;
  const subNo = (m: MeasureMain, k: number) => `${m.no.trim() || ms.indexOf(m) + 1}.${k}`;
  // Every cell of a line is typed in by hand: Area and Quantity are not calculated from the dimensions.
  // Only a main point's total (the sum of its sub points' quantities) is worked out.
  const editMain = (id: string, patch: Partial<MeasureRow>) => setMs(ms.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  const editSub = (mainId: string, id: string, patch: Partial<MeasureRow>) =>
    setMs(ms.map((m) => (m.id === mainId ? { ...m, subs: m.subs.map((r) => (r.id === id ? { ...r, ...patch } : r)) } : m)));
  const setMeasureText = (id: string, description: string) =>
    setMs(
      ms.map((m) =>
        m.id === id ? { ...m, description } : { ...m, subs: m.subs.map((r) => (r.id === id ? { ...r, description } : r)) },
      ),
    );
  const addMain = () => {
    const id = newItemId();
    setMs([...ms, { id, no: String(ms.length + 1), description: "", subs: [] }]);
    setFocusRow(id);
  };
  const addSub = (m: MeasureMain) => {
    const id = newItemId();
    const row: MeasureRow = { id, no: subNo(m, m.subs.length + 1), description: "", unit: m.unit };
    setMs(ms.map((x) => (x.id === m.id ? { ...x, subs: [...x.subs, row] } : x)));
    setFocusRow(id);
  };
  const removeMain = async (m: MeasureMain) => {
    if (m.subs.length && !(await confirmDelete(`point ${m.no || ""}`.trim(), `Its ${m.subs.length} sub point${m.subs.length === 1 ? " is" : "s are"} deleted too.`)))
      return;
    setMs(ms.filter((x) => x.id !== m.id));
  };
  const removeSub = (mainId: string, id: string) =>
    setMs(ms.map((m) => (m.id === mainId ? { ...m, subs: m.subs.filter((r) => r.id !== id) } : m)));
  const measureKeys = gridKeysFor(setMeasureText);
  const fmtQty = (v: number) => (v ? String(round6(v)) : "");

  /** One line of the Measurements table. `total` is set on a main point that has sub points (its quantity is their total). */
  const measureRow = (r: MeasureRow, change: (p: Partial<MeasureRow>) => void, remove: () => void, total?: number) => {
    const isMain = "subs" in r;
    const rolled = total !== undefined;
    return (
      <tr key={r.id} data-row={r.id} className={isMain ? "rb-m-main" : "rb-m-sub"}>
        <td className="rb-actions">
          <button className="icon-btn" aria-label={isMain ? "Delete main point" : "Delete sub point"} title="Delete" onClick={remove}>
            <Trash2 size={14} />
          </button>
        </td>
        <td data-col={1}>
          <input className="rb-in" aria-label="S.N." value={r.no} onChange={(e) => change({ no: e.target.value })} />
        </td>
        <td className="rb-desc" data-col={2}>
          <textarea
            className="rb-in"
            rows={1}
            aria-label="Description"
            title="Alt+Enter for a new line"
            value={r.description}
            onChange={(e) => change({ description: e.target.value })}
          />
        </td>
        <td data-col={3}>
          <input className="rb-in rb-unit" aria-label="Unit" value={r.unit ?? ""} onChange={(e) => change({ unit: e.target.value })} />
        </td>
        {rolled ? (
          <>
            <td className="rb-calc" data-col={4} />
            <td className="rb-calc" data-col={5} />
            <td className="rb-calc" data-col={6} />
            <td className="rb-calc" data-col={7} />
            <td className="num rb-calc rb-m-total" data-col={8} title="Total of the sub points below">
              {fmtQty(total)}
            </td>
          </>
        ) : (
          <>
            <td data-col={4}>
              <NumInput label="Length" value={r.length} onChange={(v) => change({ length: v })} />
            </td>
            <td data-col={5}>
              <NumInput label="Breadth" value={r.breadth} onChange={(v) => change({ breadth: v })} />
            </td>
            <td data-col={6}>
              <NumInput label="Height" value={r.height} onChange={(v) => change({ height: v })} />
            </td>
            <td data-col={7}>
              <NumInput label="Area" value={r.area} onChange={(v) => change({ area: v })} />
            </td>
            <td data-col={8}>
              <NumInput label="Quantity" value={r.qty} onChange={(v) => change({ qty: v })} />
            </td>
          </>
        )}
        <td data-col={9}>
          <input className="rb-in" aria-label="Remarks" value={r.remarks ?? ""} onChange={(e) => change({ remarks: e.target.value })} />
        </td>
      </tr>
    );
  };


  /** One row of the BOQ (abstract of cost) table. */
  const boqRow = (it: BillItem, i: number) => {
    const actions = (
      <td className="rb-actions">
        <span className="rb-rownum">{i + 1}</span>
        <button className="icon-btn" aria-label="Delete row" title="Delete row" onClick={() => removeRow(it.id)}>
          <Trash2 size={14} />
        </button>
      </td>
    );
    if (it.kind === "group") {
      return (
        <tr key={it.id} data-row={it.id} className="rb-group">
          {actions}
          <td data-col={1}>
            <input className="rb-in" aria-label="Item no" value={it.code} onChange={(e) => editItem(it.id, { code: e.target.value })} />
          </td>
          <td colSpan={13} data-col={2}>
            <input
              className="rb-in"
              aria-label="Heading"
              placeholder="Heading, e.g. Earthwork"
              value={it.description}
              onChange={(e) => editItem(it.id, { description: e.target.value })}
            />
          </td>
        </tr>
      );
    }
    const c = calcItem(it);
    return (
      <tr key={it.id} data-row={it.id}>
        {actions}
        <td data-col={1}>
          <input className="rb-in" aria-label="Item no" value={it.code} onChange={(e) => editItem(it.id, { code: e.target.value })} />
        </td>
        <td className="rb-desc" data-col={2}>
          <textarea
            className="rb-in"
            rows={2}
            aria-label="Description"
            title="Alt+Enter for a new line"
            value={it.description}
            onChange={(e) => editItem(it.id, { description: e.target.value })}
          />
        </td>
        <td data-col={3}>
          <input className="rb-in rb-unit" aria-label="Unit" value={it.unit ?? ""} onChange={(e) => editItem(it.id, { unit: e.target.value })} />
        </td>
        <td data-col={4}><NumInput label="BOQ quantity" value={it.boqQty} onChange={(v) => editItem(it.id, { boqQty: v })} /></td>
        <td data-col={5}><NumInput label="Rate" value={it.rate} onChange={(v) => editItem(it.id, { rate: v })} /></td>
        <td className="num rb-calc" data-col={6}>{cellMoney(c.boqAmount)}</td>
        {/* Up to previous bill: certified quantity (from the bill before) and amount */}
        {fromPrev.has(it.id) && prevBill ? (
          <td
            className="num rb-calc rb-linked"
            data-col={7}
            title={`From “Up to date” quantity in ${billName(prevBill)}`}
          >
            {it.prevQty ? round6(it.prevQty) : ""}
          </td>
        ) : (
          <td data-col={7}><NumInput label="Certified quantity up to previous bill" value={it.prevQty} onChange={(v) => editItem(it.id, { prevQty: v })} /></td>
        )}
        <td className="num rb-calc" data-col={8}>{cellMoney(c.prevAmount)}</td>
        {/* This bill */}
        <td data-col={9}><NumInput label="Certified quantity this bill" value={it.thisQty} onChange={(v) => editItem(it.id, { thisQty: v })} /></td>
        <td className="num rb-calc" data-col={10}>{cellMoney(c.thisAmount)}</td>
        {/* Up to date = previous + this bill */}
        <td data-col={11}>
          <NumInput
            label="Quantity up to date"
            value={!it.prevQty && it.thisQty == null ? undefined : round6(c.cumQty)}
            invalid={(it.thisQty ?? 0) < 0 ? "Up to date is less than the previous quantity" : undefined}
            onChange={(v) => editItem(it.id, { thisQty: round6((v ?? 0) - (it.prevQty ?? 0)) })}
          />
        </td>
        <td className="num rb-calc" data-col={12}>{cellMoney(c.cumAmount)}</td>
        <td className="num rb-calc" data-col={13}>{progress(c.cumAmount, c.boqAmount)}</td>
        <td className="rb-status" data-col={14}>
          <input className="rb-in" aria-label="Remarks" value={it.remarks ?? ""} onChange={(e) => editItem(it.id, { remarks: e.target.value })} />
        </td>
      </tr>
    );
  };

  return (
    <>
      <div className="page-header">
        <div className="rb-title-wrap">
          <div className="rb-title-row">
            <input
              className="rb-title"
              aria-label="Bill name"
              title="Click to rename this bill"
              size={Math.max((bill.name ?? "").length, 8)}
              value={bill.name ?? ""}
              onChange={(e) => edit({ name: e.target.value })}
            />
            <ProjectMeta />
          </div>
          <p className="muted">{dirty ? note || "Unsaved changes" : note || "All changes saved"} · click the name to rename the bill</p>
        </div>
        <div className="page-actions">
          <button className="btn ghost" onClick={() => importRef.current?.click()}>
            <Upload size={16} /> Import Excel
          </button>
          <button className="btn ghost" onClick={doExport} disabled={!bill.items.length}>
            <Download size={16} /> Export Excel
          </button>
          <button
            className="btn ghost"
            title="BOQ, invoice, measurements, summary, complete certification and charts of this IPC in one PDF"
            onClick={() => fullDocRef.current && printDoc(fullDocRef.current, `${name.replace(/\s*:\s*/g, " ")} – ${project?.name ?? "IPC"}`, "pdf")}
          >
            <FileDown size={16} /> Export PDF
          </button>
          <button className="btn primary" onClick={save} disabled={saving || !dirty}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
      <input
        ref={importRef}
        type="file"
        accept=".xlsx"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void doImport(f);
        }}
      />
      {error && <p className="form-error">{error}</p>}

      <div className="rb-parts">
        <Tabs tabs={PARTS} value={part} onChange={onPart} />
      </div>

      {part === "boq" && (
        <div className="rb-sections">
          {/* 1. who and what this bill is for */}
          <section className="card rb-section">
            <div className="rb-section-head">
              <span className="rb-step">1</span>
              <div>
                <h2>Bill details</h2>
                <p className="muted">Name, number and date of this bill, and who it is between.</p>
              </div>
            </div>
            <div className="rb-head">
              <label className="rb-wide">
                Bill Name
                <input
                  value={bill.name ?? ""}
                  onChange={(e) => edit({ name: e.target.value })}
                />
              </label>
              <label>
                IPC No.
                <input type="number" min={1} value={bill.ipcNo} onChange={(e) => setIpcNo(Number(e.target.value))} />
              </label>
              <label>
                Bill Date
                <input type="date" value={bill.billDate ?? ""} onChange={(e) => edit({ billDate: e.target.value })} />
              </label>
              <label>
                Month
                <input value={bill.month ?? ""} placeholder="e.g. Magh 2080" onChange={(e) => edit({ month: e.target.value })} />
              </label>
              <label>
                Employer
                <input value={bill.employer ?? ""} onChange={(e) => edit({ employer: e.target.value })} />
              </label>
              <label>
                Contractor
                <span className="rb-pick">
                  <select value={bill.contractorId ?? ""} onChange={(e) => pick(e.target.value)}>
                    <option value="">Choose a contractor…</option>
                    {contractors.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn ghost rb-pick-add"
                    aria-label="Add a contractor"
                    title="Add a contractor"
                    onClick={(e) => {
                      e.preventDefault();
                      setAddingContractor(true);
                    }}
                  >
                    <Plus size={17} />
                  </button>
                </span>
              </label>
              <label>
                Consultant
                <input value={bill.consultant ?? ""} onChange={(e) => edit({ consultant: e.target.value })} />
              </label>
              <label>
                Contract No.
                <input value={bill.contractNo ?? ""} onChange={(e) => edit({ contractNo: e.target.value })} />
              </label>
              <label>
                Date of Agreement
                <input type="date" value={bill.agreementDate ?? ""} onChange={(e) => edit({ agreementDate: e.target.value })} />
              </label>
              <label>
                Work Completion Date
                <input type="date" value={bill.completionDate ?? ""} onChange={(e) => edit({ completionDate: e.target.value })} />
              </label>
            </div>
          </section>

          {/* 2. the measured work */}
          <section className="card rb-section">
            <div className="rb-section-head">
              <span className="rb-step">2</span>
              <div>
                <h2>Abstract of cost</h2>
                <p className="muted">
                  {itemCount} item{itemCount === 1 ? "" : "s"}. Fill in the white cells. Grey cells work themselves out. This Bill and Up to Date quantities are linked: change one and the other follows.
                </p>
              </div>
              <button
                className="btn ghost rb-head-btn"
                disabled={!bill.items.length}
                onClick={() => boqDocRef.current && printDoc(boqDocRef.current, `${name} – Abstract of Cost`)}
              >
                <Printer size={16} /> Print
              </button>
            </div>
            <div className="rb-wrap">
              <table className="rb-table xl-sheet">
                <thead>
                  <tr className="rb-letters">
                    <th className="rb-act-h rb-corner" aria-hidden />
                    {COL_LETTERS.map((l, i) => (
                      <th key={l} className={activeCol === i + 1 ? "on" : undefined}>
                        {l}
                      </th>
                    ))}
                  </tr>
                  <tr>
                    <th rowSpan={2} className="rb-act-h">S.N.</th>
                    <th rowSpan={2}>Items No.</th>
                    <th rowSpan={2} className="rb-desc">Item Descriptions</th>
                    <th colSpan={4} className="rb-g-boq">As per BoQ</th>
                    <th colSpan={2} className="rb-g-prev">Up to Previous Bill</th>
                    <th colSpan={2} className="rb-g-qty">This Bill</th>
                    <th colSpan={2} className="rb-g-amt">Up to Date</th>
                    <th rowSpan={2}>Physical Progress</th>
                    <th rowSpan={2}>Remarks</th>
                  </tr>
                  <tr>
                    <th className="rb-g-boq">Unit</th>
                    <th className="rb-g-boq">Quantity</th>
                    <th className="rb-g-boq">Unit Rate (NRs.)</th>
                    <th className="rb-g-boq">Amount (NRs.)</th>
                    <th className="rb-g-prev">Certified Quantity</th>
                    <th className="rb-g-prev">Certified Amount (Rs)</th>
                    <th className="rb-g-qty">Certified Quantity</th>
                    <th className="rb-g-qty">Certified Amount (Rs)</th>
                    <th className="rb-g-amt">Quantity</th>
                    <th className="rb-g-amt">Amount (NRs.)</th>
                  </tr>
                </thead>
                <tbody onKeyDown={gridKeys} onFocus={(e) => setActiveCol(colOf(e.target))} onBlur={() => setActiveCol(0)}>
                  {bill.items.map((it, i) => (
                    <Fragment key={it.id}>
                      {boqRow(it, i)}
                      {subTotalAt.has(i) && <SubTotalRow section={subTotalAt.get(i)!} />}
                    </Fragment>
                  ))}
                  {bill.items.some((it) => it.kind === "item") && <SubTotalRow total={t.works} />}
                  {!bill.items.length && (
                    <tr>
                      <td colSpan={15}>
                        <Empty>No rows yet. Click “Add row”, or use Import Excel.</Empty>
                      </td>
                    </tr>
                  )}
                  <tr className="rb-add">
                    <td colSpan={15}>
                      <button className="btn small primary" onClick={addRow}>
                        <Plus size={14} /> Add row
                      </button>{" "}
                      <button className="btn small ghost" onClick={addHeading}>
                        <Heading size={14} /> Add heading
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <div hidden>
            <BoqDoc bill={bill} t={t} docRef={boqDocRef} />
          </div>
          {onDelete && (
            <div className="rb-danger rb-danger-end">
              <button
                className="btn danger-ghost"
                onClick={async () => {
                  if (await confirmDelete(`“${name}”`)) await onDelete();
                }}
              >
                Delete this bill
              </button>
            </div>
          )}
        </div>
      )}

      {addingContractor && (
        <Modal title="Add contractor" onClose={() => setAddingContractor(false)}>
          <RecordForm
            fields={CONTRACTOR_FIELDS}
            initial={{ type: "civil", status: "Mobilizing" }}
            onCancel={() => setAddingContractor(false)}
            onSubmit={async (v) => {
              const c = await onAddContractor(v as Partial<Contractor>);
              edit({ contractorId: c.id, contractorName: c.name });
              setAddingContractor(false);
            }}
          />
        </Modal>
      )}

      {part === "measurements" && (
        <section className="card rb-section">
          <div className="rb-section-head">
            <div>
              <h2>Measurements</h2>
              <p className="muted">
                Quantity calculation sheet for this bill, filled in on its own. Add main points (1, 2, …) and their sub points
                (1.1, 1.2, …). Type every value in yourself, including Area and Quantity. Each main point’s Quantity is the
                total of its sub points.
              </p>
            </div>
          </div>
          <div className="rb-wrap">
            <table className="rb-table xl-sheet rb-measure">
              <thead>
                <tr>
                  <th className="rb-act-h" aria-label="Row actions" />
                  <th>S.N.</th>
                  <th className="rb-desc">Description</th>
                  <th>Unit</th>
                  <th>Length</th>
                  <th>Breadth</th>
                  <th>Height</th>
                  <th>Area</th>
                  <th>Quantity</th>
                  <th>Remarks</th>
                </tr>
              </thead>
              <tbody onKeyDown={measureKeys}>
                {ms.map((m) => (
                  <Fragment key={m.id}>
                    {measureRow(m, (p) => editMain(m.id, p), () => void removeMain(m), m.subs.length ? mTotal(m) : undefined)}
                    {m.subs.map((r) =>
                      measureRow(
                        r,
                        (p) => editSub(m.id, r.id, p),
                        () => removeSub(m.id, r.id),
                      ),
                    )}
                    <tr className="rb-subtotal rb-m-foot">
                      <td className="rb-actions" />
                      <td colSpan={7}>
                        <div className="rb-m-foot-in">
                          <button className="btn small ghost" onClick={() => addSub(m)}>
                            <Plus size={14} /> Add sub point {subNo(m, m.subs.length + 1)}
                          </button>
                          {m.subs.length > 0 && <span>Total of {m.no.trim() || "this point"}</span>}
                        </div>
                      </td>
                      <td className="num">{m.subs.length ? fmtQty(mTotal(m)) : ""}</td>
                      <td />
                    </tr>
                  </Fragment>
                ))}
                {!ms.length && (
                  <tr>
                    <td colSpan={10}>
                      <Empty>No measurements yet. Click “Add main point” to start with 1.</Empty>
                    </td>
                  </tr>
                )}
                <tr className="rb-add">
                  <td colSpan={10}>
                    <button className="btn small primary" onClick={addMain}>
                      <Plus size={14} /> Add main point {ms.length + 1}
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      {part === "summary" && (
        <section className="card rb-section">
          <div className="rb-section-head">
            <div>
              <h2>Summary</h2>
              <p className="muted">
                Each section of the BOQ with its amounts, then VAT and deductions. You can change the percentages and the provisional
                sum.
              </p>
            </div>
          </div>
          <div className="rb-tiles">
            <div className="rb-tile">
              <span>Net payable this bill</span>
              <strong>Rs {money(t.net.thisBill)}</strong>
            </div>
            <div className="rb-tile">
              <span>This bill (with VAT)</span>
              <strong>Rs {money(t.grand.thisBill)}</strong>
            </div>
            <div className="rb-tile">
              <span>Upto this bill (with VAT)</span>
              <strong>Rs {money(t.grand.cum)}</strong>
            </div>
          </div>
          <div className="rb-wrap rb-summary-wrap">
            <IpcTable bill={bill} t={t} sections={sections} edit={edit} />
          </div>
          <p className="rb-words rb-pad-x">
            <strong>Net payable this bill in words:</strong> {amountInWords(t.net.thisBill)}
          </p>
        </section>
      )}
      {part === "summary" && <BillCharts bill={bill} name={name} />}

      {part === "invoice" && <InvoiceView bill={bill} name={name} t={t} />}
      {part === "certification" && <CertView bill={bill} name={name} cert={cert} editItem={editItem} />}
      {pendingImport && <ImportPreview pending={pendingImport} onCancel={() => setPendingImport(null)} />}
      <FullDoc bill={bill} name={name} t={t} cert={cert} docRef={fullDocRef} />
    </>
  );
}

/** "Sub-total" under a section of the BOQ, or the "Total" at the end. */
function SubTotalRow({ section, total }: { section?: BillSection; total?: Amounts }) {
  const a = section?.amounts ?? total!;
  return (
    <tr className={section ? "rb-subtotal" : "rb-subtotal rb-total"}>
      <td className="rb-actions" />
      <td colSpan={5} className="rb-subtotal-label">
        {section ? `Sub-Total${section.code ? ` ${section.code}` : ""}` : "Total"}
      </td>
      <td className="num">{cellMoney(a.boq)}</td>
      <td />
      <td className="num">{cellMoney(a.prev)}</td>
      <td />
      <td className="num">{cellMoney(a.thisBill)}</td>
      <td />
      <td className="num">{cellMoney(a.cum)}</td>
      <td className="num">{progress(a.cum, a.boq)}</td>
      <td />
    </tr>
  );
}

type PctKey = "vatPct" | "incomeTaxPct" | "retentionPct" | "advancePct" | "plumbingPct" | "electricalPct";

/**
 * Rows I to X of the IPC, as in the "Summary" and "Invoice" sheets. With `edit` the percentages and the provisional sum
 * can be changed (Summary); without it everything is read-only (Invoice).
 */
function IpcTable({
  bill,
  t,
  sections = [],
  edit,
  invoice,
}: {
  bill: Draft;
  t: IpcTotals;
  sections?: BillSection[];
  edit?: (patch: Partial<Draft>) => void;
  invoice?: boolean;
}) {
  const pct = (label: string, key: PctKey, fallback: number) => {
    const value = bill[key] ?? fallback;
    return edit ? (
      <span className="rb-pct-in">
        <NumInput label={`${label} percent`} value={value} onChange={(v) => edit({ [key]: v } as Partial<Draft>)} />%
      </span>
    ) : (
      <> @ {value}%</>
    );
  };
  const dash = <td className="num muted">—</td>;
  const row = (
    no: string,
    label: ReactNode,
    a: Amounts,
    o: { key?: string; cls?: string; boqOnly?: boolean; pct?: boolean; boqCell?: ReactNode } = {},
  ) => (
    <tr key={o.key ?? no} className={o.cls}>
      <td className="rb-ipc-no">{no}</td>
      <td className="rb-ipc-label">{label}</td>
      {o.boqCell ?? <td className="num">{money(a.boq)}</td>}
      {o.boqOnly ? (
        <>
          {dash}
          {dash}
          {dash}
        </>
      ) : (
        <>
          <td className="num">{money(a.prev)}</td>
          <td className="num">{money(a.thisBill)}</td>
          <td className="num">{money(a.cum)}</td>
        </>
      )}
      <td className="num">{o.pct && a.boq ? `${((a.cum / a.boq) * 100).toFixed(2)}%` : ""}</td>
      {invoice && <td />}
    </tr>
  );
  const boqOnly = (v: number): Amounts => ({ boq: v, cum: 0, thisBill: 0, prev: 0 });

  return (
    <table className="rb-summary rb-ipc">
      {invoice ? (
        <thead>
          <tr>
            <th rowSpan={2}>Items No.</th>
            <th rowSpan={2}>Item Descriptions</th>
            <th rowSpan={2} className="num">As per Contract Amount (NRs)</th>
            <th colSpan={4} className="rb-ipc-group">Progress Payment in Nepalese Rupees</th>
            <th rowSpan={2} className="rb-ipc-vert">
              <span>Remarks</span>
            </th>
          </tr>
          <tr>
            <th className="num">Certified Amount upto Previous Bill (NRs)</th>
            <th className="num">Claimed Amount in this Bill (NRs)</th>
            <th className="num">Amount up to Date (NRs)</th>
            <th className="num rb-ipc-vert">
              <span>% Completion</span>
            </th>
          </tr>
        </thead>
      ) : (
        <thead>
          <tr>
            <th>Item No.</th>
            <th>Item Descriptions</th>
            <th className="num">As per Contract Amount (Rs)</th>
            <th className="num">Upto Previous Bill (Rs)</th>
            <th className="num">This Bill (Rs)</th>
            <th className="num">Upto This Bill (Rs)</th>
            <th className="num">% Completion</th>
          </tr>
        </thead>
      )}
      <tbody>
        {invoice ? (
          row("A", "Works as per BOQ", t.subtotal, { key: "works", pct: true })
        ) : (
          <>
            {sections.map((s) => row(s.code, s.title || "Untitled heading", s.amounts, { key: s.id || "items", pct: true }))}
            {!sections.length && (
              <tr>
                <td colSpan={7} className="muted">
                  No items yet. Add them in the BOQ tab.
                </td>
              </tr>
            )}
            {row("", <>Plumbing (piping work){pct("Plumbing", "plumbingPct", DEFAULT_PLUMBING_PCT)} of BOQ</>, boqOnly(t.plumbing), { key: "plumbing", boqOnly: true })}
            {row("", <>Electrical{pct("Electrical", "electricalPct", DEFAULT_ELECTRICAL_PCT)} of BOQ</>, boqOnly(t.electrical), { key: "electrical", boqOnly: true })}
          </>
        )}
        {row("I", "Total Amount", t.subtotal, { cls: "rb-sub", pct: true })}
        {row("II", <>Value Added Tax (VAT){pct("VAT", "vatPct", DEFAULT_VAT_PCT)} of I</>, t.vat)}
        {row("III", "Total Contract Price with VAT (I + II)", t.grand, { cls: "rb-sub", pct: true })}
        {row("IV", "Provisional Sum for site-specific modification", t.provisional, {
          boqOnly: true,
          boqCell: edit ? (
            <td className="num">
              <NumInput label="Provisional sum" value={bill.provisionalSum} onChange={(v) => edit({ provisionalSum: v })} />
            </td>
          ) : undefined,
        })}
        {row("V", "Grand Total with VAT and Provisional Sum (III + IV)", t.total, { cls: "rb-grand", pct: true })}
        {row("VI", <>Deduction of Income Tax{pct("Income tax", "incomeTaxPct", DEFAULT_INCOME_TAX_PCT)} of I</>, t.incomeTax)}
        {row("VII", <>Retention Money{pct("Retention", "retentionPct", DEFAULT_RETENTION_PCT)} of I</>, t.retention)}
        {row("VIII", <>Repayment of Advance Payment{pct("Advance repayment", "advancePct", DEFAULT_ADVANCE_PCT)} of I</>, t.advance)}
        {row("IX", "Total Deduction (VI + VII + VIII)", t.deductions, { cls: "rb-sub" })}
        {row("X", "Net Payable (V − IX)", t.net, { cls: "rb-grand rb-net" })}
      </tbody>
    </table>
  );
}

/** The invoice of one IPC, laid out like the "Invoice" sheet, ready to print. */
function InvoiceView({ bill, name, t }: { bill: Draft; name: string; t: IpcTotals }) {
  const docRef = useRef<HTMLDivElement>(null);
  return (
    <section className="card rb-section">
      <div className="rb-section-head rb-doc-bar">
        <div>
          <h2>Invoice</h2>
          <p className="muted">Made from the Bill details (BOQ tab) and the totals and deductions (Summary tab).</p>
        </div>
        <button className="btn ghost" onClick={() => docRef.current && printDoc(docRef.current, `${name} – Invoice`)}>
          <Printer size={16} /> Print
        </button>
      </div>
      <InvoiceDoc bill={bill} t={t} docRef={docRef} />
    </section>
  );
}

type DocProps = { bill: Draft; t: IpcTotals; docRef?: RefObject<HTMLDivElement | null> };

/** The invoice document itself (also a page of the full PDF). */
function InvoiceDoc({ bill, t, docRef }: DocProps) {
  const signs: [string, string | undefined][] = [
    ["Prepared By", bill.contractorName],
    ["Checked By", bill.employer],
    ["Verified By", bill.employer],
    ["Recommended By", bill.employer],
    ["Approved By", bill.employer],
  ];
  return (
      <div className="rb-doc" ref={docRef}>
        <DocHead
          bill={bill}
          kind={
            <>
              Invoice No. {ipcNoText(bill.ipcNo)}
            </>
          }
        />
        <div className="rb-doc-table">
          <IpcTable bill={bill} t={t} invoice />
        </div>
        <p className="rb-words">
          <strong>Net payable this bill in words:</strong> {amountInWords(t.net.thisBill)}
        </p>
        <div className="rb-signs">
          {signs.map(([role, who]) => (
            <div key={role}>
              <span className="rb-sign-line" />
              <strong>{role}</strong>
              <span>{who?.trim() || "\u00a0"}</span>
            </div>
          ))}
        </div>
      </div>
  );
}

/** Top of a printed sheet: project, contract no., what the sheet is, who the bill is between, and the IPC no. and month on the right. */
function DocHead({ bill, kind }: { bill: Draft; kind: ReactNode }) {
  const { project } = useApp();
  const text = (x?: string) => x?.trim() || "—";
  const capacity = project?.capacityMW ? ` (${project.capacityMW.toLocaleString("en-IN")} MW)` : "";
  return (
    <>
    <header className="rb-doc-head">
      <h3>
        {project?.name}
        {capacity}
      </h3>
      <p className="rb-doc-ipcno">IPC: {ipcNoText(bill.ipcNo)}</p>
      {bill.contractNo?.trim() && <p className="rb-doc-contract">Contract No: {bill.contractNo}</p>}
      <p className="rb-doc-kind">
        {kind}
      </p>
    </header>
    <div className="rb-doc-parties">
      <dl>
        <div>
          <dt>Employer</dt>
          <dd>{text(bill.employer)}</dd>
        </div>
        <div>
          <dt>Consultant</dt>
          <dd>{text(bill.consultant)}</dd>
        </div>
        <div>
          <dt>Contractor</dt>
          <dd>
            {text(bill.contractorName)}
          </dd>
        </div>
      </dl>
      <dl className="rb-doc-ipc">
        <div>
          <dt>IPC</dt>
          <dd>{ipcNoText(bill.ipcNo)}</dd>
        </div>
        <div>
          <dt>Month</dt>
          <dd>{text(bill.month)}</dd>
        </div>
      </dl>
    </div>
    </>
  );
}

/** The abstract of cost as a plain, read-only table for printing, laid out like the workbook's BoQ sheet. */
function BoqDoc({ bill, t, docRef }: DocProps) {
  const sections = billSections(bill.items);
  const ends = new Map(sections.some((s) => s.id) ? sections.map((s) => [s.end, s] as const) : []);
  const qty = (v?: number) => (v ? String(round6(v)) : "");
  const sub = (key: string, label: string, a: Amounts) => (
    <tr key={key} className="rb-sub">
      <td colSpan={5} className="rb-boqp-label">
        {label}
      </td>
      <td className="num">{cellMoney(a.boq)}</td>
      <td />
      <td className="num">{cellMoney(a.prev)}</td>
      <td />
      <td className="num">{cellMoney(a.thisBill)}</td>
      <td />
      <td className="num">{cellMoney(a.cum)}</td>
      <td className="num">{progress(a.cum, a.boq)}</td>
      <td />
    </tr>
  );
  const itemRow = (it: BillItem) => {
    if (it.kind === "group")
      return (
        <tr key={it.id} className="rb-boqp-group">
          <td className="rb-ipc-no">{it.code}</td>
          <td colSpan={13}>{it.description}</td>
        </tr>
      );
    const c = calcItem(it);
    return (
      <tr key={it.id}>
        <td className="rb-ipc-no">{it.code}</td>
        <td className="rb-boqp-desc">{it.description}</td>
        <td>{it.unit}</td>
        <td className="num">{qty(it.boqQty)}</td>
        <td className="num">{it.rate ? money(it.rate) : ""}</td>
        <td className="num">{cellMoney(c.boqAmount)}</td>
        <td className="num">{qty(it.prevQty)}</td>
        <td className="num">{cellMoney(c.prevAmount)}</td>
        <td className="num">{qty(it.thisQty)}</td>
        <td className="num">{cellMoney(c.thisAmount)}</td>
        <td className="num">{qty(c.cumQty)}</td>
        <td className="num">{cellMoney(c.cumAmount)}</td>
        <td className="num">{progress(c.cumAmount, c.boqAmount)}</td>
        <td>{it.remarks}</td>
      </tr>
    );
  };
  return (
      <div className="rb-doc rb-doc-boq" ref={docRef}>
        <DocHead bill={bill} kind={<>Abstract of Cost</>} />
        <div className="rb-doc-table">
          <table className="rb-ipc rb-boqp">
            <thead>
              <tr>
                <th rowSpan={2}>Items No.</th>
                <th rowSpan={2}>Item Descriptions</th>
                <th colSpan={4}>As per BoQ</th>
                <th colSpan={2}>Up to Previous Bill</th>
                <th colSpan={2}>This Bill</th>
                <th colSpan={2}>Up to Date</th>
                <th rowSpan={2} className="rb-ipc-vert">
                  <span>Physical Progress</span>
                </th>
                <th rowSpan={2} className="rb-ipc-vert">
                  <span>Remarks</span>
                </th>
              </tr>
              <tr>
                <th>Unit</th>
                <th>Quantity</th>
                <th>Unit Rate (NRs.)</th>
                <th>Amount (NRs.)</th>
                <th>Certified Quantity</th>
                <th>Certified Amount (Rs)</th>
                <th>Certified Quantity</th>
                <th>Certified Amount (Rs)</th>
                <th>Quantity</th>
                <th>Amount (NRs.)</th>
              </tr>
            </thead>
            <tbody>
              {bill.items.map((it, i) => {
                const s = ends.get(i);
                return s ? [itemRow(it), sub(`${it.id}-sub`, `Sub-Total${s.code ? ` ${s.code}` : ""}`, s.amounts)] : itemRow(it);
              })}
              {bill.items.some((it) => it.kind === "item") && sub("total", "Total", t.works)}
            </tbody>
          </table>
        </div>
      </div>
  );
}

/** The measurement sheet as a plain, read-only table (a page of the full PDF). */
function MeasureDoc({ bill }: { bill: Draft }) {
  const ms = bill.measurements ?? [];
  const q = (v?: number) => (v != null ? String(round6(v)) : "");
  const line = (r: MeasureRow, no: string, cls?: string, qty = r.qty) => (
    <tr key={r.id} className={cls}>
      <td className="rb-ipc-no">{no}</td>
      <td className="rb-boqp-desc">{r.description}</td>
      <td>{r.unit}</td>
      <td className="num">{q(r.length)}</td>
      <td className="num">{q(r.breadth)}</td>
      <td className="num">{q(r.height)}</td>
      <td className="num">{q(r.area)}</td>
      <td className="num">{q(qty)}</td>
      <td>{r.remarks}</td>
    </tr>
  );
  return (
    <div className="rb-doc rb-doc-measure">
      <DocHead bill={bill} kind={<>Measurements</>} />
      <div className="rb-doc-table">
        <table className="rb-ipc rb-measp">
          <thead>
            <tr>
              <th>S.N.</th>
              <th>Description</th>
              <th>Unit</th>
              <th>Length</th>
              <th>Breadth</th>
              <th>Height</th>
              <th>Area</th>
              <th>Quantity</th>
              <th>Remarks</th>
            </tr>
          </thead>
          <tbody>
            {ms.map((m, i) => {
              const no = m.no.trim() || String(i + 1);
              if (!m.subs.length) return line(m, no, "rb-sub");
              const total = measureTotal(m);
              return (
                <Fragment key={m.id}>
                  {line({ ...m, length: undefined, breadth: undefined, height: undefined, area: undefined }, no, "rb-sub", total)}
                  {m.subs.map((r, k) => line(r, `${no}.${k + 1}`))}
                  <tr className="rb-sub">
                    <td colSpan={7} className="rb-boqp-label">
                      Total of {no}
                    </td>
                    <td className="num">{q(total)}</td>
                    <td />
                  </tr>
                </Fragment>
              );
            })}
            {!ms.length && (
              <tr>
                <td colSpan={9} className="muted">
                  No measurements in this bill.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The summary (sections, VAT, deductions) as a read-only document (a page of the full PDF). */
function SummaryDoc({ bill, t }: DocProps) {
  return (
    <div className="rb-doc">
      <DocHead bill={bill} kind={<>Summary</>} />
      <div className="rb-doc-table">
        <IpcTable bill={bill} t={t} sections={billSections(bill.items)} />
      </div>
      <p className="rb-words">
        <strong>Net payable this bill in words:</strong> {amountInWords(t.net.thisBill)}
      </p>
    </div>
  );
}

/** An Excel file that has been read but not imported yet, waiting for "Import" in the preview. */
type PendingImport = {
  fileName: string;
  /** The bill as it will be after importing. */
  bill: Draft;
  /** Rows now in the bill that the import replaces (0 for a new IPC). */
  replacing: number;
  /** The file's IPC No., when it differs from the bill it is imported into (which keeps its own). */
  otherIpc?: number;
  apply: () => void;
};

/** What an Excel file holds, shown before it is imported: bill details found, totals, and the abstract of cost. */
function ImportPreview({ pending, onCancel }: { pending: PendingImport; onCancel: () => void }) {
  const { bill, fileName, replacing } = pending;
  const t = calcIpc(bill);
  const items = bill.items.filter((i) => i.kind === "item");
  const headings = bill.items.length - items.length;
  const incomplete = items.filter((i) => !i.boqQty || !i.rate).length;
  const details = (
    [
      ["IPC No.", ipcNoText(bill.ipcNo)],
      ["Bill Date", bill.billDate ? fmtDate(bill.billDate) : ""],
      ["Month", bill.month],
      ["Contractor", bill.contractorName],
      ["Employer", bill.employer],
      ["Consultant", bill.consultant],
      ["Contract No.", bill.contractNo],
    ] as [string, string | undefined][]
  ).filter(([, v]) => v?.trim());
  return (
    <Modal title={`Import preview · ${fileName}`} onClose={onCancel} wide>
      <div className="rb-import">
        <div className="rb-tiles rb-import-tiles">
          <div className="rb-tile">
            <span>Rows found</span>
            <strong>
              {items.length} item{items.length === 1 ? "" : "s"}
              {headings ? `, ${headings} heading${headings === 1 ? "" : "s"}` : ""}
            </strong>
          </div>
          <div className="rb-tile">
            <span>As per BoQ</span>
            <strong>Rs {money(t.works.boq)}</strong>
          </div>
          <div className="rb-tile">
            <span>This bill</span>
            <strong>Rs {money(t.works.thisBill)}</strong>
          </div>
          <div className="rb-tile">
            <span>Up to date</span>
            <strong>Rs {money(t.works.cum)}</strong>
          </div>
        </div>
        {details.length > 0 && (
          <dl className="rb-import-details">
            {details.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {pending.otherIpc !== undefined && (
          <p className="rb-import-note">
            The file is for IPC {ipcNoText(pending.otherIpc)}. Its rows go into this bill, which stays IPC {ipcNoText(bill.ipcNo)}.
          </p>
        )}
        {replacing > 0 && (
          <p className="rb-import-note warn">
            Importing replaces the {replacing} row{replacing === 1 ? "" : "s"} now in this bill. Nothing is saved until you click Save.
          </p>
        )}
        {incomplete > 0 && (
          <p className="rb-import-note">
            {incomplete} item{incomplete === 1 ? " has" : "s have"} no BOQ quantity or rate. You can fill {incomplete === 1 ? "it" : "them"} in after
            importing.
          </p>
        )}
        <div className="rb-import-table">
          {items.length ? <BoqDoc bill={bill} t={t} /> : <Empty>No BOQ rows were found in this file.</Empty>}
        </div>
        <div className="rb-import-actions">
          <button className="btn ghost" onClick={onCancel}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={!bill.items.length}
            onClick={() => {
              pending.apply();
              onCancel();
            }}
          >
            <Upload size={16} /> {replacing ? "Import and replace" : "Import"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** The Complete Certification sheet's data: the IPCs up to this one (oldest first) and one row per item of this IPC. */
type CertData = { bills: Draft[]; rows: CertRow[] };

const CERT_COLS: [keyof CertFigures, string][] = [
  ["claimedQty", "Claimed Quantity"],
  ["certQty", "Certified Quantity"],
  ["claimedAmt", "Claimed Amount"],
  ["certAmt", "Certified Amount"],
  ["uncertQty", "Uncertified Quantity"],
  ["uncertAmt", "Uncertified Amount (NPR)"],
];
const isQtyKey = (k: keyof CertFigures) => k.endsWith("Qty");

/**
 * The Complete Certification table: contract quantity, rate and amount, then for each IPC in `show`
 * an "In IPC-N" and an "Upto IPC-N" block of claimed, certified and uncertified figures.
 * With `editItem`, this IPC's claimed and certified quantities can be typed in (screen only).
 */
function CertTable({
  bill,
  cert,
  show,
  editItem,
  print,
}: {
  bill: Draft;
  cert: CertData;
  /** Indexes (into cert.bills) of the IPCs to show. */
  show: number[];
  editItem?: (id: string, patch: Partial<BillItem>) => void;
  print?: boolean;
}) {
  const { bills, rows } = cert;
  const me = bills.length - 1;
  const sections = billSections(bill.items);
  const withHeadings = sections.some((s) => s.id);
  const starts = new Map<number, number>(); // section end -> its first row
  sections.forEach((s, i) => starts.set(s.end, i ? sections[i - 1]!.end + 1 : 0));
  const q = (v?: number) => (v ? String(round6(v)) : "");
  const fig = (k: keyof CertFigures, v?: number) => (v === undefined ? "" : isQtyKey(k) ? q(v) : cellMoney(v));
  const cols = 3 + 3 + show.length * 12 + 1;

  const totalRow = (key: string, label: string, from: number, to: number) => {
    const tot = certTotals(rows.slice(from, to + 1), bills.length);
    return (
      <tr key={key} className={print ? "rb-sub" : `rb-subtotal ${key === "total" ? "rb-total" : ""}`}>
        {print ? (
          <td colSpan={5} className="rb-boqp-label">
            {label}
          </td>
        ) : (
          <>
            {/* only as wide as the frozen columns, so it never covers the figures when scrolled */}
            <td colSpan={2} className="rb-subtotal-label rb-cert-sticky rb-cert-sublabel">
              {label}
            </td>
            <td colSpan={3} />
          </>
        )}
        <td className="num">{cellMoney(tot.contractAmt)}</td>
        {show.map((i) =>
          (["inIpc", "upto"] as const).map((blk) =>
            CERT_COLS.map(([k]) => (
              <td key={`${i}${blk}${k}`} className="num">
                {isQtyKey(k) ? "" : cellMoney(tot.ipcs[i]![blk][k])}
              </td>
            )),
          ),
        )}
        <td />
      </tr>
    );
  };

  const itemRow = (r: CertRow) => {
    const it = r.item;
    if (it.kind === "group")
      return (
        <tr key={it.id} className={print ? "rb-boqp-group" : "rb-group"}>
          <td className={print ? "rb-ipc-no" : "rb-cert-sticky rb-cert-no"}>{it.code}</td>
          <td className={print ? undefined : "rb-cert-sticky rb-cert-desc"} colSpan={print ? cols - 1 : 1}>
            {it.description}
          </td>
          {!print && <td colSpan={cols - 2} />}
        </tr>
      );
    return (
      <tr key={it.id}>
        <td className={print ? "rb-ipc-no" : "rb-cert-sticky rb-cert-no"}>{it.code}</td>
        <td className={print ? "rb-boqp-desc" : "rb-cert-sticky rb-cert-desc"}>{it.description}</td>
        <td>{it.unit}</td>
        <td className="num">{q(it.boqQty)}</td>
        <td className="num">{it.rate ? money(it.rate) : ""}</td>
        <td className="num">{cellMoney(r.contractAmt)}</td>
        {show.map((i) =>
          (["inIpc", "upto"] as const).map((blk) =>
            CERT_COLS.map(([k, label]) => {
              const v = r.ipcs[i]![blk]?.[k];
              const typed = i === me && blk === "inIpc" && editItem && (k === "claimedQty" || k === "certQty");
              if (typed)
                return (
                  <td key={`${i}${blk}${k}`} className="rb-cert-edit">
                    <NumInput
                      label={`${label}, ${it.code || it.description}`}
                      value={k === "claimedQty" ? it.claimedQty : it.thisQty}
                      placeholder={k === "claimedQty" ? q(it.thisQty) || undefined : undefined}
                      invalid={
                        k === "claimedQty" && typeof it.claimedQty === "number" && it.claimedQty < (it.thisQty ?? 0)
                          ? "Claimed is less than certified"
                          : undefined
                      }
                      onChange={(nv) => editItem(it.id, k === "claimedQty" ? { claimedQty: nv } : { thisQty: nv })}
                    />
                  </td>
                );
              return (
                <td key={`${i}${blk}${k}`} className={`num ${!print && blk === "upto" ? "rb-calc" : ""}`}>
                  {fig(k, v)}
                </td>
              );
            }),
          ),
        )}
        <td>{it.remarks}</td>
      </tr>
    );
  };

  const name = (i: number) => `IPC-${ipcNoText(bills[i]!.ipcNo)}`;
  return (
    <table className={print ? "rb-ipc rb-boqp rb-certp" : "rb-table xl-sheet rb-cert"}>
      <thead>
        <tr>
          <th rowSpan={2} className={print ? undefined : "rb-cert-sticky rb-cert-no"}>
            Item No.
          </th>
          <th rowSpan={2} className={print ? undefined : "rb-cert-sticky rb-cert-desc"}>
            Descriptions
          </th>
          <th rowSpan={2}>Unit</th>
          <th colSpan={3} className="rb-g-boq">
            As per Contract
          </th>
          {show.map((i) => (
            <Fragment key={i}>
              <th colSpan={6} className="rb-g-qty" data-ipc={i}>
                In {name(i)}
              </th>
              <th colSpan={6} className="rb-g-amt">
                Upto {name(i)}
              </th>
            </Fragment>
          ))}
          <th rowSpan={2}>Remarks</th>
        </tr>
        <tr>
          <th className="rb-g-boq">Quantity</th>
          <th className="rb-g-boq">Rate (NRs./unit)</th>
          <th className="rb-g-boq">Amount (NRs.)</th>
          {show.map((i) =>
            (["inIpc", "upto"] as const).map((blk) =>
              CERT_COLS.map(([k, label]) => (
                <th key={`${i}${blk}${k}`} className={blk === "inIpc" ? "rb-g-qty" : "rb-g-amt"}>
                  {label}
                </th>
              )),
            ),
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, idx) => {
          const s = withHeadings ? sections.find((x) => x.end === idx) : undefined;
          return s
            ? [itemRow(r), totalRow(`${r.item.id}-sub`, `Sub-Total${s.code ? ` ${s.code}` : ""}`, starts.get(idx)!, idx)]
            : itemRow(r);
        })}
        {rows.some((r) => r.item.kind === "item") ? (
          totalRow("total", "Total", 0, rows.length - 1)
        ) : (
          <tr>
            <td colSpan={cols} className="muted">
              No items yet. Add them in the BOQ tab.
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

/** The Complete Certification on screen: every IPC up to this one, this IPC's claim typed in. */
function CertView({
  bill,
  name,
  cert,
  editItem,
}: {
  bill: Draft;
  name: string;
  cert: CertData;
  editItem: (id: string, patch: Partial<BillItem>) => void;
}) {
  const docRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  return (
    <section className="card rb-section">
      <div className="rb-section-head rb-doc-bar">
        <div>
          <h2>Complete Certification</h2>
          <p className="muted">
            What the contractor claimed and what was certified, item by item, in each IPC and in total up to it. Type this IPC’s
            Claimed Quantity in the white cells; leave it blank when the whole claim was certified. Certified Quantity is the BOQ’s
            This Bill quantity. Earlier IPCs are edited in their own tabs.
          </p>
        </div>
        <button
          className="btn ghost"
          title="One portrait page per IPC"
          onClick={() => docRef.current && printDoc(docRef.current, `${name} – Complete Certification`)}
        >
          <Printer size={16} /> Print
        </button>
      </div>
      <div className="rb-wrap rb-cert-wrap" ref={wrapRef}>
        <CertTable bill={bill} cert={cert} show={cert.bills.map((_, i) => i)} editItem={editItem} />
      </div>
      <CertScrollBar wrapRef={wrapRef} labels={cert.bills.map((b) => `IPC-${ipcNoText(b.ipcNo)}`)} />
      <div hidden>
        <div className="rb-pdf" ref={docRef}>
          <CertPages bill={bill} cert={cert} />
        </div>
      </div>
    </section>
  );
}

/** Where each IPC's columns start, as a scroll position of the certification table (after the frozen columns). */
function ipcStarts(wrap: HTMLElement) {
  const box = wrap.getBoundingClientRect();
  // The frozen item no. and description columns always end at the same place on screen.
  const desc = wrap.querySelector<HTMLElement>("thead th.rb-cert-desc");
  const frozenRight = desc ? desc.getBoundingClientRect().right : box.left;
  return [...wrap.querySelectorAll<HTMLElement>("thead th[data-ipc]")].map(
    (th) => wrap.scrollLeft + th.getBoundingClientRect().left - frozenRight,
  );
}

/**
 * The bar under the certification table, like the bottom of an Excel window: IPC buttons on the left
 * (jump to that IPC's columns, like sheet tabs) and a half-width scrollbar on the right that moves the whole table.
 */
function CertScrollBar({ wrapRef, labels }: { wrapRef: RefObject<HTMLDivElement | null>; labels: string[] }) {
  const barRef = useRef<HTMLDivElement>(null);
  const [innerWidth, setInnerWidth] = useState(0);
  const [current, setCurrent] = useState(0);

  // The bar's thumb is as big, relative to the bar, as the visible part is relative to the whole table.
  useEffect(() => {
    const wrap = wrapRef.current;
    const bar = barRef.current;
    if (!wrap || !bar) return;
    const measure = () => setInnerWidth(wrap.clientWidth ? (bar.clientWidth * wrap.scrollWidth) / wrap.clientWidth : 0);
    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    ro.observe(bar);
    const table = wrap.querySelector("table");
    if (table) ro.observe(table);
    measure();
    return () => ro.disconnect();
  }, [wrapRef]);

  // Keep the table and the bar in step, whichever one is scrolled.
  useEffect(() => {
    const wrap = wrapRef.current;
    const bar = barRef.current;
    if (!wrap || !bar) return;
    const ratio = (from: HTMLElement) => {
      const max = from.scrollWidth - from.clientWidth;
      return max > 0 ? from.scrollLeft / max : 0;
    };
    // Only move the other one when it is really somewhere else, so the two do not keep nudging each other.
    const follow = (from: HTMLElement, to: HTMLElement) => () => {
      const target = ratio(from) * (to.scrollWidth - to.clientWidth);
      if (Math.abs(to.scrollLeft - target) > 1) to.scrollLeft = target;
    };
    const onWrap = follow(wrap, bar);
    const onBar = follow(bar, wrap);
    const onWrapIpc = () => {
      const starts = ipcStarts(wrap);
      let k = 0;
      starts.forEach((s, i) => {
        if (wrap.scrollLeft >= s - 4) k = i;
      });
      setCurrent(k);
    };
    wrap.addEventListener("scroll", onWrap);
    wrap.addEventListener("scroll", onWrapIpc);
    bar.addEventListener("scroll", onBar);
    return () => {
      wrap.removeEventListener("scroll", onWrap);
      wrap.removeEventListener("scroll", onWrapIpc);
      bar.removeEventListener("scroll", onBar);
    };
  }, [wrapRef]);

  const jump = (i: number) => {
    const wrap = wrapRef.current;
    const start = wrap ? ipcStarts(wrap)[i] : undefined;
    if (wrap && start !== undefined) wrap.scrollLeft = Math.max(start, 0); // straight there, like Excel's sheet tabs
  };

  return (
    <div className="rb-cert-bar">
      <div className="rb-cert-ipcs" role="toolbar" aria-label="Jump to an IPC">
        {labels.map((l, i) => (
          <button key={l + i} className={i === current ? "on" : ""} onClick={() => jump(i)} title={`Show the columns of ${l}`}>
            {l}
          </button>
        ))}
      </div>
      <div className="rb-cert-scroll" ref={barRef} aria-label="Scroll the table sideways">
        <div style={{ width: innerWidth, height: 1 }} />
      </div>
    </div>
  );
}

/** Printed Complete Certification: one portrait page per IPC (its "In" and "Upto" blocks), oldest first. */
function CertPages({ bill, cert }: { bill: Draft; cert: CertData }) {
  return (
    <>
      {cert.bills.map((b, i) => (
        <div className="rb-pdf-page" key={b.id ?? "this"}>
          <div className="rb-doc rb-doc-cert">
            <DocHead
              bill={bill}
              kind={
                <>
                  Complete Certification · In and Upto IPC-{ipcNoText(b.ipcNo)}
                </>
              }
            />
            <div className="rb-doc-table">
              <CertTable bill={bill} cert={cert} show={[i]} print />
            </div>
          </div>
        </div>
      ))}
    </>
  );
}

/**
 * Everything about one IPC for "Export PDF": BOQ, invoice, measurements, summary, complete certification
 * and charts, each on its own page. Rendered hidden; printDoc copies it into the print frame.
 */
function FullDoc({ bill, name, t, cert, docRef }: DocProps & { name: string; cert: CertData }) {
  return (
    <div hidden>
      <div className="rb-pdf" ref={docRef}>
        <div className="rb-pdf-page">
          <BoqDoc bill={bill} t={t} />
        </div>
        <div className="rb-pdf-page">
          <InvoiceDoc bill={bill} t={t} />
        </div>
        <div className="rb-pdf-page">
          <MeasureDoc bill={bill} />
        </div>
        <div className="rb-pdf-page">
          <SummaryDoc bill={bill} t={t} />
        </div>
        <CertPages bill={bill} cert={cert} />
        <div className="rb-pdf-page">
          <div className="rb-doc rb-doc-charts">
            <DocHead bill={bill} kind={<>Charts</>} />
            <BillCharts bill={bill} name={name} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Total quantity of a main measurement point: the sum of its sub points. */
const measureTotal = (m: MeasureMain) => round6(m.subs.reduce((s, r) => s + (r.qty ?? 0), 0));

