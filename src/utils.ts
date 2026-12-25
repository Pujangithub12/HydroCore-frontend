import type { Bill, ContractorType, ForestMovement, Part, Payment, Task, TaskCategory } from "./types";

export const PARTS: Part[] = ["hydropower", "transmission", "neb", "doeb"];
export const PART_LABEL: Record<Part, string> = {
  hydropower: "Hydropower (Powerhouse)",
  transmission: "Transmission Line",
  neb: "NEB",
  doeb: "DOEB",
};
export const PART_SHORT: Record<Part, string> = { hydropower: "Hydropower", transmission: "Transmission", neb: "NEB", doeb: "DOEB" };
export const LICENSE_STATUSES = ["Documentation", "Applied", "Completed", "Amendment"];

const DAY = 86_400_000;

/** Parse a yyyy-mm-dd string as a local date at midnight. */
export const parseDate = (s?: string) => {
  if (!s) return null;
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  return y ? new Date(y, (m || 1) - 1, d || 1) : null;
};

export const toISO = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const today = () => toISO(new Date());

export const addDays = (s: string, n: number) => {
  const d = parseDate(s);
  if (!d) return "";
  d.setDate(d.getDate() + n);
  return toISO(d);
};

/** Whole days from a to b (b - a). */
export const daysBetween = (a: string, b: string) => {
  const da = parseDate(a);
  const db = parseDate(b);
  if (!da || !db) return 0;
  return Math.round((db.getTime() - da.getTime()) / DAY);
};

export const fmtDate = (s?: string) => {
  const d = parseDate(s);
  return d ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—";
};

export const fmtMoney = (n?: number) =>
  n == null || Number.isNaN(n) ? "—" : "Rs " + Math.round(n).toLocaleString("en-IN");

