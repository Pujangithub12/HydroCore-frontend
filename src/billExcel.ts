import type { BillItem, RunningBill } from "./types";
import {
  DEFAULT_ELECTRICAL_PCT,
  DEFAULT_PLUMBING_PCT,
  DEFAULT_VAT_PCT,
  calcBill,
  calcItem,
  newItemId,
  billName,
} from "./billCalc";

/**
 * Excel import / export for a running bill. The layout is the "Abstract of Cost" sheet:
 *   A item no | B description | C unit | D,E,F BOQ qty, rate, amount | (G spare)
 *   H,I,J quantity: cumulative, this bill, previous | K,L,M amount: cumulative, this bill, previous | N remarks
 * exceljs is loaded only when needed so it does not slow the rest of the app.
 */
const loadExcel = async () => (await import("exceljs")).default;

type Cell = import("exceljs").Cell;

// ---------------------------------------------------------------- import

/** Plain value of a cell, using the saved result of a formula. */
function plain(cell: Cell): unknown {
  const v = cell.value as unknown;
  if (v && typeof v === "object" && !(v instanceof Date)) {
    const o = v as { result?: unknown; richText?: { text: string }[]; text?: unknown };
    if ("result" in o) return o.result;
    if (Array.isArray(o.richText)) return o.richText.map((t) => t.text).join("");
    if ("text" in o) return o.text;
    return undefined;
  }
  return v;
}
const str = (c: Cell) => {
  const v = plain(c);
  return v == null ? "" : String(v).trim();
};
const num = (c: Cell): number | undefined => {
  const v = plain(c);
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v.replace(/,/g, "")))) return Number(v.replace(/,/g, ""));
  return undefined;
};
const isoDate = (c: Cell) => {
  const v = plain(c);
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, "0")}-${String(v.getUTCDate()).padStart(2, "0")}`;
  }
  return undefined;
};
const pctFromFormula = (c: Cell, fallback: number) => {
  const v = c.value as unknown;
  const f = v && typeof v === "object" && "formula" in (v as object) ? String((v as { formula: string }).formula) : "";
  const m = f.match(/([\d.]+)\s*%/);
  return m ? Number(m[1]) : fallback;
};

export type ImportedBill = Partial<Omit<RunningBill, "id" | "createdAt" | "updatedAt" | "projectId">> & { items: BillItem[] };

export async function importBill(file: File): Promise<ImportedBill> {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());

  const sheet = wb.worksheets.find((w) => /abstract/i.test(w.name)) ?? wb.worksheets[0];
  if (!sheet) throw new Error("The file has no sheets");

  let headerRow = 0;
  for (let r = 1; r <= Math.min(sheet.rowCount, 40); r++) {
    if (/^item\s*no/i.test(str(sheet.getCell(r, 1)))) {
      headerRow = r;
      break;
    }
  }
  if (!headerRow) {
    throw new Error('Could not find the table. The sheet should have an "Item NO" header in column A, like the Abstract of Cost sheet.');
  }

  const out: ImportedBill = { items: [] };

  // Header details (label in A, value in B) above the table.
  for (let r = 1; r < headerRow; r++) {
    const label = str(sheet.getCell(r, 1)).toLowerCase();
    const cell = sheet.getCell(r, 2);
    if (label.startsWith("name of the employer")) out.employer = str(cell);
    else if (label.startsWith("name of the contractor")) out.contractorName = str(cell);
    else if (label.startsWith("pan")) out.panNo = str(cell);
    else if (label.startsWith("nature of work")) out.natureOfWork = str(cell);
    else if (label.startsWith("work amount")) out.workAmount = num(cell);
    else if (label.startsWith("ipc no") || label.startsWith("r.a. bill") || label.startsWith("ra bill")) {
      const text = str(cell);
      if (text) out.name = text;
      const m = text.match(/\d+/);
      if (m) out.ipcNo = Number(m[0]);
    } else if (label.startsWith("bill date")) out.billDate = isoDate(cell);
  }
  if (out.ipcNo == null) {
    const m = (sheet.name.match(/\d+/) ?? str(sheet.getCell(1, 1)).match(/\d+/)) as RegExpMatchArray | null;
    if (m) out.ipcNo = Number(m[0]);
  }

  // Item rows start two rows below the header (the header spans two rows) and end at "Total".
  for (let r = headerRow + 2; r <= sheet.rowCount; r++) {
    if (/^total$/i.test(str(sheet.getCell(r, 2)))) {
      // Plumbing, electrical and VAT percentages sit in the rows right after the total.
      for (let k = r + 1; k <= Math.min(r + 4, sheet.rowCount); k++) {
        const label = str(sheet.getCell(k, 5)).toLowerCase();
        const f = sheet.getCell(k, 6);
        if (label.startsWith("plumbing")) out.plumbingPct = pctFromFormula(f, DEFAULT_PLUMBING_PCT);
        else if (label.startsWith("electrical")) out.electricalPct = pctFromFormula(f, DEFAULT_ELECTRICAL_PCT);
        else if (label.startsWith("vat")) out.vatPct = pctFromFormula(f, DEFAULT_VAT_PCT);
      }
      break;
    }
    const code = str(sheet.getCell(r, 1));
    if (!code) continue;
    const unit = str(sheet.getCell(r, 3));
    const boqQty = num(sheet.getCell(r, 4));
    const rate = num(sheet.getCell(r, 5));
    const cum = num(sheet.getCell(r, 8));
    const thisQty = num(sheet.getCell(r, 9));
    const prevCell = num(sheet.getCell(r, 10));
    const description = str(sheet.getCell(r, 2));
    // Remarks are plain text. A formula there (like the old "Task Completed" check) is not a remark.
    const rawRemarks = sheet.getCell(r, 14).value as unknown;
    const remarks = typeof rawRemarks === "string" ? rawRemarks.trim() : "";

    const isGroup = !unit && boqQty == null && rate == null && cum == null && thisQty == null && prevCell == null;
    if (isGroup) {
      out.items.push({ id: newItemId(), kind: "group", code, description });
      continue;
    }
    const prevQty = prevCell ?? (cum != null ? Math.max(cum - (thisQty ?? 0), 0) : undefined);
    out.items.push({ id: newItemId(), kind: "item", code, description, unit, boqQty, rate, thisQty, prevQty, remarks });
  }
  if (!out.items.length) throw new Error("No item rows were found under the header.");
  return out;
}

// ---------------------------------------------------------------- export

const MONEY = "#,##0.00";
const QTY = "#,##0.000";

export async function exportBill(bill: RunningBill): Promise<void> {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  const name = billName(bill);
  const ws = wb.addWorksheet(`${name} - Abstract of cost`.replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
  const t = calcBill(bill);

  ws.columns = [
    { width: 9 }, { width: 60 }, { width: 8 }, { width: 12 }, { width: 11 }, { width: 15 }, { width: 3 },
    { width: 14 }, { width: 12 }, { width: 14 }, { width: 16 }, { width: 15 }, { width: 16 }, { width: 18 },
  ];

  ws.mergeCells("A1:N1");
  ws.getCell("A1").value = `${name} - Abstract of Cost`;
  ws.getCell("A1").font = { bold: true, size: 14 };
  ws.getCell("A1").alignment = { horizontal: "center" };

  const info: [string, string | number | Date | undefined][] = [
    ["Name of the Employer :", bill.employer],
    ["Name of the Contractor :", bill.contractorName],
    ["PAN No. :", bill.panNo],
    ["Nature of Work :", bill.natureOfWork],
    ["Work Amount :", bill.workAmount],
    ["IPC No. :", name],
    [
      "Bill Date :",
      bill.billDate ? new Date(Date.UTC(+bill.billDate.slice(0, 4), +bill.billDate.slice(5, 7) - 1, +bill.billDate.slice(8, 10))) : undefined,
    ],
  ];
  info.forEach(([label, value], i) => {
    const row = ws.getRow(2 + i);
    row.getCell(1).value = label;
    row.getCell(1).font = { bold: true };
    row.getCell(2).value = value ?? null;
    row.getCell(2).alignment = { horizontal: "left" };
    if (value instanceof Date) row.getCell(2).numFmt = "dd-mmm-yyyy";
    if (typeof value === "number") row.getCell(2).numFmt = MONEY;
  });

  // Table header (two rows).
  const H1 = 9;
  const heads: [string, string][] = [
    ["A9:A10", "Item NO"], ["B9:B10", "Description of Works"], ["C9:C10", "Unit"],
    ["D9:F9", "As per BOQ"], ["H9:J9", "Quantity"], ["K9:M9", "Amount"], ["N9:N10", "Remarks"],
  ];
  for (const [range, text] of heads) {
    ws.mergeCells(range);
    ws.getCell(range.split(":")[0]!).value = text;
  }
  const sub: Record<string, string> = {
    D10: "Quantity", E10: "Rate", F10: "Amount",
    H10: "Cumulative upto this bill", I10: "This Bill", J10: `Previous Bill`,
    K10: "Cumulative upto this bill", L10: "This Bill", M10: "Previous Bill",
  };
  for (const [addr, text] of Object.entries(sub)) ws.getCell(addr).value = text;
  for (let r = H1; r <= H1 + 1; r++) {
    for (let c = 1; c <= 14; c++) {
      if (c === 7) continue;
      const cell = ws.getRow(r).getCell(c);
      cell.font = { bold: true };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EDF5" } };
      cell.border = { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } };
    }
  }

  // Item rows, with the same formulas as the original sheet.
  let r = H1 + 2;
  const first = r;
  for (const it of bill.items) {
    const row = ws.getRow(r);
    row.getCell(1).value = it.code;
    row.getCell(2).value = it.description;
    row.getCell(2).alignment = { wrapText: true, vertical: "top" };
    if (it.kind === "group") {
      row.getCell(1).font = { bold: true };
      row.getCell(2).font = { bold: true };
    } else {
      const c = calcItem(it);
      row.getCell(3).value = it.unit ?? null;
      row.getCell(4).value = it.boqQty ?? null;
      row.getCell(5).value = it.rate ?? null;
      row.getCell(6).value = { formula: `$D${r}*E${r}`, result: c.boqAmount };
      row.getCell(8).value = { formula: `SUM(I${r}:J${r})`, result: c.cumQty };
      row.getCell(9).value = it.thisQty ?? 0;
      row.getCell(10).value = it.prevQty ?? 0;
      row.getCell(11).value = { formula: `H${r}*$E${r}`, result: c.cumAmount };
      row.getCell(12).value = { formula: `I${r}*$E${r}`, result: c.thisAmount };
      row.getCell(13).value = { formula: `J${r}*$E${r}`, result: c.prevAmount };
      row.getCell(14).value = it.remarks ?? null;
      row.getCell(14).alignment = { wrapText: true, vertical: "top" };
      for (const col of [4, 8, 9, 10]) row.getCell(col).numFmt = QTY;
      for (const col of [5, 6, 11, 12, 13]) row.getCell(col).numFmt = MONEY;
    }
    for (let col = 1; col <= 14; col++) {
      if (col === 7) continue;
      row.getCell(col).border = { top: { style: "hair" }, bottom: { style: "hair" }, left: { style: "thin" }, right: { style: "thin" } };
      if (col !== 2) row.getCell(col).alignment = { vertical: "top", horizontal: col === 1 || col === 3 ? "center" : undefined };
    }
    r++;
  }
  const last = r - 1;

  // Totals.
  const total = r;
  const bold = (cell: Cell) => (cell.font = { bold: true });
  ws.getCell(`B${total}`).value = "Total";
  bold(ws.getCell(`B${total}`));
  const sums: [string, number][] = [["F", t.works.boq], ["K", t.works.cum], ["L", t.works.thisBill], ["M", t.works.prev]];
  for (const [col, result] of sums) {
    const c = ws.getCell(`${col}${total}`);
    c.value = { formula: `SUM(${col}${first}:${col}${last})`, result };
    c.numFmt = MONEY;
    bold(c);
  }
  const plumbing = bill.plumbingPct ?? DEFAULT_PLUMBING_PCT;
  const electrical = bill.electricalPct ?? DEFAULT_ELECTRICAL_PCT;
  const vat = bill.vatPct ?? DEFAULT_VAT_PCT;
  const pl = total + 1, el = total + 2, sb = total + 3, vt = total + 4, gr = total + 5;

  ws.getCell(`E${pl}`).value = "Plumbing (Pipeing Work)";
  ws.getCell(`F${pl}`).value = { formula: `${plumbing}%*F${total}`, result: t.plumbing };
  ws.getCell(`E${el}`).value = "Electrical";
  ws.getCell(`F${el}`).value = { formula: `${electrical}%*F${total}`, result: t.electrical };
  ws.getCell(`E${sb}`).value = "Total";
  ws.getCell(`E${vt}`).value = "VAT";
  ws.getCell(`E${gr}`).value = "Grand Total";
  const cols: [string, keyof typeof t.subtotal][] = [["F", "boq"], ["K", "cum"], ["L", "thisBill"], ["M", "prev"]];
  for (const [col, key] of cols) {
    const sub = ws.getCell(`${col}${sb}`);
    sub.value = { formula: `SUM(${col}${total}:${col}${el})`, result: t.subtotal[key] };
    const v = ws.getCell(`${col}${vt}`);
    v.value = { formula: `${col}${sb}*${vat}%`, result: t.vat[key] };
    const g = ws.getCell(`${col}${gr}`);
    g.value = { formula: `SUM(${col}${sb}:${col}${vt})`, result: t.grand[key] };
    for (const c of [sub, v, g]) c.numFmt = MONEY;
    bold(sub);
    bold(g);
  }
  ws.getCell(`F${pl}`).numFmt = MONEY;
  ws.getCell(`F${el}`).numFmt = MONEY;
  for (const row of [sb, gr]) bold(ws.getCell(`E${row}`));

  ws.views = [{ state: "frozen", ySplit: 10, xSplit: 2 }];
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name} - Abstract of Cost`.replace(/[^\p{L}\p{N} ._-]/gu, "").trim() + ".xlsx";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}