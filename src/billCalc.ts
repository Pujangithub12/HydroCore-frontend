import type { BillItem, RunningBill } from "./types";

/** Same rules as the "Abstract of Cost" sheet. */
export const DEFAULT_PLUMBING_PCT = 3;
export const DEFAULT_ELECTRICAL_PCT = 3;
export const DEFAULT_VAT_PCT = 13;

const n = (v: number | undefined | null) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export interface ItemCalc {
  boqAmount: number;
  cumQty: number;
  cumAmount: number;
  thisAmount: number;
  prevAmount: number;
}

/** Cumulative = this bill + previous; every amount = quantity x rate. */
export function calcItem(it: BillItem): ItemCalc {
  const rate = n(it.rate);
  const boqAmount = n(it.boqQty) * rate;
  const cumQty = n(it.thisQty) + n(it.prevQty);
  const cumAmount = cumQty * rate;
  return {
    boqAmount,
    cumQty,
    cumAmount,
    thisAmount: n(it.thisQty) * rate,
    prevAmount: n(it.prevQty) * rate,
  };
}

export interface Amounts {
  boq: number;
  cum: number;
  thisBill: number;
  prev: number;
}

export interface BillTotals {
  /** Sum of all items. */
  works: Amounts;
  /** Plumbing and electrical are added to the BOQ column only, as in the sheet. */
  plumbing: number;
  electrical: number;
  /** Works + plumbing + electrical. */
  subtotal: Amounts;
  vat: Amounts;
  grand: Amounts;
}

export function calcBill(bill: Pick<RunningBill, "items" | "plumbingPct" | "electricalPct" | "vatPct">): BillTotals {
  const works: Amounts = { boq: 0, cum: 0, thisBill: 0, prev: 0 };
  for (const it of bill.items) {
    if (it.kind !== "item") continue;
    const c = calcItem(it);
    works.boq += c.boqAmount;
    works.cum += c.cumAmount;
    works.thisBill += c.thisAmount;
    works.prev += c.prevAmount;
  }
  const plumbing = (works.boq * n(bill.plumbingPct ?? DEFAULT_PLUMBING_PCT)) / 100;
  const electrical = (works.boq * n(bill.electricalPct ?? DEFAULT_ELECTRICAL_PCT)) / 100;
  const subtotal: Amounts = { ...works, boq: works.boq + plumbing + electrical };
  const v = n(bill.vatPct ?? DEFAULT_VAT_PCT) / 100;
  const vat: Amounts = {
    boq: subtotal.boq * v,
    cum: subtotal.cum * v,
    thisBill: subtotal.thisBill * v,
    prev: subtotal.prev * v,
  };
  const grand: Amounts = {
    boq: subtotal.boq + vat.boq,
    cum: subtotal.cum + vat.cum,
    thisBill: subtotal.thisBill + vat.thisBill,
    prev: subtotal.prev + vat.prev,
  };
  return { works, plumbing, electrical, subtotal, vat, grand };
}

/** IPC number with two digits, e.g. 2 -> "02". */
export const ipcNoText = (ipcNo: number) => String(ipcNo).padStart(2, "0");
/** Default name for an IPC number, e.g. "IPC : 02". */
export const defaultBillName = (ipcNo: number) => `IPC : ${ipcNoText(ipcNo)}`;
/** Names that should show as the default: old ones such as "2nd RA Bill", and broken ones such as "IPC : undefined". */
const OLD_DEFAULT_NAME = /^(\d+(st|nd|rd|th) ra bill|ipc\s*:\s*(undefined|nan))$/i;
/** The name to show: the one the user typed, or the default. */
export const billName = (b: { name?: string; ipcNo: number }) => {
  const typed = b.name?.trim();
  return typed && !OLD_DEFAULT_NAME.test(typed) ? typed : defaultBillName(b.ipcNo);
};

export const newItemId = () => Math.random().toString(36).slice(2, 10);

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** The bill just before this one in the same project: the highest IPC number below it. */
export function previousBill<B extends Pick<RunningBill, "id" | "ipcNo">>(bill: Pick<RunningBill, "id" | "ipcNo">, all: B[]): B | undefined {
  let best: B | undefined;
  for (const b of all) if (b.id !== bill.id && b.ipcNo < bill.ipcNo && (!best || b.ipcNo > best.ipcNo)) best = b;
  return best;
}

const itemKey = (it: BillItem) => `${it.code.trim().toLowerCase()}|${it.description.trim().replace(/\s+/g, " ").toLowerCase()}`;