export const fmtSize = (b: number) =>
  b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`;

export const CONTRACTOR_TYPES: { value: ContractorType; label: string }[] = [
  { value: "civil", label: "Civil" },
  { value: "metal", label: "Metal (Hydro-mechanical)" },
  { value: "electric", label: "Electrical" },
];

export const TASK_CATEGORIES: { value: TaskCategory; label: string }[] = [
  { value: "civil", label: "Civil works" },
  { value: "metal", label: "Metal / Hydro-mechanical" },
  { value: "electric", label: "Electro-mechanical" },
  { value: "transmission", label: "Transmission line" },
  { value: "other", label: "Other" },
];

/** Categorical series colours, assigned in fixed order (validated palette). */
export const CATEGORY_COLOR: Record<TaskCategory, string> = {
  civil: "#257de0",
  metal: "#f47230",
  electric: "#00b894",
  transmission: "#6a4ce2",
  other: "#8a8a8a",
};

// ------------------------------------------------------------ bills & payments
export const MAX_PAYMENT_DAYS = 30;

export const payableAmount = (b: Bill) =>
  b.certification === "certified" ? Number(b.certifiedAmount ?? b.claimedAmount ?? 0) : Number(b.claimedAmount || 0);

/** A running bill must be paid within paymentDays (max 30) of certification, or of submission if not yet certified. */
export const billDueDate = (b: Bill) => {
  const from = b.certification === "certified" && b.certifiedDate ? b.certifiedDate : b.billDate;
  return addDays(from, Math.min(Number(b.paymentDays) || MAX_PAYMENT_DAYS, MAX_PAYMENT_DAYS));
};

export type BillStatus = "Paid" | "Partly paid" | "Unpaid" | "Overdue";

export interface BillSummary {
  payable: number;
  paid: number;
  balance: number;
  dueDate: string;
  daysLeft: number;
  next?: Payment;
  status: BillStatus;
  installmentsPaid: number;
  installmentsTotal: number;
}

export function summarizeBill(b: Bill, payments: Payment[]): BillSummary {
  const mine = payments.filter((p) => p.billId === b.id);
  const paidList = mine.filter((p) => p.status === "paid");
  const scheduled = mine
    .filter((p) => p.status === "scheduled")
    .sort((x, y) => x.dueDate.localeCompare(y.dueDate));
  const payable = payableAmount(b);
  const paid = paidList.reduce((s, p) => s + Number(p.amount || 0), 0);
  const balance = Math.max(payable - paid, 0);
  const dueDate = billDueDate(b);
  const daysLeft = daysBetween(today(), dueDate);
  const status: BillStatus =
    balance <= 0.5 && payable > 0 ? "Paid" : daysLeft < 0 ? "Overdue" : paid > 0 ? "Partly paid" : "Unpaid";
  return {
    payable,
    paid,
    balance,
    dueDate,
    daysLeft,
    next: scheduled[0],
    status,
    installmentsPaid: paidList.length,
    installmentsTotal: mine.length,
  };
}

// ------------------------------------------------------------ progress
/** Working days a task spans, counting both the start and finish day. */
export const taskDuration = (t: Task) => Math.max(daysBetween(t.startDate, t.endDate) + 1, 1);

/** Planned % complete for a task as of a date, assuming linear progress. */
export const plannedPct = (t: Task, asOf = today()) => {
  // days fully worked before asOf: on the start day nothing is due yet, after the finish day everything is
  const done = daysBetween(t.startDate, asOf);
  return Math.min(Math.max((done / taskDuration(t)) * 100, 0), 100);
};

/** Duration-weighted progress across tasks. */
/** The tasks that are actual work: not group (summary) rows and not milestones. */
export function workTasks(all: Task[]) {
  const parents = new Set(all.map((t) => t.parentId).filter(Boolean));
  return all.filter((t) => !parents.has(t.id) && t.kind !== "milestone");
}

export function weightedProgress(all: Task[], asOf = today()) {
  const tasks = workTasks(all);
  const total = tasks.reduce((s, t) => s + taskDuration(t), 0);
  if (!total) return { actual: 0, planned: 0 };
  return {
    actual: tasks.reduce((s, t) => s + taskDuration(t) * Number(t.progress || 0), 0) / total,
    planned: tasks.reduce((s, t) => s + taskDuration(t) * plannedPct(t, asOf), 0) / total,
  };
}

/** Days until a document expires (negative if expired), or null. */
export const daysToExpiry = (expiry?: string) => (expiry ? daysBetween(today(), expiry) : null);

export const typeLabel = (t?: ContractorType) => CONTRACTOR_TYPES.find((c) => c.value === t)?.label ?? "—";

export type Tone = "good" | "warning" | "serious" | "critical" | "neutral" | "info";

export const STATUS_TONE: Record<BillStatus, Tone> = {
  Paid: "good",
  "Partly paid": "warning",
  Unpaid: "neutral",
  Overdue: "critical",
};


/* ---------- Forest document movements ---------- */

/** Oldest first; same-day moves keep the order they were logged in. */
export const sortMovements = (rows: ForestMovement[]) =>
  [...rows].sort((a, b) => a.movedDate.localeCompare(b.movedDate) || a.createdAt.localeCompare(b.createdAt));

export const latestMovement = (rows: ForestMovement[]): ForestMovement | undefined => sortMovements(rows).at(-1);

/** Days the document stayed at this office: until it moved on, or until today for the current one. */
export const stayDays = (m: ForestMovement, next?: ForestMovement) =>
  Math.max(daysBetween(m.receivedDate || m.movedDate, next ? next.movedDate : today()), 0);

export const currentSince = (m: ForestMovement) => {
  const d = stayDays(m);
  return `Since ${fmtDate(m.receivedDate || m.movedDate)} (${d} day${d === 1 ? "" : "s"})`;
};

// ---------------------------------------------------------------- user roles
export const ROLES = ["superadmin", "manager", "finance", "user"] as const;
export const ROLE_LABEL: Record<(typeof ROLES)[number], string> = {
  superadmin: "Super Admin",
  manager: "Manager",
  finance: "Finance",
  user: "User",
};
export const ROLE_INFO: Record<(typeof ROLES)[number], string> = {
  superadmin: "Full control, including users and roles",
  manager: "Runs projects; can see the user list",
  finance: "Handles bills and payments",
  user: "Day-to-day access to project records",
};
