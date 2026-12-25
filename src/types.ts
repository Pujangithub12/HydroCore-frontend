export type ID = string;

export interface Base {
  id: ID;
  createdAt: string;
  updatedAt: string;
  attachments?: ID[];
}

export type ProjectStatus = "Planning" | "Under construction" | "Operational" | "On hold";

export interface Project extends Base {
  name: string;
  capacityMW?: number;
  location?: string;
  river?: string;
  developer?: string;
  startDate?: string;
  codDate?: string;
  status?: ProjectStatus;
  description?: string;
}

export type Part = "hydropower" | "transmission" | "neb" | "doeb";
export type LicenseType = "PPA" | "Survey License" | "Generation License" | "Connection Agreement" | "Amendment";

export interface License extends Base {
  projectId: ID;
  part: Part;
  type: LicenseType;
  number?: string;
  authority?: string;
  applicationDate?: string;
  issueDate?: string;
  expiryDate?: string;
  status?: string;
  capacityMW?: number;
  tariff?: string;
  notes?: string;
  /** PPA: required documents already prepared (see PPA_DOCUMENTS). */
  docChecklist?: string[];
  /** Connection Agreement: substation / point where the project connects to the grid. */
  connectionPoint?: string;
  /** Amendment: which document is being amended. */
  amends?: string;
  /** Amendment: each change to the existing document and whether it is done. */
  changes?: AmendmentChange[];
}

export interface AmendmentChange {
  id: string;
  /** What is being changed, e.g. "Installed capacity" or "Clause 5.2". */
  item: string;
  /** What the existing document says now. */
  from?: string;
  /** What it should say after the amendment. */
  to?: string;
  status: "To amend" | "Amended";
  /** Date the change was approved / made. */
  amendedOn?: string;
  remarks?: string;
}

export interface ForestDoc extends Base {
  projectId: ID;
  title: string;
  docType?: string;
  refNo?: string;
  authority?: string;
  area?: string;
  treesCount?: number;
  submittedDate?: string;
  approvalDate?: string;
  expiryDate?: string;
  status?: string;
  notes?: string;
}

/** One step in a forest document's journey between offices. */
export interface ForestMovement extends Base {
  projectId: ID;
  forestDocId: ID;
  movedDate: string;
  district: string;
  office: string;
  receivedDate?: string;
  remarks?: string;
}

export type ContractorType = "civil" | "metal" | "electric";

export interface Contractor extends Base {
  projectId: ID;
  type: ContractorType;
  name: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  contractNo?: string;
  contractAmount?: number;
  agreementDate?: string;
  startDate?: string;
  startTime?: string;
  completionDate?: string;
  scope?: string;
  status?: string;
}

export type Certification = "certified" | "uncertified";

export interface Bill extends Base {
  projectId: ID;
  contractorId: ID;
  billNo: string;
  billDate: string;
  workStartDate?: string;
  workEndDate?: string;
  workDescription?: string;
  claimedAmount: number;
  certification: Certification;
  certifiedAmount?: number;
  certifiedDate?: string;
  certifiedBy?: string;
  paymentDays?: number;
  remarks?: string;
}

export interface Payment extends Base {
  projectId: ID;
  billId: ID;
  amount: number;
  dueDate: string;
  status: "scheduled" | "paid";
  paidDate?: string;
  method?: string;
  reference?: string;
  notes?: string;
}

export type TaskCategory = "civil" | "metal" | "electric" | "transmission" | "other";

export interface Task extends Base {
  projectId: ID;
  name: string;
  category: TaskCategory;
  contractorId?: ID;
  startDate: string;
  endDate: string;
  progress: number;
  notes?: string;
  /** Parent task (makes the parent a summary/group row). */
  parentId?: ID;
  /** Position among siblings. */
  order?: number;
  kind?: "task" | "milestone";
  /** Finish-to-start predecessors. */
  dependencies?: ID[];
  baselineStart?: string;
  baselineEnd?: string;
}

