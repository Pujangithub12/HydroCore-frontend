import { useState } from "react";
import type { ForestDoc, ForestMovement } from "../types";
import { confirmDelete } from "../confirm";
import { currentSince, fmtDate, latestMovement, sortMovements, stayDays, today } from "../utils";
import RecordForm, { type Field } from "../components/RecordForm";
import { RowActions } from "../components/ui";

const FIELDS: Field[] = [
  { name: "movedDate", label: "Date", type: "date", required: true },
  { name: "receivedDate", label: "Received by office on", type: "date" },
  { name: "district", label: "District", required: true, placeholder: "e.g. Sindhupalchok" },
  { name: "office", label: "Office", required: true, placeholder: "e.g. Division Forest Office" },
  { name: "remarks", label: "Remarks", type: "textarea", full: true, enterSubmits: true },
];

type Props = {
  doc: ForestDoc;
  movements: ForestMovement[];
  save: (data: Partial<ForestMovement>, id?: string) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
};

/** Where a forest document has travelled, newest first, with a form to log the next move. */
export default function ForestTracking({ doc, movements, save, remove }: Props) {
  const [editing, setEditing] = useState<ForestMovement | "new" | null>(movements.length ? null : "new");
  const list = sortMovements(movements).reverse();
  const current = latestMovement(movements);

  if (editing) {
    const last = list[0];
    return (
      <>
        <h3 className="track-form-title">{editing === "new" ? "Log a movement" : "Edit movement"}</h3>
        <RecordForm
          fields={FIELDS}
          initial={editing === "new" ? { movedDate: today(), district: last?.district } : editing}
          submitLabel={editing === "new" ? "Add to log" : "Save"}
          validate={(v) =>
            v.receivedDate && v.movedDate && String(v.receivedDate) < String(v.movedDate)
              ? "Received date cannot be before the date."
              : undefined
          }
          onCancel={() => setEditing(null)}
          onSubmit={async (v) => {
            const { movedDate, receivedDate, district, office, remarks } = v as Partial<ForestMovement>;
            await save(
              { movedDate, receivedDate, district, office, remarks, forestDocId: doc.id, projectId: doc.projectId },
              editing === "new" ? undefined : editing.id,
            );
            setEditing(null);
          }}
        />
      </>
    );
  }

  return (
    <>
      <div className="track-head">
        <div>
          {current ? (
            <>
              <div className="muted small">Currently at</div>
              <strong>{current.office}</strong>, {current.district}
              <div className="muted small">{currentSince(current)}</div>
            </>
          ) : (
            <span className="muted">No movements logged yet.</span>
          )}
        </div>
        <button className="btn primary" onClick={() => setEditing("new")}>
          + Log movement
        </button>
      </div>

      {list.length > 0 && (
        <ol className="timeline">
          {list.map((m, i) => (
            <li key={m.id} className={i === 0 ? "current" : ""}>
              <div className="timeline-top">
                <span className="nowrap">{fmtDate(m.movedDate)}</span>
                <strong>
                  {m.office}, {m.district}
                </strong>
              </div>
              <dl className="kv">
                <dt>Received</dt>
                <dd>{m.receivedDate ? fmtDate(m.receivedDate) : <span className="muted">Not yet</span>}</dd>
                <dt>Days here</dt>
                <dd>{stayDays(m, list[i - 1])} days</dd>
              </dl>
              {m.remarks && <p className="remarks">{m.remarks}</p>}
              <RowActions
                onEdit={() => setEditing(m)}
                onDelete={async () => (await confirmDelete(`movement to ${m.office}`)) && remove(m.id)}
              />
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
