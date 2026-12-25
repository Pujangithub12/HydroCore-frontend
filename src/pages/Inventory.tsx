import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Boxes, Plus, Printer, Trash2, X } from "lucide-react";
import HelpButton, { InventoryHelp } from "../components/ConstructionHelp";
import "../runningBill.css";
import "../inventory.css";
import { useApp } from "../context";
import { useCollection } from "../useCollection";
import type { InventoryLine, InventorySheet } from "../types";
import { newItemId } from "../billCalc";
import { STARTER_MATERIALS, UNITS, closingOf, materialKey, monthlyCum, nextSheetFrom } from "../inventoryCalc";
import MaterialPicker, { type MaterialOption } from "../components/MaterialPicker";
import { askConfirm, confirmDelete } from "../confirm";
import { printDoc } from "../print";
import { fmtDate } from "../utils";
import { gridKeys } from "../sheetGrid";
import Num from "../components/NumCell";
import SheetFilterBar, { DailyPeriodSummary } from "../components/SheetFilterBar";
import { NO_FILTER, focusRow, inPeriodOf, isRanged, matchesWords, periodSums, type DailyPeriod, type SheetFilter } from "../sheetFilter";
import { Empty, NeedProject } from "../components/ui";

/** Tab id of a sheet not saved yet. */
const NEW = "__new";

const fmtNum = (n: number | null | undefined) => (n == null ? "" : n.toLocaleString("en-IN", { maximumFractionDigits: 3 }));
const sheetLabel = (s: InventorySheet) => fmtDate(s.date);
const byDate = (a: InventorySheet, b: InventorySheet) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt);

/**
 * The Inventory page, and the Material Inventory tab of each area of the Construction Activities page.
 * With a section, only that area's sheets are shown and new ones are saved to it; on its own, the sheets with no area.
 */
export default function InventoryPage(props: {
  /** headworks | penstock | powerhouse (Construction Activities page). */
  section?: string;
  /** Work location a first sheet starts with, e.g. "Headworks — Central Store". */
  where?: string;
  /** The page around it, so switching its tabs also asks before unsaved changes are lost. */
  dirtyRef?: { current: boolean };
}) {
  const ownDirtyRef = useRef(false);
  return <InventorySheets {...props} dirtyRef={props.dirtyRef ?? ownDirtyRef} />;
}