export interface DocumentRec extends Base {
  projectId: ID;
  category: "legal" | "design";
  title: string;
  docType?: string;
  refNo?: string;
  revision?: string;
  date?: string;
  notes?: string;
  /** User who uploaded it: always has full access and decides who else may see it. */
  createdBy?: ID;
  /** Access for every other user (default "download"). */
  everyone?: AccessLevel;
  /** Extra access for particular users, above `everyone`. */
  grants?: Record<ID, AccessLevel>;
  /** Sent by the server, never stored: what the signed-in user may do. */
  myAccess?: AccessLevel;
  canManage?: boolean;
  canEdit?: boolean;
}

export type AccessLevel = "none" | "view" | "download";

export interface FileMeta {
  id: ID;
  name: string;
  size: number;
  mime: string;
  createdAt: string;
}

/** One row of a running bill: a heading (group) or a measured work item. */
export interface BillItem {
  id: string;
  kind: "group" | "item";
  /** Item number, e.g. "G", "E1", "CW2". */
  code: string;
  description: string;
  unit?: string;
  /** Quantity and rate as per the BOQ. */
  boqQty?: number;
  rate?: number;
  /** Quantity claimed in earlier bills. */
  prevQty?: number;
  /** Quantity certified in this bill (the BOQ's "This Bill"). */
  thisQty?: number;
  /** Quantity the contractor claimed in this bill; blank means the same as certified. Claimed − certified is uncertified. */
  claimedQty?: number;
  /** Free-text remarks, written by hand. */
  remarks?: string;
}

/** One line of the Measurements sheet. Area and quantity are worked out from the dimensions but can be typed over. */
export interface MeasureRow {
  id: string;
  /** S.N., e.g. "1" or "1.2". */
  no: string;
  description: string;
  unit?: string;
  length?: number;
  breadth?: number;
  height?: number;
  area?: number;
  qty?: number;
  remarks?: string;
}

/** A main point (1, 2, ...) with its sub points (1.1, 1.2, ...); its quantity is the total of the sub points. */
export interface MeasureMain extends MeasureRow {
  subs: MeasureRow[];
}

/** A running (RA) bill: the "Abstract of Cost" table plus its header details. */
export interface RunningBill extends Base {
  projectId: ID;
  /** IPC number (interim payment certificate): 1 for IPC : 01, 2 for IPC : 02, ... */
  ipcNo: number;
  /** Display name, e.g. "IPC : 02". Empty means use the default from ipcNo. */
  name?: string;
  billDate?: string;
  /** Billing month as written on the printouts, e.g. "Magh 2080". */
  month?: string;
  contractorId?: ID;
  employer?: string;
  contractorName?: string;
  panNo?: string;
  natureOfWork?: string;
  workAmount?: number;
  /** Percent of the BOQ total added for plumbing / electrical (default 3). */
  plumbingPct?: number;
  electricalPct?: number;
  vatPct?: number;
  /** Contract details shown on the invoice. */
  contractNo?: string;
  consultant?: string;
  agreementDate?: string;
  completionDate?: string;
  /** Provisional sum for site-specific changes (contract amount only). */
  provisionalSum?: number;
  /** Deductions, as a percent of the total amount without VAT. */
  incomeTaxPct?: number;
  retentionPct?: number;
  advancePct?: number;
  items: BillItem[];
  /** The Measurements sheet of this bill. It stands on its own: nothing in it comes from the BOQ. */
  measurements?: MeasureMain[];
}

/** One material on a daily inventory sheet (the "Materials Inventory, Daily Consumption & Stock Control" table). */
export interface InventoryLine {
  id: ID;
  material: string;
  unit?: string;
  openingStock?: number;
  receivedToday?: number;
  usedAtSite?: number;
  /** Min. reorder level: at or below it the stock is LOW STOCK. */
  reorderLevel?: number;
  /** Monthly cumulative used, as typed. Blank means worked out from the earlier sheets of the month. */
  monthlyCumUsed?: number;
}