/**
 * Links each item to the same item in the previous bill (same item no and description; the n-th repeat
 * matches the n-th repeat) and sets its "Cumulative upto previous bill" to that item's
 * "Cumulative upto this bill". Items with no match keep the quantity typed in by hand.
 */
export function linkToPrevious(items: BillItem[], prev: Pick<RunningBill, "items"> | undefined) {
  const linked = new Set<string>();
  if (!prev) return { items, linked, changed: false };
  const pool = new Map<string, number[]>();
  for (const p of prev.items) {
    if (p.kind !== "item") continue;
    const k = itemKey(p);
    pool.set(k, [...(pool.get(k) ?? []), round6(calcItem(p).cumQty)]);
  }
  const used = new Map<string, number>();
  let changed = false;
  const out = items.map((it) => {
    if (it.kind !== "item") return it;
    const k = itemKey(it);
    const i = used.get(k) ?? 0;
    const q = pool.get(k)?.[i];
    if (q === undefined) return it;
    used.set(k, i + 1);
    linked.add(it.id);
    if (n(it.prevQty) === q) return it;
    changed = true;
    return { ...it, prevQty: q };
  });
  return { items: changed ? out : items, linked, changed };
}

/**
 * Every bill of a project with its previous quantities brought up to date, oldest first, so a change in
 * IPC : 01 flows into IPC : 02, then IPC : 03, and so on. `changed` lists the bills that moved.
 */
export function linkAll<B extends RunningBill>(bills: B[]) {
  const done: B[] = [];
  const changed: B[] = [];
  for (const b of [...bills].sort((x, y) => x.ipcNo - y.ipcNo)) {
    const l = linkToPrevious(b.items, previousBill(b, done));
    const next = l.changed ? { ...b, items: l.items } : b;
    if (l.changed) changed.push(next);
    done.push(next);
  }
  return { bills: done, changed };
}

/**
 * Starting point for the next IPC. It copies the bill details and the item list (numbers, descriptions,
 * units, BOQ quantities and rates) so nothing has to be retyped. Each item's "Cumulative upto previous bill"
 * starts as the last bill's "Cumulative upto this bill"; "This bill" starts at 0. Both stay editable.
 */
export function nextBillFrom(prev: RunningBill | undefined): Omit<RunningBill, "id" | "createdAt" | "updatedAt" | "projectId"> {
  if (!prev) return { ipcNo: 1, items: [] };
  return {
    ipcNo: prev.ipcNo + 1,
    contractorId: prev.contractorId,
    employer: prev.employer,
    contractorName: prev.contractorName,
    panNo: prev.panNo,
    natureOfWork: prev.natureOfWork,
    workAmount: prev.workAmount,
    plumbingPct: prev.plumbingPct,
    electricalPct: prev.electricalPct,
    vatPct: prev.vatPct,
    contractNo: prev.contractNo,
    consultant: prev.consultant,
    agreementDate: prev.agreementDate,
    completionDate: prev.completionDate,
    provisionalSum: prev.provisionalSum,
    incomeTaxPct: prev.incomeTaxPct,
    retentionPct: prev.retentionPct,
    advancePct: prev.advancePct,
    items: prev.items.map((it) =>
      it.kind === "group"
        ? { ...it, id: newItemId() }
        : {
            ...it,
            id: newItemId(),
            prevQty: Math.round(calcItem(it).cumQty * 1e6) / 1e6,
            thisQty: undefined,
            claimedQty: undefined,
            remarks: "",
          },
    ),
  };
}

// ---------------------------------------------------------------- summary and invoice (IPC)

export const DEFAULT_INCOME_TAX_PCT = 1.5;
export const DEFAULT_RETENTION_PCT = 5;
export const DEFAULT_ADVANCE_PCT = 0;

const zero = (): Amounts => ({ boq: 0, cum: 0, thisBill: 0, prev: 0 });
const scale = (a: Amounts, k: number): Amounts => ({ boq: a.boq * k, cum: a.cum * k, thisBill: a.thisBill * k, prev: a.prev * k });
const plus = (...xs: Amounts[]): Amounts => xs.reduce((s, a) => ({ boq: s.boq + a.boq, cum: s.cum + a.cum, thisBill: s.thisBill + a.thisBill, prev: s.prev + a.prev }), zero());

/** A heading numbered like "A-1", "A 2" or "E.28" sits inside the heading above it; "A", "B" or "1" starts a new section. */
export const isSubHeading = (code: string) => /[-.\s/]/.test(code.trim());

