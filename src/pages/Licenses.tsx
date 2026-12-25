import { useState } from "react";
import { useApp } from "../context";
import { useCollection } from "../useCollection";
import type { AmendmentChange, License, LicenseType, Part } from "../types";
import { ChangeEditor, ChangeList } from "../components/AmendmentChanges";
import { confirmDelete } from "../confirm";
import { fmtDate, LICENSE_STATUSES, PARTS, PART_LABEL } from "../utils";
import Modal from "../components/Modal";
import RecordForm, { type Field } from "../components/RecordForm";
import { DocFiles } from "../components/Attachments";
import { Check, ChevronDown } from "lucide-react";
import { ExpiryBadge, NeedProject, PageHeader, RowActions, Tabs } from "../components/ui";

/** Cards on every tab, plus extra cards on some tabs only (`parts`). */
const TYPES: { type: LicenseType; blurb: string; parts?: Part[] }[] = [
  { type: "PPA", blurb: "Power Purchase Agreement with the off-taker" },
  { type: "Survey License", blurb: "Licence to carry out feasibility / survey studies" },
  { type: "Generation License", blurb: "Licence to construct and operate" },
  { type: "Connection Agreement", blurb: "Grid connection agreement with NEA", parts: ["neb"] },
  { type: "Amendment", blurb: "Amendments to licences issued by DoED", parts: ["doeb"] },
];

/** Labels that differ by document type. */
const LABELS: Record<LicenseType, { number: string; authority: string; issue: string; expiry: string; authShort: string }> = {
  PPA: { number: "Agreement no.", authority: "Counterparty (e.g. NEA)", issue: "Signed date", expiry: "PPA end / validity", authShort: "Counterparty" },
  "Survey License": { number: "Licence no.", authority: "Issuing authority (e.g. DoED)", issue: "Issue date", expiry: "Valid until", authShort: "Authority" },
  "Generation License": { number: "Licence no.", authority: "Issuing authority (e.g. DoED)", issue: "Issue date", expiry: "Valid until", authShort: "Authority" },
  "Connection Agreement": { number: "Agreement no.", authority: "Counterparty (e.g. NEA)", issue: "Signed date", expiry: "Valid until", authShort: "Counterparty" },
  Amendment: { number: "Amendment no.", authority: "Approving authority (e.g. DoED)", issue: "Approved date", expiry: "Valid until", authShort: "Authority" },
};

const AMENDABLE = ["Survey License", "Generation License", "PPA", "Connection Agreement", "Other"];

/** Documents usually needed to apply for a PPA with NEA. */
const PPA_DOCUMENTS = [
  "PPA application letter / form",
  "Company registration certificate",
  "Memorandum & Articles of Association",
  "PAN / VAT registration certificate",
  "Latest tax clearance certificate",
  "Board resolution authorising the PPA",
  "Shareholder details",
  "Survey / Generation licence (DoED)",
  "Approved feasibility study report",
  "IEE / EIA approval",
  "Grid connection agreement / connection study approval",
  "Monthly energy table (contract energy)",
  "Single line diagram",
  "Project location map & general layout",
  "Construction schedule with expected COD",
  "Application fee payment receipt",
];

