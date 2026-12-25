import { useState } from "react";
import { useApp } from "../context";
import { useCollection } from "../useCollection";
import type { Contractor, ContractorType } from "../types";
import { CONTRACTOR_TYPES, daysBetween, fmtDate, fmtMoney, summarizeBill, today, typeLabel } from "../utils";
import { confirmDelete } from "../confirm";
import Modal from "../components/Modal";
import RecordForm from "../components/RecordForm";
import { CONTRACTOR_FIELDS as FIELDS } from "../contractorFields";
import { FileLinks } from "../components/Attachments";
import { Badge, Empty, NeedProject, PageHeader, RowActions, Stat, Tabs } from "../components/ui";

export default function Contractors() {
  const { project, navigate } = useApp();
  const filter = project ? { projectId: project.id } : null;
  const { rows, create, update, remove, error } = useCollection("contractors", filter);
  const bills = useCollection("bills", filter);
  const payments = useCollection("payments", filter).rows;
  const [tab, setTab] = useState<ContractorType | "all">("all");
  const [editing, setEditing] = useState<Contractor | "new" | null>(null);

  if (!project) return <NeedProject />;

  const list = rows.filter((r) => tab === "all" || r.type === tab);
  const money = (c: Contractor) => {
    const mine = bills.rows.filter((b) => b.contractorId === c.id);
    const sums = mine.map((b) => summarizeBill(b, payments));
    return {
      count: mine.length,
      claimed: mine.reduce((s, b) => s + Number(b.claimedAmount || 0), 0),
      certified: mine
        .filter((b) => b.certification === "certified")
        .reduce((s, b) => s + Number(b.certifiedAmount || 0), 0),
      paid: sums.reduce((s, x) => s + x.paid, 0),
      overdue: sums.filter((x) => x.status === "Overdue").length,
    };
  };

  return (
    <>
      <PageHeader
        title="Contractors"
        subtitle="Civil, metal (hydro-mechanical) and electrical contractors: contract dates, start time and billing"
        actions={
          <button className="btn primary" onClick={() => setEditing("new")}>
            + Add contractor
          </button>
        }
      />
      <div className="stats">
        {CONTRACTOR_TYPES.map((t) => {
          const cs = rows.filter((r) => r.type === t.value);
          return (
            <Stat
              key={t.value}
              label={`${t.label} contractors`}
              value={cs.length}
              sub={`Contracts ${fmtMoney(cs.reduce((s, c) => s + Number(c.contractAmount || 0), 0))}`}
            />
          );
        })}
      </div>
      <Tabs
        tabs={[
          { value: "all" as const, label: `All (${rows.length})` },
          ...CONTRACTOR_TYPES.map((t) => ({
            value: t.value,
            label: `${t.label.split(" ")[0]} (${rows.filter((r) => r.type === t.value).length})`,
          })),
        ]}
        value={tab}
        onChange={setTab}
      />
      {error && <p className="form-error">{error}</p>}
      {!list.length ? (
        <Empty>No contractors here yet.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Contractor</th>
                <th>Type</th>
                <th>Contract</th>
                <th>Start (date &amp; time)</th>
                <th>Completion</th>
                <th className="num">Billed / Certified / Paid</th>
                <th>Status</th>
                <th>Docs</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((c) => {
                const m = money(c);
                const remaining = c.completionDate ? daysBetween(today(), c.completionDate) : null;
                return (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.name}</strong>
                      <div className="muted small">
                        {[c.contactPerson, c.phone, c.email].filter(Boolean).join(" · ") || "—"}
                      </div>
                    </td>
                    <td>{typeLabel(c.type)}</td>
                    <td className="nowrap">
                      {c.contractNo || "—"}
                      <div className="muted small">{fmtMoney(c.contractAmount)}</div>
                    </td>
                    <td className="nowrap">
                      {fmtDate(c.startDate)}
                      {c.startTime && <div className="muted small">{c.startTime}</div>}
                    </td>
                    <td className="nowrap">
                      {fmtDate(c.completionDate)}
                      {remaining != null && c.status !== "Completed" && (
                        <div className="small">
                          {remaining < 0 ? (
                            <Badge tone="critical">{-remaining} days late</Badge>
                          ) : (
                            <span className="muted">{remaining} days left</span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="num">
                      {fmtMoney(m.claimed)}
                      <div className="muted small">
                        {fmtMoney(m.certified)} / {fmtMoney(m.paid)}
                      </div>
                      <button className="link small" onClick={() => navigate(`bills?contractor=${c.id}`)}>
                        {m.count} bill{m.count === 1 ? "" : "s"} →
                      </button>
                      {m.overdue > 0 && <Badge tone="critical">{m.overdue} overdue</Badge>}
                    </td>
                    <td>{c.status || "—"}</td>
                    <td>
                      <FileLinks ids={c.attachments} />
                    </td>
                    <td>
                      <RowActions
                        onEdit={() => setEditing(c)}
                        onDelete={async () =>
                          (await confirmDelete(`contractor ${c.name} and all its bills`)) && remove(c.id).then(bills.reload)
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
        <Modal title={editing === "new" ? "Add contractor" : `Edit ${editing.name}`} onClose={() => setEditing(null)}>
          <RecordForm
            fields={FIELDS}
            initial={editing === "new" ? { type: tab === "all" ? "civil" : tab, status: "Mobilizing" } : editing}
            onCancel={() => setEditing(null)}
            onSubmit={async (v) => {
              const data = { ...(v as Partial<Contractor>), projectId: project.id };
              if (editing === "new") await create(data);
              else await update(editing.id, data);
              setEditing(null);
            }}
          />
        </Modal>
      )}
    </>
  );
}
