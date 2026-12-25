import type { Field } from "./components/RecordForm";
import { CONTRACTOR_TYPES } from "./utils";

/** The fields of the contractor form (Contractors page, and "+ Add contractor" in a running bill). */
export const CONTRACTOR_FIELDS: Field[] = [
  { name: "type", label: "Contractor type", type: "select", required: true, options: CONTRACTOR_TYPES },
  { name: "name", label: "Company name", required: true },
  { name: "contactPerson", label: "Contact person" },
  { name: "phone", label: "Phone", type: "tel" },
  { name: "email", label: "Email", type: "email" },
  { name: "contractNo", label: "Contract / package no." },
  { name: "contractAmount", label: "Contract amount (Rs)", type: "number", min: 0 },
  { name: "agreementDate", label: "Agreement date", type: "date" },
  { name: "startDate", label: "Work start date", type: "date" },
  { name: "startTime", label: "Work start time", type: "time" },
  { name: "completionDate", label: "Scheduled completion", type: "date" },
  {
    name: "status",
    label: "Status",
    type: "select",
    options: ["Mobilizing", "Working", "Suspended", "Completed", "Terminated"].map((s) => ({ value: s, label: s })),
  },
  { name: "scope", label: "Scope of work", type: "textarea" },
  { name: "attachments", label: "Contract documents", type: "files" },
];
