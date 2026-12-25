import type { KeyboardEvent } from "react";
import type { AmendmentChange } from "../types";
import { fmtDate } from "../utils";

const newChange = (): AmendmentChange => ({
  id: Math.random().toString(36).slice(2, 10),
  item: "",
  status: "To amend",
});

function Summary({ changes }: { changes: AmendmentChange[] }) {
  const done = changes.filter((c) => c.status === "Amended").length;
  return (
    <div className="am-summary">
      <span className="small">
        <strong>{done}</strong> of {changes.length} amended
        {changes.length - done > 0 && <span className="muted"> · {changes.length - done} still to amend</span>}
      </span>
      <span className="checklist-bar">
        <span style={{ width: `${changes.length ? (done / changes.length) * 100 : 0}%` }} />
      </span>
    </div>
  );
}

/** Form control: the list of changes to the existing document, each marked "To amend" or "Amended". */
export function ChangeEditor({ value, onChange }: { value: AmendmentChange[]; onChange: (v: AmendmentChange[]) => void }) {
  const patch = (id: string, p: Partial<AmendmentChange>) =>
    onChange(
      value.map((c) =>
        c.id !== id
          ? c
          : {
              ...c,
              ...p,
              // Ticking "Amended" fills in today's date if none is set yet.
              ...(p.status === "Amended" && !c.amendedOn ? { amendedOn: new Date().toISOString().slice(0, 10) } : {}),
            },
      ),
    );
  const add = () => onChange([...value, newChange()]);
  // Enter in a text box adds the next change instead of saving the whole form.
  const enterAdds = (e: KeyboardEvent) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      add();
    }
  };

  return (
    <div className="am-editor">
      {value.length > 0 && <Summary changes={value} />}
      {!value.length && <p className="muted small">No changes listed yet. Add each change you want made to the existing document.</p>}
      {value.map((c, i) => (
        <div key={c.id} className={`am-row ${c.status === "Amended" ? "am-done" : ""}`}>
          <div className="am-line">
            <span className="am-num">{i + 1}</span>
            <input
              className="am-item"
              placeholder="What is changing (e.g. Installed capacity, Clause 5.2, Project boundary)"
              value={c.item}
              autoFocus={!c.item && i === value.length - 1}
              onChange={(e) => patch(c.id, { item: e.target.value })}
              onKeyDown={enterAdds}
            />
            <select
              aria-label="Status"
              value={c.status}
              onChange={(e) => patch(c.id, { status: e.target.value as AmendmentChange["status"] })}
            >
              <option>To amend</option>
              <option>Amended</option>
            </select>
            <button
              type="button"
              className="btn small ghost am-del"
              title="Remove this change"
              onClick={() => onChange(value.filter((x) => x.id !== c.id))}
            >
              ✕
            </button>
          </div>
          <div className="am-grid">
            <label>
              <span>Existing (now)</span>
              <input value={c.from ?? ""} onChange={(e) => patch(c.id, { from: e.target.value })} onKeyDown={enterAdds} />
            </label>
            <label>
              <span>Change to</span>
              <input value={c.to ?? ""} onChange={(e) => patch(c.id, { to: e.target.value })} onKeyDown={enterAdds} />
            </label>
            <label>
              <span>Amended on</span>
              <input
                type="date"
                value={c.amendedOn ?? ""}
                disabled={c.status !== "Amended"}
                onChange={(e) => patch(c.id, { amendedOn: e.target.value })}
              />
            </label>
            <label>
              <span>Remarks</span>
              <input value={c.remarks ?? ""} onChange={(e) => patch(c.id, { remarks: e.target.value })} onKeyDown={enterAdds} />
            </label>
          </div>
        </div>
      ))}
      <button type="button" className="btn small" onClick={add}>
        + Add change
      </button>
    </div>
  );
}

/** Read-only list shown on the Amendment card. */
export function ChangeList({ changes }: { changes?: AmendmentChange[] }) {
  if (!changes?.length) return null;
  return (
    <div className="am-list">
      <Summary changes={changes} />
      <ul>
        {changes.map((c) => (
          <li key={c.id} className={c.status === "Amended" ? "am-done" : ""}>
            <span className="am-mark" aria-hidden="true">
              {c.status === "Amended" ? "✓" : "○"}
            </span>
            <div>
              <strong>{c.item}</strong>
              {(c.from || c.to) && (
                <div className="small">
                  {c.from || "—"} <span className="muted">→</span> {c.to || "—"}
                </div>
              )}
              <div className="small muted">
                {c.status === "Amended" ? `Amended${c.amendedOn ? ` ${fmtDate(c.amendedOn)}` : ""}` : "To amend"}
                {c.remarks && ` · ${c.remarks}`}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