/** A daily materials inventory sheet of a project (one per date). */
export interface InventorySheet extends Base {
  projectId: ID;
  /** Set on the sheets of the Construction Activities page (headworks, penstock, powerhouse); not set on the Inventory page's own sheets. */
  section?: string;
  date: string;
  reportNo?: string;
  /** Work location / component, e.g. "Headworks – Central Store". */
  location?: string;
  contractorId?: ID;
  contractorName?: string;
  shift?: string;
  weather?: string;
  preparedBy?: string;
  checkedBy?: string;
  /** Client / consultant. */
  client?: string;
  lines: InventoryLine[];
}

/** A material in a project's list, so every inventory sheet uses the same names. */
export interface Material extends Base {
  projectId: ID;
  name: string;
  unit?: string;
}

/** One BOQ item of a structure with the quantity done on each day of the month. */
export interface WorksItem {
  /** Kept from month to month, so the earlier months' quantities can be added up. */
  id: ID;
  itemNo?: string;
  description: string;
  unit?: string;
  /** Contract (BOQ) quantity. */
  qty?: number;
  /** Contract rate, NRs. */
  rate?: number;
  /** Quantity executed by day of the month: "1" … "31". */
  days: Record<string, number>;
  status?: string;
}

/** A month's BOQ and daily physical progress log of one structure (Construction Activities page: Weir, Desander, Gravel Trap). */
export interface WorksSheet extends Base {
  projectId: ID;
  /** construction | penstock | powerhouse */
  section: string;
  /** weir | desander | gravelTrap */
  structure: string;
  /** YYYY-MM */
  month: string;
  contractorId?: ID;
  contractorName?: string;
  preparedBy?: string;
  checkedBy?: string;
  client?: string;
  items: WorksItem[];
}

/** One trade on a daily manpower sheet. */
export interface ManpowerLine {
  id: ID;
  category: string;
  persons?: number;
  shiftHrs?: number;
  /** Previous cumulative man-hours as typed; blank means taken from the day before. */
  prevCumHrs?: number;
  keyPersonnel?: string;
  remarks?: string;
}

/** A daily "Manpower Deployment & Cumulative Man-Hours Log" of one area (Headworks, Penstock, Powerhouse) of the Construction Activities page. */
/** The report details at the top of a daily site record (manpower, equipment). */
export interface DailyHeader {
  projectId: ID;
  /** headworks | penstock | powerhouse */
  section: string;
  date: string;
  reportNo?: string;
  location?: string;
  contractorId?: ID;
  contractorName?: string;
  shift?: string;
  weather?: string;
  preparedBy?: string;
  checkedBy?: string;
  client?: string;
}

export interface ManpowerSheet extends Base, DailyHeader {
  lines: ManpowerLine[];
}

/** One plant / machine on a daily equipment sheet. */
export interface EquipmentLine {
  id: ID;
  equipment: string;
  qty?: number;
  workingHrs?: number;
  /** Idle / down hours today. */
  idleHrs?: number;
  /** Working | Idle | Breakdown | Under Maintenance */
  condition?: string;
  /** Previous cumulative working hours as typed; blank means taken from the day before. */
  prevCumHrs?: number;
}

/** A daily "Plant, Machinery & Equipment Utilization Log" of one area of the Construction Activities page. */
export interface EquipmentSheet extends Base, DailyHeader {
  lines: EquipmentLine[];
}

export interface CollectionMap {
  projects: Project;
  licenses: License;
  forestDocs: ForestDoc;
  forestMovements: ForestMovement;
  contractors: Contractor;
  bills: Bill;
  runningBills: RunningBill;
  payments: Payment;
  tasks: Task;
  documents: DocumentRec;
  inventory: InventorySheet;
  materials: Material;
  worksProgress: WorksSheet;
  manpower: ManpowerSheet;
  equipment: EquipmentSheet;
}
export type CollectionName = keyof CollectionMap;