// Working out the Material Inventory sheet, with the formulas of the DSR workbook's "Material Inventory" tab.
import { newItemId } from "./billCalc";
import type { InventoryLine, InventorySheet } from "./types";
import { addDays, today } from "./utils";

/** The Units list of the workbook's "Dropdown Lists" sheet. */
export const UNITS = ["m³", "m²", "m", "MT", "kg", "Bags", "Nos.", "LS", "Hrs", "Ltr"];
export const SHIFTS = ["Day Shift", "Night Shift", "Double Shift"];
export const WEATHER = ["Clear / Sunny", "Partly Cloudy", "Overcast", "Light Rain", "Heavy Rain", "Foggy / Mist", "Windy"];
export const COMPONENTS = [
  "Headworks / Intake",
  "Weir",
  "Desander",
  "Gravel Trap",
  "Headrace Tunnel",
  "Surge Shaft",
  "Penstock Alignment",
  "Powerhouse",
  "Tailrace",
  "Access Road",
  "Camp / Batching Plant",
];

/** The materials a new inventory starts with (as in the workbook); you can change or delete them. */
export const STARTER_MATERIALS: { material: string; unit: string }[] = [
  { material: "Cement (OPC / PPC)", unit: "Bags" },
  { material: "Reinforcement Steel (Rebar Fe 500)", unit: "MT" },
  { material: "Sand (Fine Aggregate)", unit: "m³" },
  { material: "Crushed Aggregate (Coarse 20mm/40mm)", unit: "m³" },
  { material: "Diesel / Fuel", unit: "Ltr" },
  { material: "Concrete Admixture / Plasticizer", unit: "Ltr" },
];

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Closing balance = opening + received − used; null until one of the three is filled in. */
export function closingOf(l: InventoryLine): number | null {
  if (l.openingStock == null && l.receivedToday == null && l.usedAtSite == null) return null;
  return round6((l.openingStock ?? 0) + (l.receivedToday ?? 0) - (l.usedAtSite ?? 0));
}

export type StockStatus = "OK" | "LOW STOCK" | "OUT OF STOCK";

/** OUT OF STOCK at or below 0, LOW STOCK at or below the reorder level, else OK. */
export function statusOf(l: InventoryLine): StockStatus | null {
  const c = closingOf(l);
  if (c == null) return null;
  if (c <= 0) return "OUT OF STOCK";
  if (c <= (l.reorderLevel ?? 0)) return "LOW STOCK";
  return "OK";
}

/** Lower case, single spaces: how two material names are compared. */
export const materialKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");
const key = materialKey;
const monthOf = (date: string) => date.slice(0, 7);

/**
 * Monthly cumulative used of every line of every sheet, by line id: the figure typed in, or else
 * the same material's figure on the previous sheet of the same month plus what was used today.
 */
export function monthlyCum(sheets: InventorySheet[]): Map<string, number> {
  const out = new Map<string, number>();
  const sorted = [...sheets].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  let month = "";
  let running = new Map<string, number>();
  for (const s of sorted) {
    if (monthOf(s.date) !== month) {
      month = monthOf(s.date);
      running = new Map();
    }
    const next = new Map(running);
    for (const l of s.lines) {
      const k = key(l.material);
      const cum = l.monthlyCumUsed ?? round6((running.get(k) ?? 0) + (l.usedAtSite ?? 0));
      out.set(l.id, cum);
      if (k) next.set(k, cum);
    }
    running = next;
  }
  return out;
}

/** "DSR-HW-007" -> "DSR-HW-008"; a report number without a number at the end stays as it is. */
export const nextReportNo = (no?: string) =>
  no?.replace(/(\d+)(?!.*\d)/, (d) => String(Number(d) + 1).padStart(d.length, "0")) ?? "";

/** The next day's sheet: the same materials, today's closing balance as the opening stock. */
export function nextSheetFrom(prev: InventorySheet | undefined, projectId: string): InventorySheet {
  const base = { id: "", createdAt: "", updatedAt: "", projectId };
  if (!prev) {
    return {
      ...base,
      date: today(),
      lines: STARTER_MATERIALS.map((m) => ({ id: newItemId(), ...m })),
    };
  }
  return {
    ...base,
    date: addDays(prev.date, 1) || today(),
    reportNo: nextReportNo(prev.reportNo),
    location: prev.location,
    contractorId: prev.contractorId,
    contractorName: prev.contractorName,
    shift: prev.shift,
    preparedBy: prev.preparedBy,
    checkedBy: prev.checkedBy,
    client: prev.client,
    lines: prev.lines.map((l) => ({
      id: newItemId(),
      material: l.material,
      unit: l.unit,
      reorderLevel: l.reorderLevel,
      openingStock: closingOf(l) ?? undefined,
    })),
  };
}