export interface BillSection {
  /** Id of the heading row ("" for items above the first heading). */
  id: string;
  code: string;
  title: string;
  amounts: Amounts;
  /** Index (in bill.items) of the last row of the section. */
  end: number;
}

/** The bill's top-level sections with their totals, as in the "Summary" sheet. */
export function billSections(items: BillItem[]): BillSection[] {
  const out: BillSection[] = [];
  let cur: BillSection | undefined;
  items.forEach((it, i) => {
    if (it.kind === "group" && !(cur && isSubHeading(it.code))) {
      cur = { id: it.id, code: it.code.trim(), title: it.description.trim(), amounts: zero(), end: i };
      out.push(cur);
      return;
    }
    if (!cur) {
      cur = { id: "", code: "", title: "Items", amounts: zero(), end: i };
      out.push(cur);
    }
    cur.end = i;
    if (it.kind !== "item") return;
    const c = calcItem(it);
    cur.amounts = plus(cur.amounts, { boq: c.boqAmount, cum: c.cumAmount, thisBill: c.thisAmount, prev: c.prevAmount });
  });
  return out;
}

export interface IpcTotals extends BillTotals {
  /** IV: provisional sum (contract column only). */
  provisional: Amounts;
  /** V = III + IV. */
  total: Amounts;
  /** VI, VII, VIII: deductions, each a percent of I. */
  incomeTax: Amounts;
  retention: Amounts;
  advance: Amounts;
  /** IX = VI + VII + VIII. */
  deductions: Amounts;
  /** X = V - IX. */
  net: Amounts;
}

/** Every figure of the Summary and Invoice sheets: I (total amount) down to X (net payable). */
export function calcIpc(bill: Parameters<typeof calcBill>[0] & Pick<RunningBill, "provisionalSum" | "incomeTaxPct" | "retentionPct" | "advancePct">): IpcTotals {
  const t = calcBill(bill);
  const provisional: Amounts = { ...zero(), boq: n(bill.provisionalSum) };
  const total = plus(t.grand, provisional);
  const incomeTax = scale(t.subtotal, n(bill.incomeTaxPct ?? DEFAULT_INCOME_TAX_PCT) / 100);
  const retention = scale(t.subtotal, n(bill.retentionPct ?? DEFAULT_RETENTION_PCT) / 100);
  const advance = scale(t.subtotal, n(bill.advancePct ?? DEFAULT_ADVANCE_PCT) / 100);
  const deductions = plus(incomeTax, retention, advance);
  return { ...t, provisional, total, incomeTax, retention, advance, deductions, net: plus(total, scale(deductions, -1)) };
}

// ---------------------------------------------------------------- complete certification (all IPCs)

/** Claimed, certified and uncertified quantity and amount: one "In IPC-N" or "Upto IPC-N" block of the sheet. */
export interface CertFigures {
  claimedQty: number;
  certQty: number;
  claimedAmt: number;
  certAmt: number;
  uncertQty: number;
  uncertAmt: number;
}

export const CERT_KEYS: (keyof CertFigures)[] = ["claimedQty", "certQty", "claimedAmt", "certAmt", "uncertQty", "uncertAmt"];
export const noCert = (): CertFigures => ({ claimedQty: 0, certQty: 0, claimedAmt: 0, certAmt: 0, uncertQty: 0, uncertAmt: 0 });
export const addCert = (a: CertFigures, b: CertFigures): CertFigures =>
  Object.fromEntries(CERT_KEYS.map((k) => [k, a[k] + b[k]])) as unknown as CertFigures;

/** Quantity claimed in a bill: the typed claim, or the certified quantity when no claim was typed. */
export const claimedOf = (it: BillItem) => (typeof it.claimedQty === "number" ? it.claimedQty : n(it.thisQty));

/** One IPC's figures for one item. `inIpc` is empty when the item is not in that IPC. */
export interface CertIpc {
  inIpc?: CertFigures;
  upto?: CertFigures;
}

/** One row of the Complete Certification sheet: an item (or heading) of the latest IPC across every IPC. */
export interface CertRow {
  item: BillItem;
  /** As per contract amount (quantity x rate). */
  contractAmt: number;
  /** One entry per IPC, oldest first. */
  ipcs: CertIpc[];
}

