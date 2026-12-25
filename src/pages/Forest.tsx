import { useState } from "react";
import { useApp } from "../context";
import { useCollection } from "../useCollection";
import type { ForestDoc, ForestMovement } from "../types";
import { fmtDate, currentSince, latestMovement } from "../utils";
import { confirmDelete } from "../confirm";
import ForestTracking from "./ForestTracking";
import Modal from "../components/Modal";
import RecordForm, { type Field } from "../components/RecordForm";
import { FileLinks } from "../components/Attachments";
import { Empty, ExpiryBadge, NeedProject, PageHeader, RowActions } from "../components/ui";

const DOC_TYPES = [
  "Forest land use approval",
  "Tree felling permission",
  "Forest clearance (Cabinet / MoFE)",
  "IEE / EIA approval",
  "Compensatory plantation agreement",
  "Land lease agreement",
  "Community forest consent",
  "Other",
];

const FIELDS: Field[] = [
  { name: "title", label: "Title", required: true },
  { name: "docType", label: "Document type", type: "select", options: DOC_TYPES.map((d) => ({ value: d, label: d })) },
  { name: "refNo", label: "Reference / letter no." },
  { name: "authority", label: "Authority (e.g. Division Forest Office)" },
  { name: "area", label: "Forest area (ha)" },
  { name: "treesCount", label: "Trees to be felled", type: "number", min: 0 },
  {
    name: "status",
    label: "Status",
    type: "select",
    options: ["Applied", "Under review", "Approved", "Rejected", "Expired"].map((s) => ({ value: s, label: s })),
  },
  { name: "submittedDate", label: "Submitted on", type: "date" },
  { name: "approvalDate", label: "Approved on", type: "date" },
  { name: "expiryDate", label: "Valid until", type: "date" },
  { name: "notes", label: "Remarks / conditions", type: "textarea" },
  { name: "attachments", label: "Documents", type: "files" },
];

export default function Forest() {
  const { project } = useApp();
  const { rows, create, update, remove, error } = useCollection("forestDocs", project ? { projectId: project.id } : null);
  const [editing, setEditing] = useState<ForestDoc | "new" | null>(null);
  const moves = useCollection("forestMovements", project ? { projectId: project.id } : null);
  const [tracking, setTracking] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [district, setDistrict] = useState("");

  if (!project) return <NeedProject />;
  const movesOf = (id: string) => moves.rows.filter((m) => m.forestDocId === id);
  const where = new Map(rows.map((r) => [r.id, latestMovement(movesOf(r.id))]));
  const districts = [...new Set(moves.rows.map((m) => m.district).filter(Boolean))].sort();
  const trackedDoc = rows.find((r) => r.id === tracking);
  const list = rows
    .filter((r) => !district || where.get(r.id)?.district === district)
    .filter((r) => {
      const at = where.get(r.id);
      return `${r.title} ${r.docType} ${r.refNo} ${r.authority} ${at?.office ?? ""} ${at?.district ?? ""}`
        .toLowerCase()
        .includes(q.toLowerCase());
    })
    .sort((a, b) => (b.submittedDate ?? "").localeCompare(a.submittedDate ?? ""));

  return (
    <>
      <PageHeader
        title="Forest Documents"
        subtitle="Forest land use, tree felling, clearances and environmental approvals"
        actions={
          <>
            <input className="search" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
            {districts.length > 0 && (
              <select className="search" value={district} onChange={(e) => setDistrict(e.target.value)} aria-label="Filter by current district">
                <option value="">All districts</option>
                {districts.map((d) => (
                  <option key={d} value={d}>
                    Now in {d}
                  </option>
                ))}
              </select>
            )}
            <button className="btn primary" onClick={() => setEditing("new")}>
              + Add document
            </button>
          </>
        }
      />
      {(error || moves.error) && <p className="form-error">{error || moves.error}</p>}
      {!list.length ? (
        <Empty>No forest documents recorded.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Title</th>
                <th>Type</th>
                <th>Ref no.</th>
                <th>Authority</th>
                <th>Status</th>
                <th>Currently at</th>
                <th>Approved</th>
                <th>Validity</th>
                <th>Files</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((d) => (
                <tr key={d.id}>
                  <td>
                    <strong>{d.title}</strong>
                    {d.area && <div className="muted small">{d.area} ha{d.treesCount ? ` · ${d.treesCount} trees` : ""}</div>}
                    {d.notes && <div className="muted small clamp">Remarks: {d.notes}</div>}
                  </td>
                  <td>{d.docType || "—"}</td>
                  <td>{d.refNo || "—"}</td>
                  <td>{d.authority || "—"}</td>
                  <td>{d.status || "—"}</td>
                  <td className="where">
                    <WhereCell at={where.get(d.id)} />
                    <button className="link small" onClick={() => setTracking(d.id)}>
                      {where.get(d.id) ? `Track (${movesOf(d.id).length} moves)` : "+ Start tracking"}
                    </button>
                  </td>
                  <td>{fmtDate(d.approvalDate)}</td>
                  <td>
                    <ExpiryBadge date={d.expiryDate} />
                  </td>
                  <td>
                    <FileLinks ids={d.attachments} />
                  </td>
                  <td>
                    <RowActions onEdit={() => setEditing(d)} onDelete={async () => (await confirmDelete(`“${d.title}”`)) && remove(d.id)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {trackedDoc && (
        <Modal title={`Movement log — ${trackedDoc.title}`} onClose={() => setTracking(null)} wide>
          <ForestTracking
            doc={trackedDoc}
            movements={movesOf(trackedDoc.id)}
            save={(data, id) => (id ? moves.update(id, data) : moves.create(data))}
            remove={moves.remove}
          />
        </Modal>
      )}
      {editing && (
        <Modal title={editing === "new" ? "Add forest document" : "Edit forest document"} onClose={() => setEditing(null)}>
          <RecordForm
            fields={FIELDS}
            initial={editing === "new" ? { status: "Applied" } : editing}
            onCancel={() => setEditing(null)}
            onSubmit={async (v) => {
              const data = { ...(v as Partial<ForestDoc>), projectId: project.id };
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

function WhereCell({ at }: { at?: ForestMovement }) {
  if (!at) return <div className="muted">Not tracked</div>;
  return (
    <>
      <div>
        <strong>{at.office}</strong>, {at.district}
      </div>
      <div className="muted small">{currentSince(at)}</div>
      {at.remarks && <div className="muted small clamp">{at.remarks}</div>}
    </>
  );
}