const fieldsFor = (type: LicenseType): Field[] => [
  {
    name: "status",
    label: "Status",
    type: "select",
    full: true,
    options: LICENSE_STATUSES.map((s) => ({ value: s, label: s })),
  },
  ...(type === "PPA"
    ? ([
        {
          name: "docChecklist",
          label: "Required documents — tick each one that is ready",
          type: "checklist",
          showCount: true,
          options: PPA_DOCUMENTS.map((d) => ({ value: d, label: d })),
          showIf: (v) => v.status === "Documentation",
        },
      ] as Field[])
    : []),
  ...(type === "Amendment"
    ? ([
        {
          name: "amends",
          label: "Amendment to",
          type: "select",
          options: AMENDABLE.map((a) => ({ value: a, label: a })),
        },
        {
          name: "changes",
          label: "Changes to the existing document",
          type: "custom",
          render: (v, set) => <ChangeEditor value={(v as AmendmentChange[]) ?? []} onChange={set} />,
        },
      ] as Field[])
    : []),
  { name: "number", label: LABELS[type].number },
  { name: "authority", label: LABELS[type].authority },
  { name: "applicationDate", label: "Application date", type: "date" },
  { name: "issueDate", label: LABELS[type].issue, type: "date" },
  { name: "expiryDate", label: LABELS[type].expiry, type: "date" },
  ...(type === "PPA"
    ? ([
        { name: "capacityMW", label: "Contracted capacity (MW)", type: "number", min: 0 },
        { name: "tariff", label: "Tariff (wet / dry season)", placeholder: "e.g. Rs 4.80 / Rs 8.40 per kWh" },
      ] as Field[])
    : []),
  ...(type === "Connection Agreement"
    ? ([
        { name: "capacityMW", label: "Connection capacity (MW)", type: "number", min: 0 },
        { name: "connectionPoint", label: "Connection point / substation", placeholder: "e.g. 132 kV Dana substation" },
      ] as Field[])
    : []),
  { name: "notes", label: "Notes / conditions", type: "textarea" },
  {
    name: "attachments",
    label: type === "Amendment" ? "Files (existing document, amended copy, letters)" : "Scanned copy",
    type: "files",
  },
];

export default function Licenses() {
  const { project } = useApp();
  const { rows, create, update, remove, error } = useCollection("licenses", project ? { projectId: project.id } : null);
  const [part, setPart] = useState<Part>("hydropower");
  const [editing, setEditing] = useState<{ type: LicenseType; rec?: License } | null>(null);

  if (!project) return <NeedProject />;

  return (
    <>
      <PageHeader title="Licences & PPA" subtitle={`${project.name} — PPA, Survey Licence and Generation Licence for Hydropower, Transmission Line, NEB and DOEB, plus Connection Agreement (NEB) and Amendments (DOEB)`} />
      <Tabs
        tabs={PARTS.map((p) => ({
          value: p,
          label: `${PART_LABEL[p]} (${rows.filter((r) => r.part === p).length})`,
        }))}
        value={part}
        onChange={setPart}
      />
      {error && <p className="form-error">{error}</p>}
      <div className="license-grid">
        {TYPES.filter((t) => !t.parts || t.parts.includes(part)).map(({ type, blurb }) => {
          const list = rows.filter((r) => r.part === part && r.type === type);
          return (
            <section key={type} className="card">
              <div className="card-head">
                <div>
                  <h3>{type === "PPA" ? "PPA" : type}</h3>
                  <p className="muted small">{blurb}</p>
                </div>
                <button className="btn small primary" onClick={() => setEditing({ type })}>
                  + Add
                </button>
              </div>
              {!list.length && <p className="muted">Not recorded yet.</p>}
              {list.map((l) => (
                <div key={l.id} className="license-item">
                  <div className="license-top">
                    <strong>{l.number || "(no number)"}</strong>
                    <ExpiryBadge date={l.expiryDate} />
                  </div>
                  <dl className="kv">
                    {type === "Amendment" && (
                      <>
                        <dt>Amends</dt>
                        <dd>{l.amends || "—"}</dd>
                      </>
                    )}
                    <dt>{LABELS[type].authShort}</dt>
                    <dd>{l.authority || "—"}</dd>
                    <dt>Status</dt>
                    <dd>{l.status || "—"}</dd>
                    <dt>{LABELS[type].issue.replace(" date", "")}</dt>
                    <dd>{fmtDate(l.issueDate)}</dd>
                    {type === "Connection Agreement" && (
                      <>
                        <dt>Capacity</dt>
                        <dd>{l.capacityMW ? `${l.capacityMW} MW` : "—"}</dd>
                        <dt>Connects at</dt>
                        <dd>{l.connectionPoint || "—"}</dd>
                      </>
                    )}
                    {type === "PPA" && (
                      <>
                        <dt>Capacity</dt>
                        <dd>{l.capacityMW ? `${l.capacityMW} MW` : "—"}</dd>
                        <dt>Tariff</dt>
                        <dd>{l.tariff || "—"}</dd>
                      </>
                    )}
                  </dl>
                  {type === "Amendment" && <ChangeList changes={l.changes} />}
                  {type === "PPA" && l.status === "Documentation" && (
                    <PpaChecklist
                      ready={l.docChecklist ?? []}
                      onChange={(docChecklist) => update(l.id, { docChecklist })}
                    />
                  )}
                  {l.notes && <p className="small muted">{l.notes}</p>}
                  <DocFiles ids={l.attachments} />
                  <RowActions
                    onEdit={() => setEditing({ type, rec: l })}
                    onDelete={async () => (await confirmDelete(`${type} ${l.number ?? ""}`.trim())) && remove(l.id)}
                  />
                </div>
              ))}
            </section>
          );
        })}
      </div>
      {editing && (
        <Modal
          title={`${editing.rec ? "Edit" : "Add"} ${editing.type} — ${PART_LABEL[part]}`}
          onClose={() => setEditing(null)}
          wide={editing.type === "Amendment"}
        >
          <RecordForm
            fields={fieldsFor(editing.type)}
            initial={editing.rec ?? { status: "Documentation" }}
            onCancel={() => setEditing(null)}
            onSubmit={async (v) => {
              const data = { ...(v as Partial<License>), projectId: project.id, part, type: editing.type };
              // Drop change rows that were added but never filled in.
              if (data.changes) data.changes = data.changes.filter((c) => c.item.trim());
              if (editing.rec) await update(editing.rec.id, data);
              else await create(data);
              setEditing(null);
            }}
          />
        </Modal>
      )}
    </>
  );
}

