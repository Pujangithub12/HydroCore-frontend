// Working out the Construction Activities page, with the formulas of the DSR workbook's Weir / Desander / Gravel Trap
// ("BOQ & Daily Physical Progress Log"), Manpower Deployed and Equipment Deployed tabs.
import { newItemId } from "./billCalc";
import { nextReportNo } from "./inventoryCalc";
import type { DailyHeader, EquipmentSheet, ManpowerLine, ManpowerSheet, WorksItem, WorksSheet } from "./types";
import { addDays, today } from "./utils";

export const SECTIONS = [
  { id: "headworks", label: "Headworks" },
  { id: "penstock", label: "Penstock" },
  { id: "powerhouse", label: "Powerhouse" },
] as const;

export const STRUCTURES = [
  { id: "weir", label: "Weir", prefix: "W" },
  { id: "desander", label: "Desander", prefix: "D" },
  { id: "gravelTrap", label: "Gravel Trap", prefix: "G" },
] as const;

/** The Activity Status list of the workbook's "Dropdown Lists" sheet. */
export const STATUSES = ["Ongoing", "Completed", "On Hold", "Delayed", "Not Started"];

/** The BOQ items a structure's first month starts with (the workbook's descriptions); quantities and rates are yours to fill in. */
export const STARTER_ITEMS: Record<string, { description: string; unit: string }[]> = {
  weir: [
    { description: "River Diversion & Cofferdam Construction", unit: "m³" },
    { description: "Foundation Excavation in Alluvial Soil & Boulders", unit: "m³" },
    { description: "Excavation in Hard Rock (Controlled Blasting)", unit: "m³" },
    { description: "Lean Concrete PCC M15 (1:2:4) Leveling Course", unit: "m³" },
    { description: "Plum Concrete (60% M20 + 40% Boulders) in Weir Body", unit: "m³" },
    { description: "Reinforcement Steel (Fe 500) Supply, Cutting & Fixing", unit: "MT" },
    { description: "Formwork / Shuttering for Weir Crest & Piers", unit: "m²" },
    { description: "RCC M25 Concrete in Weir Apron, Piers & Glacis", unit: "m³" },
    { description: "Boulder Rip-Rap & Gabion Protection Downstream", unit: "m³" },
    { description: "Stoplog Grooves & Embedded Metal Parts Installation", unit: "MT" },
  ],
  desander: [
    { description: "Site Clearing & Approach Cutting for Desander Basin", unit: "m³" },
    { description: "Bulk Excavation in Mixed Soil & Weathered Rock", unit: "m³" },
    { description: "Slope Stabilization & Rock Bolting (25mm dia)", unit: "m" },
    { description: "PCC M15 Blinding Layer under Desander Floor", unit: "m³" },
    { description: "Reinforcement Steel (Fe 500) for Basin Walls & Hoppers", unit: "MT" },
    { description: "Formwork for Desander Hoppers & Dividing Walls", unit: "m²" },
    { description: "RCC M25 Water-Retaining Concrete with Admixture", unit: "m³" },
    { description: "Flushing Conduit & Gate Groove Installation", unit: "Nos." },
  ],
  gravelTrap: [
    { description: "Foundation Excavation for Gravel Trap Structure", unit: "m³" },
    { description: "Dewatering & Sub-base Preparation", unit: "Hrs" },
    { description: "PCC M15 Levelling Course", unit: "m³" },
    { description: "Reinforcement Steel (Fe 500) for Trap Walls & Slab", unit: "MT" },
    { description: "Formwork / Shuttering for Gravel Trap Walls", unit: "m²" },
    { description: "RCC M25 Concrete for Floor Slab & Side Walls", unit: "m³" },
    { description: "Trashrack & Flushing Gate Embedded Frames", unit: "MT" },
  ],
};

/** The trades of the workbook's Manpower Deployed tab. */
export const MANPOWER_CATEGORIES = [
  "Site Engineer",
  "Supervisor / Foreman",
  "Skilled Labor (Mason, Bar Bender, Carpenter)",
  "Unskilled Labor / Helper",
  "Safety Officer / HSE Personnel",
  "Surveyor / QC Technician",
  "Other (Operators / Drivers / Storekeeper)",
];

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const pad2 = (n: number) => String(n).padStart(2, "0");

