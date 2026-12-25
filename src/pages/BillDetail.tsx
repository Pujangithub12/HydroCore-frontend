import { useState } from "react";
import type { Bill, Contractor, Payment } from "../types";
import {
  MAX_PAYMENT_DAYS,
  STATUS_TONE,
  billDueDate,
  fmtDate,
  fmtMoney,
  today,
  typeLabel,
  type BillSummary,
 } from "../utils";
import { confirmDelete } from "../confirm";
import Modal from "../components/Modal";
import RecordForm, { type Field, type Values } from "../components/RecordForm";
import { FileLinks } from "../components/Attachments";
import { Badge, Stat } from "../components/ui";

type Props = {
  bill: Bill;
  contractor?: Contractor;
  payments: Payment[];
  summary: BillSummary;
  onClose: () => void;
  onEditBill: () => void;
  onCertify: (amount: number, date: string, by: string) => Promise<unknown>;
  savePayment: (p: Partial<Payment>, id?: string) => Promise<void>;
  removePayment: (id: string) => Promise<void>;
};

/** One bill: its certification, payment deadline and installment schedule. */
export default function BillDetail({
  bill,
  contractor,
  payments,
  summary: s,
  onClose,
  onEditBill,
  onCertify,
  savePayment,
  removePayment,
}: Props) {
  const [form, setForm] = useState<{ mode: "schedule" | "pay"; rec?: Payment } | null>(null);
  const [certifying, setCertifying] = useState(false);
  const deadline = billDueDate(bill);
  const windowDays = Math.min(Number(bill.paymentDays) || MAX_PAYMENT_DAYS, MAX_PAYMENT_DAYS);
  const sorted = [...payments].sort((a, b) => (a.paidDate || a.dueDate).localeCompare(b.paidDate || b.dueDate));
  const scheduledTotal = payments.filter((p) => p.status === "scheduled").reduce((t, p) => t + Number(p.amount || 0), 0);
  const unscheduled = Math.max(s.balance - scheduledTotal, 0);
  const paidPct = Math.min((s.paid / (s.payable || 1)) * 100, 100);

  const paymentFields: Field[] = [
    { name: "amount", label: "Amount (Rs)", type: "number", min: 0, required: true },
    {
      name: "status",
      label: "Status",
      type: "select",
      required: true,
      options: [
        { value: "scheduled", label: "Scheduled (to be paid)" },
        { value: "paid", label: "Paid" },
      ],
    },
    {
      name: "dueDate",
      label: "Due date",
      type: "date",
      required: true,
      help: `Bill payment deadline: ${fmtDate(deadline)}`,
    },
    { name: "paidDate", label: "Paid on", type: "date", showIf: (v) => v.status === "paid" },
    {
      name: "method",
      label: "Method",
      type: "select",
      options: ["Bank transfer", "Cheque", "Cash", "Adjustment"].map((m) => ({ value: m, label: m })),
      showIf: (v) => v.status === "paid",
    },
    { name: "reference", label: "Cheque / transaction ref.", showIf: (v) => v.status === "paid" },
    { name: "notes", label: "Notes", type: "textarea" },
  ];

  const validatePayment = (v: Values) => {
    if (Number(v.amount) <= 0) return "Amount must be more than zero";
    if (v.status === "scheduled" && String(v.dueDate) > deadline)
      return `Installments must fall within the ${windowDays}-day window (by ${fmtDate(deadline)})`;
    if (v.status === "paid" && !v.paidDate) return "Enter the date it was paid";
    const others = payments.filter((p) => p.id !== form?.rec?.id).reduce((t, p) => t + Number(p.amount || 0), 0);
    if (others + Number(v.amount) > s.payable + 0.5)
      return `Installments would total ${fmtMoney(others + Number(v.amount))}, more than the payable ${fmtMoney(s.payable)}`;
  };

  const newInstallment = (mode: "schedule" | "pay"): Values =>
    mode === "pay"
      ? {
          status: "paid",
          amount: s.next?.amount ?? s.balance,
          dueDate: s.next?.dueDate ?? (today() < deadline ? today() : deadline),
          paidDate: today(),
          method: "Bank transfer",
        }
      : { status: "scheduled", amount: unscheduled, dueDate: deadline };

  return (
    <Modal title={`${bill.billNo} · ${contractor?.name ?? ""}`} onClose={onClose} wide>
      <div className="bill-head">
        <div>
          <div className="badges">
            {bill.certification === "certified" ? (
              <Badge tone="good">Certified bill</Badge>
            ) : (
              <Badge tone="warning">Uncertified bill</Badge>
            )}
            <Badge tone={STATUS_TONE[s.status]}>{s.status}</Badge>
          </div>
          <dl className="kv">
            <dt>Contractor</dt>
            <dd>
              {contractor?.name} ({typeLabel(contractor?.type)})
            </dd>
            <dt>Work period</dt>
            <dd>
              {fmtDate(bill.workStartDate)} → {fmtDate(bill.workEndDate)}
            </dd>
            <dt>Submitted</dt>
            <dd>{fmtDate(bill.billDate)}</dd>
            {bill.certification === "certified" && (
              <>
                <dt>Certified</dt>
                <dd>
                  {fmtDate(bill.certifiedDate)} {bill.certifiedBy && `by ${bill.certifiedBy}`}
                </dd>
              </>
            )}
            <dt>Pay by</dt>
            <dd>
              {fmtDate(deadline)} ({windowDays}-day window){" "}
              {s.status !== "Paid" &&
                (s.daysLeft < 0 ? (
                  <span className="text-critical">{-s.daysLeft} days overdue</span>
                ) : (
                  <span className="muted">{s.daysLeft} days left</span>
                ))}
            </dd>
          </dl>
          {bill.workDescription && <p className="small">{bill.workDescription}</p>}
          {bill.remarks && <p className="small muted">{bill.remarks}</p>}
          <FileLinks ids={bill.attachments} />
        </div>
        <div className="bill-money">
          <Stat label="Claimed" value={fmtMoney(bill.claimedAmount)} />
          <Stat
            label={bill.certification === "certified" ? "Certified (payable)" : "Payable (on claim)"}
            value={fmtMoney(s.payable)}
          />
          <Stat label="Paid" value={fmtMoney(s.paid)} />
          <Stat
            label="Balance"
            value={fmtMoney(s.balance)}
            tone={s.balance > 0 ? (s.status === "Overdue" ? "critical" : "warning") : "good"}
          />
          <div className="paybar" role="img" aria-label={`Paid ${Math.round(paidPct)}%`}>
            <div style={{ width: `${paidPct}%` }} />
          </div>
          <div className="muted small">{Math.round(paidPct)}% paid</div>
        </div>
      </div>

      {bill.certification === "uncertified" && (
        <div className="notice">
          This bill is not certified yet, so amounts are based on the claim.{" "}
          <button className="btn small primary" onClick={() => setCertifying(true)}>
            Mark as certified
          </button>
        </div>
      )}

      <div className="section-head">
        <h3>Installments</h3>
        <div className="page-actions">
          <button className="btn small ghost" onClick={() => setForm({ mode: "schedule" })} disabled={unscheduled <= 0}>
            + Schedule installment
          </button>
          <button className="btn small primary" onClick={() => setForm({ mode: "pay" })} disabled={s.balance <= 0}>
            + Record payment
          </button>
        </div>
      </div>
      {s.balance > 0 && (
        <p className="muted small">
          Next installment: {s.next ? `${fmtMoney(s.next.amount)} due ${fmtDate(s.next.dueDate)}` : "none scheduled"}.
          {unscheduled > 0 && ` ${fmtMoney(unscheduled)} of the balance has no installment yet.`}
        </p>
      )}
      {!sorted.length ? (
        <p className="muted">No installments yet.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th className="num">Amount</th>
                <th>Due</th>
                <th>Status</th>
                <th>Paid on</th>
                <th>Method / ref.</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {sorted.map((p, i) => {
                const late = p.status === "scheduled" && p.dueDate < today();
                return (
                  <tr key={p.id}>
                    <td>{i + 1}</td>
                    <td className="num">{fmtMoney(p.amount)}</td>
                    <td>{fmtDate(p.dueDate)}</td>
                    <td>
                      {p.status === "paid" ? (
                        <Badge tone="good">Paid</Badge>
                      ) : late ? (
                        <Badge tone="critical">Late</Badge>
                      ) : (
                        <Badge tone="info">Scheduled</Badge>
                      )}
                    </td>
                    <td>{fmtDate(p.paidDate)}</td>
                    <td className="small">{[p.method, p.reference].filter(Boolean).join(" · ") || "—"}</td>
                    <td>
                      <div className="row-actions">
                        {p.status === "scheduled" && (
                          <button
                            className="btn small primary"
                            onClick={() =>
                              setForm({
                                mode: "pay",
                                rec: { ...p, status: "paid", paidDate: today(), method: p.method || "Bank transfer" },
                              })
                            }
                          >
                            Mark paid
                          </button>
                        )}
                        <button
                          className="btn small ghost"
                          onClick={() => setForm({ mode: p.status === "paid" ? "pay" : "schedule", rec: p })}
                        >
                          Edit
                        </button>
                        <button
                          className="btn small danger-ghost"
                          onClick={async () => (await confirmDelete("this installment")) && removePayment(p.id)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="form-actions">
        <button className="btn ghost" onClick={onEditBill}>
          Edit bill
        </button>
        <button className="btn primary" onClick={onClose}>
          Done
        </button>
      </div>

      {form && (
        <Modal
          title={form.rec?.id ? "Update installment" : form.mode === "pay" ? "Record payment" : "Schedule installment"}
          onClose={() => setForm(null)}
        >
          <RecordForm
            fields={paymentFields}
            validate={validatePayment}
            initial={form.rec ?? newInstallment(form.mode)}
            onCancel={() => setForm(null)}
            onSubmit={async (v) => {
              await savePayment(v as Partial<Payment>, form.rec?.id);
              setForm(null);
            }}
          />
        </Modal>
      )}

      {certifying && (
        <Modal title="Certify bill" onClose={() => setCertifying(false)}>
          <RecordForm
            fields={[
              { name: "certifiedAmount", label: "Certified amount (Rs)", type: "number", min: 0, required: true },
              { name: "certifiedDate", label: "Certified on", type: "date", required: true },
              { name: "certifiedBy", label: "Certified by (engineer / consultant)" },
            ]}
            initial={{ certifiedAmount: bill.claimedAmount, certifiedDate: today() }}
            validate={(v) =>
              Number(v.certifiedAmount) > Number(bill.claimedAmount) ? "Cannot exceed the claimed amount" : undefined
            }
            submitLabel="Certify"
            onCancel={() => setCertifying(false)}
            onSubmit={async (v) => {
              await onCertify(Number(v.certifiedAmount), String(v.certifiedDate), String(v.certifiedBy ?? ""));
              setCertifying(false);
            }}
          />
        </Modal>
      )}
    </Modal>
  );
}
