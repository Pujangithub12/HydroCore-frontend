import { useState, type FormEvent, type ReactNode } from "react";
import { AttachmentInput } from "./Attachments";

export type Field = {
  name: string;
  label: string;
  type?: "text" | "number" | "date" | "time" | "select" | "textarea" | "email" | "tel" | "files" | "checklist" | "custom";
  /** Custom only: draws the control; call `onChange` with the new value. */
  render?: (value: unknown, onChange: (value: unknown) => void) => ReactNode;
  options?: { value: string; label: string }[];
  required?: boolean;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: string;
  full?: boolean;
  help?: string;
  /** Select only: text of the empty choice (default "— Select —"). */
  emptyLabel?: string;
  /** Textarea only: Enter saves the form, Shift+Enter adds a new line. */
  enterSubmits?: boolean;
  /** Checklist only: show "n of m ready" with a progress bar above the boxes. */
  showCount?: boolean;
  /** Hide the field unless this returns true for the current values. */
  showIf?: (v: Values) => boolean;
};

export type Values = Record<string, unknown>;

type Props = {
  fields: Field[];
  initial?: object;
  submitLabel?: string;
  onSubmit: (values: Values) => Promise<unknown>;
  onCancel: () => void;
  /** Optional cross-field check; return an error message to block saving. */
  validate?: (v: Values) => string | undefined;
};

export default function RecordForm({ fields, initial = {}, submitLabel = "Save", onSubmit, onCancel, validate }: Props) {
  const [values, setValues] = useState<Values>(() => {
    const v: Values = { ...(initial as Values) };
    for (const f of fields) if ((f.type === "files" || f.type === "checklist") && !Array.isArray(v[f.name])) v[f.name] = [];
    return v;
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const set = (name: string, value: unknown) => setValues((v) => ({ ...v, [name]: value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const out: Values = { ...values };
    for (const f of fields) {
      if (f.type === "number") out[f.name] = out[f.name] === "" || out[f.name] == null ? undefined : Number(out[f.name]);
    }
    const msg = validate?.(out);
    if (msg) return setError(msg);
    setSaving(true);
    setError("");
    try {
      await onSubmit(out);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
      setSaving(false);
    }
  };

  return (
    <form className="record-form" onSubmit={submit}>
      <div className="form-grid">
        {fields
          .filter((f) => !f.showIf || f.showIf(values))
          .map((f) => {
            const id = `f-${f.name}`;
            const v = values[f.name];
            const common = {
              id,
              required: f.required,
              placeholder: f.placeholder,
            };
            let control;
            if (f.type === "custom") {
              control = f.render?.(v, (nv) => set(f.name, nv));
            } else if (f.type === "files") {
              control = <AttachmentInput value={(v as string[]) ?? []} onChange={(ids) => set(f.name, ids)} />;
            } else if (f.type === "checklist") {
              const picked = (v as string[]) ?? [];
              const total = f.options?.length ?? 0;
              const ticked = f.options?.filter((o) => picked.includes(o.value)).length ?? 0;
              control = (
                <div className="checklist" id={id} role="group">
                  {f.showCount && total > 0 && (
                    <div className="checklist-count">
                      <span className="small">
                        <strong>{ticked}</strong> of {total} ready
                      </span>
                      <span className="checklist-bar">
                        <span style={{ width: `${(ticked / total) * 100}%` }} />
                      </span>
                    </div>
                  )}
                  {!f.options?.length && <span className="muted small">Nothing to choose yet.</span>}
                  {f.options?.map((o) => (
                    <label key={o.value}>
                      <input
                        type="checkbox"
                        checked={picked.includes(o.value)}
                        onChange={(e) =>
                          set(f.name, e.target.checked ? [...picked, o.value] : picked.filter((p) => p !== o.value))
                        }
                      />
                      {o.label}
                    </label>
                  ))}
                </div>
              );
            } else if (f.type === "select") {
              control = (
                <select {...common} value={String(v ?? "")} onChange={(e) => set(f.name, e.target.value)}>
                  <option value="">{f.emptyLabel ?? "— Select —"}</option>
                  {f.options?.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              );
            } else if (f.type === "textarea") {
              control = (
                <textarea
                  {...common}
                  rows={3}
                  value={String(v ?? "")}
                  onChange={(e) => set(f.name, e.target.value)}
                  onKeyDown={(e) => {
                    if (f.enterSubmits && e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      e.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
              );
            } else {
              control = (
                <input
                  {...common}
                  type={f.type ?? "text"}
                  min={f.min}
                  max={f.max}
                  step={f.step ?? (f.type === "number" ? "any" : undefined)}
                  value={v == null ? "" : String(v)}
                  onChange={(e) => set(f.name, e.target.value)}
                />
              );
            }
            return (
              <div key={f.name} className={`field ${f.full || f.type === "textarea" || f.type === "files" || f.type === "checklist" || f.type === "custom" ? "full" : ""}`}>
                <label htmlFor={id}>
                  {f.label}
                  {f.required && <span className="req"> *</span>}
                </label>
                {control}
                {(f.help || f.enterSubmits) && (
                  <small className="muted">{f.help ?? "Press Enter to save, Shift + Enter for a new line."}</small>
                )}
              </div>
            );
          })}
      </div>
      {error && <p className="form-error">{error}</p>}
      <div className="form-actions">
        <button type="button" className="btn ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn primary" disabled={saving}>
          {saving ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