export const thisMonth = () => today().slice(0, 7);
/** "2026-12" -> "2027-01" */
export function addMonth(month: string, n = 1) {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return thisMonth();
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${pad2((t % 12) + 1)}`;
}
export const daysInMonth = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return y && m ? new Date(y, m, 0).getDate() : 31;
};
export const fmtMonth = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return y && m ? new Date(y, m - 1, 1).toLocaleDateString("en-GB", { month: "short", year: "numeric" }) : month;
};

/** The quantity done this month: the sum of the day columns. */
export const monthQty = (it: WorksItem) => round6(Object.values(it.days ?? {}).reduce((s, v) => s + (Number(v) || 0), 0));
/** Contract amount = quantity × rate. */
export const amountOf = (it: WorksItem) => (it.qty != null && it.rate != null ? round6(it.qty * it.rate) : 0);

/** The quantity of every item done in the months before `month`, by item id. */
export function prevMonthsQty(sheets: WorksSheet[], month: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of sheets) {
    if (s.month >= month) continue;
    for (const it of s.items) out.set(it.id, round6((out.get(it.id) ?? 0) + monthQty(it)));
  }
  return out;
}

export interface ItemCalc {
  amount: number;
  month: number;
  prev: number;
  cum: number;
  balance: number;
  /** Share of the structure's contract value. */
  weight: number;
  /** Cumulative ÷ BOQ quantity, at most 1. */
  progress: number;
  /** weight × progress */
  weighted: number;
}

/** Every column the workbook works out, for each item, and the structure's totals. */
export function calcWorks(sheet: WorksSheet, prev: Map<string, number>) {
  const total = sheet.items.reduce((s, it) => s + amountOf(it), 0);
  const rows: ItemCalc[] = sheet.items.map((it) => {
    const amount = amountOf(it);
    const month = monthQty(it);
    const p = prev.get(it.id) ?? 0;
    const cum = round6(p + month);
    const progress = it.qty && it.qty > 0 ? Math.min(1, cum / it.qty) : 0;
    const weight = total > 0 ? amount / total : 0;
    return { amount, month, prev: p, cum, balance: it.qty != null ? Math.max(0, round6(it.qty - cum)) : 0, weight, progress, weighted: weight * progress };
  });
  const dayTotals = Array.from({ length: 31 }, (_, d) => round6(sheet.items.reduce((s, it) => s + (Number(it.days?.[d + 1]) || 0), 0)));
  const named = sheet.items.filter((it) => it.description.trim());
  const progressed = rows.filter((_, i) => (sheet.items[i]!.qty ?? 0) > 0);
  return {
    rows,
    total,
    dayTotals,
    /** The structure's physical progress: the sum of the weighted progress. */
    physical: rows.reduce((s, r) => s + r.weighted, 0),
    /** The average progress of the items that have a quantity. */
    avgProgress: progressed.length ? progressed.reduce((s, r) => s + r.progress, 0) / progressed.length : 0,
    completed: named.filter((it) => it.status === "Completed").length,
    items: named.length,
  };
}

/** The next month's sheet: the same items (same ids), empty day columns. */
export function nextWorksFrom(prev: WorksSheet | undefined, projectId: string, section: string, structure: string): WorksSheet {
  const base = { id: "", createdAt: "", updatedAt: "", projectId, section, structure };
  if (!prev) {
    const prefix = STRUCTURES.find((s) => s.id === structure)?.prefix ?? "I";
    return {
      ...base,
      month: thisMonth(),
      items: (STARTER_ITEMS[structure] ?? []).map((it, i) => ({ id: newItemId(), itemNo: `${prefix}-${pad2(i + 1)}`, ...it, days: {}, status: "Not Started" })),
    };
  }
  return {
    ...base,
    month: addMonth(prev.month),
    contractorId: prev.contractorId,
    contractorName: prev.contractorName,
    preparedBy: prev.preparedBy,
    checkedBy: prev.checkedBy,
    client: prev.client,
    items: prev.items.map((it) => ({ ...it, days: {} })),
  };
}

/** Total man-hours today = persons × shift hours. */
export const manHrsOf = (l: ManpowerLine) => (l.persons != null && l.shiftHrs != null ? round6(l.persons * l.shiftHrs) : 0);
export const categoryKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

type Daily<L> = { date: string; createdAt: string; lines: L[] };

/**
 * Previous and up-to-date cumulative hours of every line of every daily sheet, by line id: the previous figure is
 * the one typed in, or else the same row's (same trade / machine) up-to-date figure on the sheet of the day before.
 */
function runningCum<L extends { id: string; prevCumHrs?: number }>(sheets: Daily<L>[], keyOf: (l: L) => string, todayOf: (l: L) => number) {
  const out = new Map<string, { prev: number; upto: number }>();
  const sorted = [...sheets].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  let running = new Map<string, number>();
  for (const s of sorted) {
    const next = new Map(running);
    for (const l of s.lines) {
      const k = keyOf(l);
      const prev = l.prevCumHrs ?? running.get(k) ?? 0;
      const upto = round6(prev + todayOf(l));
      out.set(l.id, { prev, upto });
      if (k) next.set(k, upto);
    }
    running = next;
  }
  return out;
}

/** Cumulative man-hours: Prev. Cum. Man-Hrs and Up-to-Date Cum. Man-Hrs of every trade. */
export const manpowerCum = (sheets: ManpowerSheet[]) => runningCum(sheets, (l) => categoryKey(l.category), manHrsOf);

/** The header of the next day's sheet: the date after, the next report no., the rest as before. */
const nextDailyHeader = (prev: DailyHeader) => ({
  date: addDays(prev.date, 1) || today(),
  reportNo: nextReportNo(prev.reportNo),
  location: prev.location,
  contractorId: prev.contractorId,
  contractorName: prev.contractorName,
  shift: prev.shift,
  preparedBy: prev.preparedBy,
  checkedBy: prev.checkedBy,
  client: prev.client,
});

/** The next day's manpower sheet: the same trades, persons and shift hours, to change as needed. */
export function nextManpowerFrom(prev: ManpowerSheet | undefined, projectId: string, section: string): ManpowerSheet {
  const base = { id: "", createdAt: "", updatedAt: "", projectId, section };
  if (!prev) return { ...base, date: today(), lines: MANPOWER_CATEGORIES.map((category) => ({ id: newItemId(), category })) };
  return {
    ...base,
    ...nextDailyHeader(prev),
    lines: prev.lines.map((l) => ({ id: newItemId(), category: l.category, persons: l.persons, shiftHrs: l.shiftHrs, keyPersonnel: l.keyPersonnel })),
  };
}

/* ---- Equipment Deployed: the workbook's "Plant, Machinery & Equipment Utilization Log" ---- */

/** The Equipment Condition list of the workbook's "Dropdown Lists" sheet. */
export const CONDITIONS = ["Working", "Idle", "Breakdown", "Under Maintenance"];

/** The plant a first equipment sheet starts with (as in the workbook); you can change or delete them. */
export const STARTER_EQUIPMENT = [
  "Excavator (20T / 22T Hydraulic)",
  "Concrete Mixer / Batching Plant",
  "Dump Truck / Tipper (10-Wheeler)",
  "Drill Machine / Jackhammer + Compressor",
  "Generator / Dewatering Pump (15 HP)",
  "Other (Concrete Vibrator / Bar Cutter)",
];

/** Utilization = working ÷ (working + idle); null until there are hours. */
export const utilizationOf = (working = 0, idle = 0) => (working + idle > 0 ? working / (working + idle) : null);

/** Cumulative working hours: Prev. Cum. Working Hrs and Up-to-Date Cum. Hrs of every machine. */
export const equipmentCum = (sheets: EquipmentSheet[]) => runningCum(sheets, (l) => categoryKey(l.equipment), (l) => l.workingHrs ?? 0);

/** The next day's equipment sheet: the same machines and quantities; the hours and condition are filled in afresh. */
export function nextEquipmentFrom(prev: EquipmentSheet | undefined, projectId: string, section: string): EquipmentSheet {
  const base = { id: "", createdAt: "", updatedAt: "", projectId, section };
  if (!prev) return { ...base, date: today(), lines: STARTER_EQUIPMENT.map((equipment) => ({ id: newItemId(), equipment })) };
  return { ...base, ...nextDailyHeader(prev), lines: prev.lines.map((l) => ({ id: newItemId(), equipment: l.equipment, qty: l.qty, condition: l.condition })) };
}