function InventorySheets({ section, where, dirtyRef }: { section?: string; where?: string; dirtyRef: { current: boolean } }) {
  const { project } = useApp();
  const filter = project ? { projectId: project.id } : null;
  const all = useCollection("inventory", filter);
  const sheets = { ...all, rows: all.rows.filter((s) => (s.section ?? "") === (section ?? "")) };
  const materials = useCollection("materials", filter);
  /** The open tab: a sheet id, or NEW. Empty = the latest sheet. */
  const [active, setActive] = useState("");
  const [newDraft, setNewDraft] = useState<InventorySheet | null>(null);
  // kept here, so the period and the search stay as they are when another day is opened
  const [find, setFind] = useState<SheetFilter>(NO_FILTER);
  const inPeriod = inPeriodOf(find);

  if (!project) return <NeedProject />;

  // The project's material list, then names already used on its sheets, then the usual ones.
  const options = new Map<string, MaterialOption>();
  const offer = (o: MaterialOption) => {
    const k = materialKey(o.name);
    if (!k) return;
    const had = options.get(k);
    if (!had) options.set(k, { ...o, name: o.name.trim() });
    else if (!had.unit && o.unit) had.unit = o.unit;
  };
  const usedOnSheets = new Set(all.rows.flatMap((s) => s.lines.map((l) => materialKey(l.material))));
  materials.rows.forEach((m) => offer({ name: m.name, unit: m.unit, removable: !usedOnSheets.has(materialKey(m.name)) }));
  [...all.rows].sort(byDate).reverse().forEach((s) => s.lines.forEach((l) => offer({ name: l.material, unit: l.unit })));
  STARTER_MATERIALS.forEach((m) => offer({ name: m.material, unit: m.unit }));
  const createMaterial = async (name: string, unit?: string): Promise<MaterialOption> => {
    const m = await materials.create({ projectId: project.id, name, unit });
    return { name: m.name, unit: m.unit };
  };
  /** A material created before its unit was chosen takes the first unit you give it. */
  const unitForMaterial = (name: string, unit?: string) => {
    const m = materials.rows.find((x) => materialKey(x.name) === materialKey(name));
    if (m && unit && !m.unit) void materials.update(m.id, { unit });
  };
  const removeMaterial = (name: string) => {
    const k = materialKey(name);
    materials.rows.filter((m) => materialKey(m.name) === k).forEach((m) => void materials.remove(m.id));
  };

  const tabs = [...sheets.rows].sort(byDate);
  const latest = tabs[tabs.length - 1];
  const current =
    active === NEW && newDraft ? NEW : sheets.rows.some((s) => s.id === active) ? active : (latest?.id ?? (newDraft ? NEW : ""));
  const open = current === NEW ? newDraft : (tabs.find((s) => s.id === current) ?? null);

  const leave = async () => {
    if (!dirtyRef.current) return true;
    const ok = await askConfirm({
      title: "Leave without saving?",
      message: "You have unsaved changes on this inventory sheet. They will be lost.",
      confirmLabel: "Leave without saving",
      cancelLabel: "Keep editing",
      danger: true,
    });
    if (ok) dirtyRef.current = false;
    return ok;
  };
  const goTo = async (tab: string) => {
    if (tab === current || !(await leave())) return;
    if (current === NEW) setNewDraft(null);
    setActive(tab);
  };
  const addNew = async () => {
    if (!(await leave())) return;
    const next = nextSheetFrom(latest, project.id);
    setNewDraft({ ...next, section, location: next.location ?? where });
    setActive(NEW);
  };
  const discardNew = async () => {
    if (current === NEW && !(await leave())) return;
    setNewDraft(null);
    if (active === NEW) setActive("");
  };

  return (
    <>
      <div className="rb-sheets">
        <div className="rb-sheet-list" role="tablist" aria-label="Inventory sheets">
          {tabs.filter((s) => inPeriod(s.date) || s.id === current).map((s) => (
            <button
              key={s.id}
              role="tab"
              aria-selected={current === s.id}
              className={`rb-sheet ${current === s.id ? "on" : ""}`}
              onClick={() => void goTo(s.id)}
              title={`${sheetLabel(s)}${s.reportNo ? ` · ${s.reportNo}` : ""}`}
            >
              {sheetLabel(s)}
            </button>
          ))}
          {newDraft && (
            <span className={`rb-sheet rb-sheet-new ${current === NEW ? "on" : ""}`}>
              <button role="tab" aria-selected={current === NEW} onClick={() => void goTo(NEW)}>
                {sheetLabel(newDraft)} <em>not saved</em>
              </button>
              <button className="rb-sheet-x" aria-label="Discard the new sheet" title="Discard the new sheet" onClick={() => void discardNew()}>
                <X size={13} />
              </button>
            </span>
          )}
          <button className="rb-sheet-add" aria-label="Add the next day" title="Add the next day (today's closing balance becomes its opening stock)" onClick={() => void addNew()}>
            <Plus size={17} />
          </button>
        </div>
      </div>
      {sheets.error && <p className="form-error">{sheets.error}</p>}
      {open ? (
        <SheetEditor
          key={open.id || NEW}
          initial={open}
          others={sheets.rows.filter((s) => s.id !== open.id)}
          materials={[...options.values()]}
          onCreateMaterial={createMaterial}
          onRemoveMaterial={removeMaterial}
          onMaterialUnit={unitForMaterial}
          dirtyRef={dirtyRef}
          embedded={!!section}
          period={{ filter: find, setFilter: setFind, days: tabs.filter((s) => inPeriod(s.date)), all: tabs.length, openDay: (id) => void goTo(id) }}
          onSave={async (d) => {
            const { id, createdAt, updatedAt, ...data } = d;
            void createdAt;
            void updatedAt;
            const saved = id ? await sheets.update(id, data) : await sheets.create(data);
            if (!id) {
              dirtyRef.current = false;
              setNewDraft(null);
              setActive(saved.id);
            }
            return saved;
          }}
          onDelete={
            open.id
              ? async () => {
                  await sheets.remove(open.id);
                  dirtyRef.current = false;
                  setActive("");
                }
              : undefined
          }
        />
      ) : sheets.loading ? (
        <p className="muted">Loading inventory…</p>
      ) : (
        <Empty
          action={
            <button className="btn primary" onClick={() => void addNew()}>
              + New inventory sheet
            </button>
          }
        >
          No inventory sheets yet. Start one for today: it begins with the usual materials (cement, rebar, sand, aggregate, diesel,
          admixture), which you can change.
        </Empty>
      )}
    </>
  );
}