/** PPA required documents on the card: progress, then the list (click a document to tick it). */
function PpaChecklist({ ready, onChange }: { ready: string[]; onChange: (v: string[]) => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState("");
  const done = PPA_DOCUMENTS.filter((d) => ready.includes(d)).length;
  const pct = Math.round((done / PPA_DOCUMENTS.length) * 100);
  const missing = PPA_DOCUMENTS.length - done;
  // Missing documents first, so what still needs doing is at the top.
  const ordered = [...PPA_DOCUMENTS].sort((a, b) => Number(ready.includes(a)) - Number(ready.includes(b)));

  const toggle = async (d: string) => {
    setSaving(d);
    try {
      await onChange(ready.includes(d) ? ready.filter((x) => x !== d) : [...ready, d]);
    } finally {
      setSaving("");
    }
  };

  return (
    <div className={`ppa-docs ${done === PPA_DOCUMENTS.length ? "complete" : ""}`}>
      <button type="button" className="ppa-docs-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="ppa-docs-title">
          <strong>Required documents</strong>
          <span className="small muted">
            {done === PPA_DOCUMENTS.length ? "All documents ready" : `${missing} still to prepare`}
          </span>
        </span>
        <span className="ppa-docs-count">
          {done}/{PPA_DOCUMENTS.length}
        </span>
        <ChevronDown size={16} className={`ppa-docs-chev ${open ? "up" : ""}`} aria-hidden="true" />
      </button>
      <div className="ppa-docs-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${pct}%` }} />
      </div>
      {open && (
        <ul className="ppa-docs-list">
          {ordered.map((d) => {
            const ok = ready.includes(d);
            return (
              <li key={d}>
                <button
                  type="button"
                  className={ok ? "ok" : ""}
                  disabled={saving === d}
                  onClick={() => toggle(d)}
                  title={ok ? "Ready — click to mark as not ready" : "Not ready — click to mark as ready"}
                >
                  <span className="ppa-tick" aria-hidden="true">
                    {ok && <Check size={12} strokeWidth={3} />}
                  </span>
                  <span className="ppa-doc-name">{d}</span>
                  <span className={`ppa-doc-state ${ok ? "ok" : ""}`}>{ok ? "Ready" : "Pending"}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
