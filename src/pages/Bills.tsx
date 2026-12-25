import { useMemo, useState } from "react";
import { useApp } from "../context";
import { useCollection } from "../useCollection";
import type { Bill, Certification, Contractor } from "../types";
import { CONTRACTOR_TYPES, MAX_PAYMENT_DAYS, STATUS_TONE, fmtDate, fmtMoney, summarizeBill, today, typeLabel } from "../utils";
import { confirmDelete } from "../confirm";
import Modal from "../components/Modal";
import RecordForm, { type Field, type Values } from "../components/RecordForm";
import { Badge, Empty, NeedProject, PageHeader, RowActions, Stat, Tabs } from "../components/ui";
import BillDetail from "./BillDetail";

const billFields = (contractors: Contractor[]): Field[] => [
  {
    name: "contractorId",
    label: "Contractor",
    type: "select",
    required: true,
    options: contractors.map((c) => ({ value: c.id, label: `${c.name} (${typeLabel(c.type)})` })),
  },
  { name: "billNo", label: "Bill no.", required: true, placeholder: "e.g. RA Bill #04" },
  { name: "billDate", label: "Bill submitted on", type: "date", required: true },
  { name: "workStartDate", label: "Work period: from", type: "date" },
  { name: "workEndDate", label: "Work period: to", type: "date" },
  { name: "claimedAmount", label: "Claimed amount (Rs)", type: "number", min: 0, required: true },
  {
    name: "certification",
    label: "Bill type",
    type: "select",
    required: true,
    options: [
      { value: "uncertified", label: "Uncertified (submitted, not yet verified)" },
      { value: "certified", label: "Certified (verified by engineer)" },
    ],
  },
  {
    name: "certifiedAmount",
    label: "Certified amount (Rs)",
    type: "number",
    min: 0,
    showIf: (v) => v.certification === "certified",
  },
  { name: "certifiedDate", label: "Certified on", type: "date", showIf: (v) => v.certification === "certified" },
  { name: "certifiedBy", label: "Certified by", showIf: (v) => v.certification === "certified" },
  {
    name: "paymentDays",
    label: "Payment period (days)",
    type: "number",
    min: 1,
    max: MAX_PAYMENT_DAYS,
    help: `Running bills must be paid within ${MAX_PAYMENT_DAYS} days of certification (or of submission if uncertified).`,
  },
  { name: "workDescription", label: "Work done / items in this bill", type: "textarea" },
  { name: "remarks", label: "Remarks", type: "textarea" },
  { name: "attachments", label: "Bill copy / measurement book", type: "files" },
];

const validateBill = (v: Values) => {
  const days = Number(v.paymentDays);
  if (v.paymentDays != null && (days < 1 || days > MAX_PAYMENT_DAYS))
    return `Payment period must be 1–${MAX_PAYMENT_DAYS} days`;
  if (v.workStartDate && v.workEndDate && String(v.workEndDate) < String(v.workStartDate))
    return "Work period end is before its start";
  if (v.certification === "certified") {
    if (v.certifiedAmount == null) return "Enter the certified amount";
    if (Number(v.certifiedAmount) > Number(v.claimedAmount)) return "Certified amount cannot exceed the claimed amount";
    if (!v.certifiedDate) return "Enter the certification date";
  }
};