function SheetEditor({
  initial,
  others,
  materials,
  onCreateMaterial,
  onRemoveMaterial,
  onMaterialUnit,
  dirtyRef,
  embedded,
  period,
  onSave,
  onDelete,
}: {
  initial: InventorySheet;
  /** The project's other sheets, for the monthly cumulative used. */
  others: InventorySheet[];
  /** Every material that can be picked. */
  materials: MaterialOption[];
  /** Adds a material to the project's list. */
  onCreateMaterial: (name: string, unit?: string) => Promise<MaterialOption>;
  onRemoveMaterial: (name: string) => void;
  onMaterialUnit: (name: string, unit?: string) => void;
  dirtyRef: { current: boolean };
  /** Shown as a tab of the Construction Activities page: no page title (the tab says it). */
  embedded?: boolean;
  /** The date filter and the search, kept by the tabs. */
  period: DailyPeriod;
  onSave: (d: InventorySheet) => Promise<InventorySheet>;
  onDelete?: () => Promise<void>;
}) {
  const { project } = useApp();
  const [sheet, setSheet] = useState(initial);
  const [dirty, setDirty] = useState(!initial.id);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const docRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableSectionElement>(null);
  /** The row just added: its material list opens by itself. */
  const [justAdded, setJustAdded] = useState("");

  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty, dirtyRef]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  /** Monthly cumulative used worked out from this sheet and the earlier sheets of the month. */
  const cum = useMemo(() => monthlyCum([...others, { ...sheet, createdAt: sheet.createdAt || "\uffff" }]), [others, sheet]);
  const prev = useMemo(() => [...others].filter((s) => s.date < sheet.date).sort(byDate).pop(), [others, sheet.date]);

  const edit = (patch: Partial<InventorySheet>) => {
    setSheet((s) => ({ ...s, ...patch }));
    setDirty(true);
    setNote("");
  };
  const editLine = (id: string, patch: Partial<InventoryLine>) =>
    edit({ lines: sheet.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) });
  const addLine = () => {
    const id = newItemId();
    edit({ lines: [...sheet.lines, { id, material: "" }] });
    setJustAdded(id);
    // the new blank row would be hidden by a search
    if (filter.q) setFilter({ ...filter, q: "" });
  };

  // the date filter: what came in and went out of each material over the days of the period; the search: only the materials with every word typed
  const wrapRef = useRef<HTMLDivElement>(null);
  const { filter, setFilter } = period;
  const ranged = isRanged(filter);
  const inPeriod = useMemo(
    () => periodSums([...others, sheet], filter, (l: InventoryLine) => materialKey(l.material), (l) => [l.receivedToday ?? 0, l.usedAtSite ?? 0]),
    [others, sheet, filter],
  );
  const visible = sheet.lines.map((l, i) => ({ l, i })).filter(({ l }) => matchesWords(l.material, filter.q));
  const cols = 9 + (ranged ? 2 : 0);
  const removeLine = (id: string) => edit({ lines: sheet.lines.filter((l) => l.id !== id) });

  /** Opening stock of every material from the previous day's closing balance. */
  const openingFromPrev = () => {
    if (!prev) return;
    const closing = new Map(prev.lines.map((l) => [l.material.trim().toLowerCase(), closingOf(l)]));
    edit({
      lines: sheet.lines.map((l) => {
        const c = closing.get(l.material.trim().toLowerCase());
        return c == null ? l : { ...l, openingStock: c };
      }),
    });
    setNote(`Opening stock taken from the closing balance of ${fmtDate(prev.date)}.`);
  };

  const save = async () => {
    setError("");
    if (!sheet.date) return setError("Enter the date of this sheet");
    if (others.some((s) => s.date === sheet.date)) return setError(`There is already an inventory sheet for ${fmtDate(sheet.date)}`);
    const blank = sheet.lines.findIndex((l) => !l.material.trim() && (l.openingStock ?? l.receivedToday ?? l.usedAtSite) != null);
    if (blank >= 0) return setError(`Row ${blank + 1} has figures but no material description`);
    setSaving(true);
    try {
      const saved = await onSave({ ...sheet, lines: sheet.lines.filter((l) => l.material.trim() || l.unit) });
      setSheet(saved);
      setDirty(false);
      setNote("Saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const docTitle = `Material Inventory – ${fmtDate(sheet.date)}${project ? ` – ${project.name}` : ""}`;

  return (
    <>
      <div className={`page-header ${embedded ? "hw-head" : ""}`}>
        <div>
          {!embedded && <h1>Material Inventory</h1>}
          <p className="muted">{dirty ? note || "Unsaved changes" : note || "All changes saved"}</p>
        </div>
        <div className="page-actions">
          <label className="inv-date-pick">
            Date
            <input type="date" value={sheet.date} onChange={(e) => edit({ date: e.target.value })} />
          </label>
          <button className="btn ghost" onClick={() => docRef.current && printDoc(docRef.current, docTitle)}>
            <Printer size={16} /> Print
          </button>
          <HelpButton title="How the Material Inventory tab works">
            <InventoryHelp where={sheet.location} embedded={embedded} />
          </HelpButton>
          <button className="btn primary" onClick={save} disabled={saving || !dirty}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
      {error && <p className="form-error">{error}</p>}

      <div className="rb-sections">
        <section className="card rb-section">
          <div className="rb-section-head">
            <span className="rb-step">1</span>
            <div>
              <h2>Materials inventory, daily consumption &amp; stock control</h2>
              <p className="muted">
                Fill in the white cells. Closing Balance = Opening Stock + Received Today − Used at Site. Monthly Cum. Used adds up the month’s sheets unless you type a figure.
              </p>
            </div>
            {prev && (
              <button className="btn ghost rb-head-btn" onClick={openingFromPrev} title={`Copy the closing balances of ${fmtDate(prev.date)}`}>
                Opening from {fmtDate(prev.date)}
              </button>
            )}
          </div>
          <SheetFilterBar
            filter={filter}
            setFilter={setFilter}
            items={sheet.lines.map((l) => ({ id: l.id, text: l.material, unit: l.unit }))}
            onPick={(id) => focusRow(wrapRef.current, id)}
            found={visible.length}
            what="material"
            noun={["material", "materials"]}
            summary={<DailyPeriodSummary period={period} date={sheet.date} />}
          />
          <div className="rb-wrap" ref={wrapRef}>
            <table className="rb-table xl-sheet inv-table">
              <thead>
                <tr>
                  <th className="rb-act-h">S.N.</th>
                  <th className="inv-date">Date</th>
                  <th className="inv-material">Material Description</th>
                  <th>Unit</th>
                  <th>Opening Stock</th>
                  <th>Received Today</th>
                  <th>Used at Site</th>
                  <th>Closing Balance</th>
                  <th>Monthly Cum. Used</th>
                  {ranged && (
                    <>
                      <th className="hw-period-h" title="Received on the days between the From and To dates">
                        Received in Period
                      </th>
                      <th className="hw-period-h" title="Used at site on the days between the From and To dates">
                        Used in Period
                      </th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody ref={tableRef} onKeyDown={gridKeys}>
                {visible.map(({ l, i }) => {
                  const used = (l.usedAtSite ?? 0) > (l.openingStock ?? 0) + (l.receivedToday ?? 0);
                  return (
                    <tr key={l.id} data-row={l.id}>
                      <td className="rb-actions">
                        <span className="rb-rownum">{i + 1}</span>
                        <button className="icon-btn" aria-label="Delete row" title="Delete row" onClick={() => removeLine(l.id)}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                      <td className="rb-calc inv-date" title="The date of this daily entry: change it with Date at the top">
                        {fmtDate(sheet.date)}
                      </td>
                      <td className="inv-material" data-col={1}>
                        <MaterialPicker
                          value={l.material}
                          options={materials}
                          taken={new Set(sheet.lines.filter((x) => x.id !== l.id).map((x) => materialKey(x.material)))}
                          autoOpen={l.id === justAdded}
                          onPick={(m) => editLine(l.id, { material: m.name, unit: m.unit ?? l.unit })}
                          onCreate={(name) => onCreateMaterial(name, l.unit)}
                          onRemove={onRemoveMaterial}
                        />
                      </td>
                      <td data-col={2}>
                        <select className="rb-in inv-unit" aria-label="Unit"
                          value={l.unit ?? ""}
                          onChange={(e) => {
                            editLine(l.id, { unit: e.target.value || undefined });
                            onMaterialUnit(l.material, e.target.value || undefined);
                          }}>
                          <option value="" />
                          {l.unit && !UNITS.includes(l.unit) && <option>{l.unit}</option>}
                          {UNITS.map((u) => (
                            <option key={u}>{u}</option>
                          ))}
                        </select>
                      </td>
                      <td data-col={3}>
                        <Num label="Opening stock" value={l.openingStock} onChange={(v) => editLine(l.id, { openingStock: v })} />
                      </td>
                      <td data-col={4}>
                        <Num label="Received today" value={l.receivedToday} onChange={(v) => editLine(l.id, { receivedToday: v })} />
                      </td>
                      <td data-col={5}>
                        <Num
                          label="Used at site"
                          value={l.usedAtSite}
                          invalid={used ? "More is used than there was in stock" : undefined}
                          onChange={(v) => editLine(l.id, { usedAtSite: v })}
                        />
                      </td>
                      <td className="num rb-calc" title="Opening + Received − Used">
                        {fmtNum(closingOf(l))}
                      </td>
                      <td data-col={6}>
                        <Num
                          label="Monthly cumulative used"
                          value={l.monthlyCumUsed}
                          placeholder={cum.get(l.id) ? fmtNum(cum.get(l.id)) : ""}
                          title="Blank: the month's earlier sheets plus today's use. Type a figure to set it yourself."
                          onChange={(v) => editLine(l.id, { monthlyCumUsed: v })}
                        />
                      </td>
                      {ranged && (
                        <>
                          <td className="num rb-calc hw-period">{fmtNum(inPeriod.get(materialKey(l.material))?.[0] || null)}</td>
                          <td className="num rb-calc hw-period">{fmtNum(inPeriod.get(materialKey(l.material))?.[1] || null)}</td>
                        </>
                      )}
                    </tr>
                  );
                })}
                {!sheet.lines.length && (
                  <tr>
                    <td colSpan={cols}>
                      <Empty>No materials yet. Click “Add material”.</Empty>
                    </td>
                  </tr>
                )}
                {sheet.lines.length > 0 && !visible.length && (
                  <tr>
                    <td colSpan={cols}>
                      <Empty>No material matches “{filter.q.trim()}”.</Empty>
                    </td>
                  </tr>
                )}
                <tr className="rb-add">
                  <td colSpan={cols}>
                    <button className="btn small primary" onClick={addLine}>
                      <Plus size={14} /> Add material
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {onDelete && !embedded && (
          <div className="rb-danger rb-danger-end">
            <button
              className="btn danger-ghost"
              onClick={async () => {
                if (await confirmDelete(`the inventory sheet of ${fmtDate(sheet.date)}`)) await onDelete();
              }}
            >
              Delete this sheet
            </button>
          </div>
        )}
      </div>

      <div hidden>
        <InventoryDoc sheet={sheet} cum={cum} docRef={docRef} />
      </div>
    </>
  );
}

/** The sheet as a plain A4 page for printing, laid out like the workbook's Material Inventory tab. */
function InventoryDoc({ sheet, cum, docRef }: { sheet: InventorySheet; cum: Map<string, number>; docRef: RefObject<HTMLDivElement | null> }) {
  const { project } = useApp();
  const text = (x?: string) => x?.trim() || "—";
  const capacity = project?.capacityMW ? ` (${project.capacityMW.toLocaleString("en-IN")} MW)` : "";
  const lines = sheet.lines.filter((l) => l.material.trim());
  return (
    <div className="rb-doc inv-doc" ref={docRef}>
      <header className="rb-doc-head">
        <h3>
          Daily Site Record — {project?.name}
          {capacity}
        </h3>
        <p className="rb-doc-kind">
          <Boxes size={13} aria-hidden /> Materials Inventory, Daily Consumption &amp; Stock Control
        </p>
      </header>
      <div className="rb-doc-parties">
        <dl>
          <div>
            <dt>Work Location / Component</dt>
            <dd>{text(sheet.location)}</dd>
          </div>
          <div>
            <dt>Contractor / Sub-contractor</dt>
            <dd>{text(sheet.contractorName)}</dd>
          </div>
          <div>
            <dt>Prepared By</dt>
            <dd>{text(sheet.preparedBy)}</dd>
          </div>
          <div>
            <dt>Checked By</dt>
            <dd>{text(sheet.checkedBy)}</dd>
          </div>
          <div>
            <dt>Client / Consultant</dt>
            <dd>{text(sheet.client)}</dd>
          </div>
        </dl>
        <dl className="rb-doc-ipc">
          <div>
            <dt>Date</dt>
            <dd>{fmtDate(sheet.date)}</dd>
          </div>
          <div>
            <dt>Report No.</dt>
            <dd>{text(sheet.reportNo)}</dd>
          </div>
          <div>
            <dt>Shift</dt>
            <dd>{text(sheet.shift)}</dd>
          </div>
          <div>
            <dt>Weather</dt>
            <dd>{text(sheet.weather)}</dd>
          </div>
        </dl>
      </div>
      <div className="rb-doc-table">
        <table className="rb-ipc inv-print">
          <thead>
            <tr>
              <th>S.N.</th>
              <th>Date</th>
              <th>Material Description</th>
              <th>Unit</th>
              <th>Opening Stock</th>
              <th>Received Today</th>
              <th>Used at Site</th>
              <th>Closing Balance</th>
              <th>Monthly Cum. Used</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              return (
                <tr key={l.id}>
                  <td className="inv-c">{i + 1}</td>
                  <td className="inv-c">{fmtDate(sheet.date)}</td>
                  <td>{l.material}</td>
                  <td className="inv-c">{l.unit}</td>
                  <td className="num">{fmtNum(l.openingStock)}</td>
                  <td className="num">{fmtNum(l.receivedToday)}</td>
                  <td className="num">{fmtNum(l.usedAtSite)}</td>
                  <td className="num">{fmtNum(closingOf(l))}</td>
                  <td className="num">{cum.get(l.id) ? fmtNum(cum.get(l.id)) : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="rb-signs inv-signs">
        <div>
          <span className="rb-sign-line" />
          <span>Prepared By</span>
          <span>{sheet.preparedBy}</span>
        </div>
        <div>
          <span className="rb-sign-line" />
          <span>Checked By</span>
          <span>{sheet.checkedBy}</span>
        </div>
        <div>
          <span className="rb-sign-line" />
          <span>Client / Consultant</span>
          <span>{sheet.client}</span>
        </div>
      </div>
    </div>
  );
}