/**
 * The Complete Certification sheet: every item of the last bill in `bills` (oldest first) with what was
 * claimed, certified and left uncertified in each IPC ("In IPC-N") and in total up to it ("Upto IPC-N").
 * Items are matched between IPCs by item no. and description, like "Cumulative upto previous bill".
 * "Upto" certified = that IPC's cumulative quantity; "Upto" uncertified = the uncertified of every IPC so far.
 */
export function certification(bills: RunningBill[]): CertRow[] {
  const last = bills.at(-1);
  if (!last) return [];
  // each bill's items by item no. + description, repeats in order
  const byKey = bills.map((b) => {
    const m = new Map<string, BillItem[]>();
    for (const it of b.items) if (it.kind === "item") m.set(itemKey(it), [...(m.get(itemKey(it)) ?? []), it]);
    return m;
  });
  const seen = new Map<string, number>();
  return last.items.map((item) => {
    if (item.kind !== "item") return { item, contractAmt: 0, ipcs: bills.map(() => ({})) };
    const k = itemKey(item);
    const nth = seen.get(k) ?? 0;
    seen.set(k, nth + 1);
    let uncertSoFar = { qty: 0, amt: 0 };
    let upto: CertFigures | undefined;
    const ipcs = bills.map((_, i): CertIpc => {
      const it = byKey[i]!.get(k)?.[nth];
      if (!it) return { upto };
      const rate = n(it.rate);
      const claimedQty = claimedOf(it);
      const certQty = n(it.thisQty);
      const inIpc: CertFigures = {
        claimedQty,
        certQty,
        claimedAmt: claimedQty * rate,
        certAmt: certQty * rate,
        uncertQty: claimedQty - certQty,
        uncertAmt: (claimedQty - certQty) * rate,
      };
      uncertSoFar = { qty: uncertSoFar.qty + inIpc.uncertQty, amt: uncertSoFar.amt + inIpc.uncertAmt };
      const c = calcItem(it);
      upto = {
        claimedQty: c.cumQty + uncertSoFar.qty,
        certQty: c.cumQty,
        claimedAmt: c.cumAmount + uncertSoFar.amt,
        certAmt: c.cumAmount,
        uncertQty: uncertSoFar.qty,
        uncertAmt: uncertSoFar.amt,
      };
      return { inIpc, upto };
    });
    return { item, contractAmt: n(item.boqQty) * n(item.rate), ipcs };
  });
}

/** Sum of the amounts of some certification rows (quantities of different items are not added up). */
export function certTotals(rows: CertRow[], ipcCount: number) {
  const out = { contractAmt: 0, ipcs: Array.from({ length: ipcCount }, () => ({ inIpc: noCert(), upto: noCert() })) };
  for (const r of rows) {
    if (r.item.kind !== "item") continue;
    out.contractAmt += r.contractAmt;
    r.ipcs.forEach((c, i) => {
      if (c.inIpc) out.ipcs[i]!.inIpc = addCert(out.ipcs[i]!.inIpc, c.inIpc);
      if (c.upto) out.ipcs[i]!.upto = addCert(out.ipcs[i]!.upto, c.upto);
    });
  }
  return out;
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const below100 = (k: number) => (k < 20 ? ONES[k]! : `${TENS[Math.floor(k / 10)]}${k % 10 ? `-${ONES[k % 10]}` : ""}`);
const below1000 = (k: number) =>
  [k >= 100 ? `${ONES[Math.floor(k / 100)]} Hundred` : "", k % 100 ? below100(k % 100) : ""].filter(Boolean).join(" ");

/** Whole rupees in words, Nepali style: crore, lakh, thousand. */
function rupeesInWords(r: number): string {
  if (r === 0) return "Zero";
  const parts: string[] = [];
  const crore = Math.floor(r / 1e7);
  if (crore) parts.push(`${rupeesInWords(crore)} Crore`);
  const rest = r % 1e7;
  const lakh = Math.floor(rest / 1e5);
  const thousand = Math.floor((rest % 1e5) / 1000);
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  if (rest % 1000) parts.push(below1000(rest % 1000));
  return parts.join(" ");
}

/** e.g. 125050.5 -> "Rupees One Lakh Twenty-Five Thousand Fifty and Paisa Fifty Only". */
export function amountInWords(v: number): string {
  const neg = v < 0;
  const paisaTotal = Math.round(Math.abs(v) * 100);
  const rupees = Math.floor(paisaTotal / 100);
  const paisa = paisaTotal % 100;
  return `${neg ? "Minus " : ""}Rupees ${rupeesInWords(rupees)}${paisa ? ` and Paisa ${below100(paisa)}` : ""} Only`;
}