export default function Bills() {
  const { project } = useApp();
  const filter = project ? { projectId: project.id } : null;
  const contractors = useCollection("contractors", filter).rows;
  const bills = useCollection("bills", filter);
  const payments = useCollection("payments", filter);

  const initialContractor = new URLSearchParams(window.location.hash.split("?")[1] ?? "").get("contractor") ?? "";
  const [tab, setTab] = useState<"all" | Certification>("all");
  const [contractorId, setContractorId] = useState(initialContractor);
  const [ctype, setCtype] = useState("");
  const [status, setStatus] = useState("");
  const [editing, setEditing] = useState<Bill | "new" | null>(null);
  const [openBillId, setOpenBillId] = useState<string | null>(null);

  const summaries = useMemo(
    () => new Map(bills.rows.map((b) => [b.id, summarizeBill(b, payments.rows)])),
    [bills.rows, payments.rows],
  );

  if (!project) return <NeedProject />;

  const contractorOf = (id: string) => contractors.find((c) => c.id === id);
  const list = bills.rows
    .filter((b) => tab === "all" || b.certification === tab)
    .filter((b) => !contractorId || b.contractorId === contractorId)
    .filter((b) => !ctype || contractorOf(b.contractorId)?.type === ctype)
    .filter((b) => !status || summaries.get(b.id)?.status === status)
    .sort((a, b) => b.billDate.localeCompare(a.billDate));

  const all = bills.rows.map((b) => summaries.get(b.id)!);
  const certifiedBills = bills.rows.filter((b) => b.certification === "certified");
  const totalClaimed = bills.rows.reduce((s, b) => s + Number(b.claimedAmount || 0), 0);
  const totalCertified = certifiedBills.reduce((s, b) => s + Number(b.certifiedAmount || 0), 0);
  const totalPaid = all.reduce((s, x) => s + x.paid, 0);
  const certifiedOutstanding = certifiedBills.reduce((s, b) => s + summaries.get(b.id)!.balance, 0);
  const overdue = all.filter((x) => x.status === "Overdue").length;
  const dueSoon = all.filter((x) => x.status !== "Paid" && x.daysLeft >= 0 && x.daysLeft <= 7).length;

  const openBill = openBillId ? bills.rows.find((b) => b.id === openBillId) : undefined;

  return (
    <>
      <PageHeader
        title="Running Bills & Payments"
        subtitle={`Certified and uncertified bills, installments and the ${MAX_PAYMENT_DAYS}-day payment window`}
        actions={
          <button
            className="btn primary"
            onClick={() => setEditing("new")}
            disabled={!contractors.length}
            title={contractors.length ? "" : "Add a contractor first"}
          >
            + New bill
          </button>
        }
      />
      {!contractors.length && <p className="notice">Add contractors first. Every bill belongs to a contractor.</p>}
      <div className="stats">
        <Stat label="Total claimed" value={fmtMoney(totalClaimed)} sub={`${bills.rows.length} bills`} />
        <Stat label="Certified" value={fmtMoney(totalCertified)} sub={`${certifiedBills.length} certified bills`} />
        <Stat
          label="Paid"
          value={fmtMoney(totalPaid)}
          sub={`${payments.rows.filter((p) => p.status === "paid").length} installments`}
        />
        <Stat
          label="Certified, still unpaid"
          value={fmtMoney(certifiedOutstanding)}
          tone={certifiedOutstanding > 0 ? "warning" : undefined}
        />
        <Stat
          label="Overdue / due in 7 days"
          value={`${overdue} / ${dueSoon}`}
          tone={overdue ? "critical" : dueSoon ? "warning" : "good"}
        />
      </div>

      <div className="filters">
        <Tabs
          tabs={[
            { value: "all" as const, label: `All (${bills.rows.length})` },
            { value: "certified" as const, label: `Certified (${certifiedBills.length})` },
            { value: "uncertified" as const, label: `Uncertified (${bills.rows.length - certifiedBills.length})` },
          ]}
          value={tab}
          onChange={setTab}
        />
        <select value={ctype} onChange={(e) => setCtype(e.target.value)} aria-label="Contractor type">
          <option value="">All contractor types</option>
          {CONTRACTOR_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <select value={contractorId} onChange={(e) => setContractorId(e.target.value)} aria-label="Contractor">
          <option value="">All contractors</option>
          {contractors.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Payment status">
          <option value="">Any payment status</option>
          {Object.keys(STATUS_TONE).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>

      {bills.error && <p className="form-error">{bills.error}</p>}
      {!list.length ? (
        <Empty>No bills match.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Bill</th>
                <th>Contractor</th>
                <th>Work period</th>
                <th className="num">Claimed / Certified</th>
                <th className="num">Paid</th>
                <th className="num">Balance</th>
                <th>Next installment</th>
                <th>Pay by</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((b) => {
                const s = summaries.get(b.id)!;
                const c = contractorOf(b.contractorId);
                return (
                  <tr key={b.id} className="clickable" onClick={() => setOpenBillId(b.id)}>
                    <td className="nowrap">
                      <strong>{b.billNo}</strong>
                      <div className="muted small">Submitted {fmtDate(b.billDate)}</div>
                      {b.certification === "certified" ? (
                        <Badge tone="good">Certified</Badge>
                      ) : (
                        <Badge tone="warning">Uncertified</Badge>
                      )}
                    </td>
                    <td>
                      {c?.name ?? "—"}
                      <div className="muted small">{typeLabel(c?.type).split(" ")[0]}</div>
                    </td>
                    <td className="small nowrap">
                      {fmtDate(b.workStartDate)} →<br />
                      {fmtDate(b.workEndDate)}
                    </td>
                    <td className="num">
                      {fmtMoney(b.claimedAmount)}
                      <div className="muted small">
                        {b.certification === "certified" ? fmtMoney(b.certifiedAmount) : "not certified"}
                      </div>
                    </td>
                    <td className="num">
                      {fmtMoney(s.paid)}
                      <div className="muted small">
                        {s.installmentsPaid} of {s.installmentsTotal} inst.
                      </div>
                    </td>
                    <td className="num">{fmtMoney(s.balance)}</td>
                    <td className="nowrap">
                      {s.next ? (
                        <>
                          {fmtMoney(s.next.amount)}
                          <div className="muted small">{fmtDate(s.next.dueDate)}</div>
                        </>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td className="nowrap">
                      {fmtDate(s.dueDate)}
                      {s.status !== "Paid" && (
                        <div className="small">
                          {s.daysLeft < 0 ? (
                            <span className="text-critical">{-s.daysLeft} days late</span>
                          ) : (
                            <span className={s.daysLeft <= 7 ? "text-warning" : "muted"}>{s.daysLeft} days left</span>
                          )}
                        </div>
                      )}
                    </td>
                    <td>
                      <Badge tone={STATUS_TONE[s.status]}>{s.status}</Badge>
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <RowActions
                        onEdit={() => setEditing(b)}
                        onDelete={async () =>
                          (await confirmDelete(`bill ${b.billNo} and its payments`)) && bills.remove(b.id).then(payments.reload)
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <Modal title={editing === "new" ? "New running bill" : `Edit ${editing.billNo}`} onClose={() => setEditing(null)}>
          <RecordForm
            fields={billFields(contractors)}
            validate={validateBill}
            initial={
              editing === "new"
                ? { contractorId, billDate: today(), certification: "uncertified", paymentDays: MAX_PAYMENT_DAYS }
                : editing
            }
            onCancel={() => setEditing(null)}
            onSubmit={async (v) => {
              const data = { ...(v as Partial<Bill>), projectId: project.id };
              if (data.certification === "uncertified") {
                data.certifiedAmount = undefined;
                data.certifiedDate = undefined;
                data.certifiedBy = undefined;
              }
              const saved = editing === "new" ? await bills.create(data) : await bills.update(editing.id, data);
              setEditing(null);
              if (editing === "new") setOpenBillId(saved.id);
            }}
          />
        </Modal>
      )}

      {openBill && (
        <BillDetail
          bill={openBill}
          contractor={contractorOf(openBill.contractorId)}
          payments={payments.rows.filter((p) => p.billId === openBill.id)}
          summary={summaries.get(openBill.id)!}
          onClose={() => setOpenBillId(null)}
          onEditBill={() => {
            setOpenBillId(null);
            setEditing(openBill);
          }}
          onCertify={(amount, date, by) =>
            bills.update(openBill.id, {
              certification: "certified",
              certifiedAmount: amount,
              certifiedDate: date,
              certifiedBy: by,
            })
          }
          savePayment={async (p, id) => {
            const data = { ...p, billId: openBill.id, projectId: project.id };
            if (id) await payments.update(id, data);
            else await payments.create(data);
          }}
          removePayment={(id) => payments.remove(id)}
        />
      )}
    </>
  );
}
