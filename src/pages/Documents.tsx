import { useEffect, useState } from "react";
import { listUsers, type User } from "../api";
import { useApp } from "../context";
import { useCollection } from "../useCollection";
import type { DocumentRec } from "../types";
import { fmtDate } from "../utils";
import { confirmDelete } from "../confirm";
import Modal from "../components/Modal";
import RecordForm, { type Field } from "../components/RecordForm";
import { DocFiles } from "../components/Attachments";
import { AccessBadge, AccessEditor, type AccessValue } from "../components/DocumentAccess";
import { Empty, NeedProject, PageHeader, Tabs } from "../components/ui";

type Cat = DocumentRec["category"];

const TYPES: Record<Cat, string[]> = {
  legal: [
    "Company registration",
    "Agreement / contract",
    "Land ownership / lease",
    "Government approval / permit",
    "Loan / financing agreement",
    "Insurance",
    "Court / dispute",
    "Board minute",
    "Other",
  ],
  design: [
    "Feasibility study",
    "Detailed project report (DPR)",
    "Headworks drawing",
    "Waterways / tunnel drawing",
    "Penstock drawing",
    "Powerhouse drawing",
    "Electro-mechanical drawing",
    "Transmission line drawing",
    "Structural calculation",
    "Other",
  ],
};

const accessOf = (d?: DocumentRec): AccessValue => ({ everyone: d?.everyone ?? "download", grants: d?.grants ?? {} });

const fieldsFor = (cat: Cat, access?: { users: User[]; ownerId: string; meId: string }): Field[] => [
  { name: "title", label: "Title", required: true },
  { name: "docType", label: "Type", type: "select", options: TYPES[cat].map((t) => ({ value: t, label: t })) },
  { name: "refNo", label: cat === "design" ? "Drawing no." : "Reference no." },
  ...(cat === "design" ? ([{ name: "revision", label: "Revision", placeholder: "e.g. R2" }] as Field[]) : []),
  { name: "date", label: "Date", type: "date" },
  { name: "notes", label: "Notes", type: "textarea" },
  { name: "attachments", label: cat === "design" ? "Design files (PDF, DWG, images…)" : "Scanned documents", type: "files" },
  ...(access
    ? ([
        {
          name: "access",
          label: "Who can view or download",
          type: "custom",
          render: (v, set) => <AccessEditor value={v as AccessValue} onChange={set} {...access} />,
        },
      ] as Field[])
    : []),
];

export default function Documents() {
  const { project, user } = useApp();
  const { rows, create, update, remove, error } = useCollection("documents", project ? { projectId: project.id } : null);
  const [cat, setCat] = useState<Cat>("legal");
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<DocumentRec | "new" | null>(null);
  const [sharing, setSharing] = useState<DocumentRec | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    listUsers()
      .then(setUsers)
      .catch(() => {});
  }, []);

  if (!project) return <NeedProject />;

  const list = rows
    .filter((d) => d.category === cat && (!type || d.docType === type))
    .filter((d) => `${d.title} ${d.refNo} ${d.notes} ${d.docType}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));

  return (
    <>
      <PageHeader
        title="Legal & Design Documents"
        subtitle="Upload and find legal papers and design copies"
        actions={
          <>
            <input className="search" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn primary" onClick={() => setEditing("new")}>
              + Upload {cat === "legal" ? "legal document" : "design copy"}
            </button>
          </>
        }
      />
      <div className="filters">
        <Tabs
          tabs={[
            { value: "legal" as const, label: `Legal (${rows.filter((r) => r.category === "legal").length})` },
            { value: "design" as const, label: `Design (${rows.filter((r) => r.category === "design").length})` },
          ]}
          value={cat}
          onChange={(c) => {
            setCat(c);
            setType("");
          }}
        />
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Document type">
          <option value="">All types</option>
          {TYPES[cat].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </div>
      {(error || actionError) && <p className="form-error">{error || actionError}</p>}
      {!list.length ? (
        <Empty>No {cat} documents yet.</Empty>
      ) : (
        <div className="card-grid">
          {list.map((d) => (
            <div key={d.id} className="card doc-card">
              <div className="doc-card-top">
                <div className="doc-type">{d.docType || (cat === "legal" ? "Legal" : "Design")}</div>
                <AccessBadge doc={d} users={users} />
              </div>
              <h3>{d.title}</h3>
              <div className="muted small">
                {[d.refNo, d.revision && `Rev ${d.revision}`, d.date && fmtDate(d.date)].filter(Boolean).join(" · ") ||
                  "—"}
              </div>
              {d.notes && <p className="small">{d.notes}</p>}
              <DocFiles ids={d.attachments} canDownload={d.myAccess !== "view"} />
              <div className="card-foot">
                {!d.canManage && d.createdBy && (
                  <span className="muted small doc-owner">
                    Uploaded by {users.find((u) => u.id === d.createdBy)?.name ?? "another user"}
                  </span>
                )}
                <div className="row-actions">
                  {d.canManage && (
                    <button className="btn small ghost" onClick={() => setSharing(d)}>
                      Access
                    </button>
                  )}
                  {d.canEdit && (
                    <>
                      <button className="btn small ghost" onClick={() => setEditing(d)}>
                        Edit
                      </button>
                      <button
                        className="btn small danger-ghost"
                        onClick={async () => {
                          if (!(await confirmDelete(`“${d.title}”`))) return;
                          setActionError("");
                          await remove(d.id).catch((e: Error) => setActionError(e.message));
                        }}
                      >
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {editing && (
        <Modal
          title={`${editing === "new" ? "Upload" : "Edit"} ${cat === "legal" ? "legal document" : "design copy"}`}
          onClose={() => setEditing(null)}
        >
          <RecordForm
            fields={fieldsFor(
              cat,
              editing === "new" || editing.canManage
                ? { users, ownerId: editing === "new" ? user.id : (editing.createdBy ?? user.id), meId: user.id }
                : undefined,
            )}
            initial={editing === "new" ? { access: accessOf() } : { ...editing, access: accessOf(editing) }}
            onCancel={() => setEditing(null)}
            onSubmit={async (v) => {
              const { access, ...rest } = v as Partial<DocumentRec> & { access?: AccessValue };
              const data: Partial<DocumentRec> = { ...rest, projectId: project.id, category: cat };
              if (access) Object.assign(data, access);
              else {
                delete data.everyone;
                delete data.grants;
              }
              if (editing === "new") await create(data);
              else await update(editing.id, data);
              setEditing(null);
            }}
          />
        </Modal>
      )}
      {sharing && (
        <Modal title={`Who can access “${sharing.title}”`} onClose={() => setSharing(null)}>
          <RecordForm
            fields={[
              {
                name: "access",
                label: "Access",
                type: "custom",
                render: (v, set) => (
                  <AccessEditor
                    value={v as AccessValue}
                    onChange={set}
                    users={users}
                    ownerId={sharing.createdBy ?? user.id}
                    meId={user.id}
                  />
                ),
              },
            ]}
            initial={{ access: accessOf(sharing) }}
            submitLabel="Save access"
            onCancel={() => setSharing(null)}
            onSubmit={async (v) => {
              await update(sharing.id, { ...(v.access as AccessValue) });
              setSharing(null);
            }}
          />
        </Modal>
      )}
    </>
  );
}
