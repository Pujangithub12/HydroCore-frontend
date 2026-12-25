import { useEffect, useRef, useState } from "react";
import { files } from "../api";
import type { FileMeta } from "../types";
import { fmtSize } from "../utils";

/** Shows a record's files as links. */
export function FileLinks({ ids }: { ids?: string[] }) {
  const [list, setList] = useState<FileMeta[]>([]);
  const key = (ids ?? []).join(",");
  useEffect(() => {
    let cancelled = false;
    files
      .meta(key ? key.split(",") : [])
      .then((m) => !cancelled && setList(m))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [key]);

  if (!key) return <span className="muted nowrap">No files</span>;
  return (
    <ul className="file-links">
      {list.map((f) => (
        <li key={f.id}>
          <a href={files.url(f.id)} target="_blank" rel="noreferrer" title={`${f.name} · ${fmtSize(f.size)}`}>
            📄 {f.name}
          </a>
          <a className="dl" href={files.url(f.id, true)} aria-label={`Download ${f.name}`}>
            ⬇
          </a>
        </li>
      ))}
    </ul>
  );
}

const EXT_COLOR: Record<string, string> = {
  pdf: "#c2302f",
  dwg: "#257de0",
  dxf: "#257de0",
  doc: "#2370cd",
  docx: "#2370cd",
  xls: "#0a8a1f",
  xlsx: "#0a8a1f",
  csv: "#0a8a1f",
  jpg: "#6a4ce2",
  jpeg: "#6a4ce2",
  png: "#6a4ce2",
  tif: "#6a4ce2",
  tiff: "#6a4ce2",
  zip: "#5c6470",
};

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
    <path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const EYE = "M2.5 12C3.6 8.3 7 5 12 5s8.4 3.3 9.5 7c-1.1 3.7-4.5 7-9.5 7s-8.4-3.3-9.5-7Zm9.5 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z";
const DOWN = "M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14";
const LOCK = "M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z";

/** A document's files, each with a file-type tag and View / Download buttons. */
export function DocFiles({ ids, canDownload = true }: { ids?: string[]; canDownload?: boolean }) {
  const [list, setList] = useState<FileMeta[]>([]);
  const key = (ids ?? []).join(",");
  useEffect(() => {
    let cancelled = false;
    files
      .meta(key ? key.split(",") : [])
      .then((m) => !cancelled && setList(m))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [key]);

  if (!key) return <p className="muted small doc-nofiles">No files attached</p>;
  return (
    <ul className="doc-files">
      {list.map((f) => {
        const ext = (f.name.split(".").pop() ?? "").toLowerCase();
        const tag = ext && ext !== f.name.toLowerCase() ? ext.slice(0, 4).toUpperCase() : "FILE";
        return (
          <li key={f.id} className="doc-file">
            <span className="doc-ext" style={{ background: EXT_COLOR[ext] ?? "#5c6470" }}>
              {tag}
            </span>
            <a className="doc-file-name" href={files.url(f.id)} target="_blank" rel="noreferrer" title={f.name}>
              {f.name}
              <span className="muted small">{fmtSize(f.size)}</span>
            </a>
            <span className="doc-file-actions">
              <a className="doc-btn" href={files.url(f.id)} target="_blank" rel="noreferrer" title={`Open ${f.name}`}>
                <Icon d={EYE} />
                View
              </a>
              {canDownload ? (
                <a className="doc-btn primary" href={files.url(f.id, true)} title={`Download ${f.name}`}>
                  <Icon d={DOWN} />
                  Download
                </a>
              ) : (
                <span className="doc-btn locked" title="You can view this file but not download it. Ask the owner for download access.">
                  <Icon d={LOCK} />
                  View only
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Edit a list of attachment ids: upload new files, remove existing. */
export function AttachmentInput({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const [meta, setMeta] = useState<FileMeta[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const initial = useRef(value);

  useEffect(() => {
    files
      .meta(initial.current)
      .then(setMeta)
      .catch(() => {});
  }, []);

  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    setError("");
    try {
      const uploaded: FileMeta[] = [];
      for (const f of Array.from(list)) uploaded.push(await files.upload(f));
      setMeta((m) => [...m, ...uploaded]);
      onChange([...value, ...uploaded.map((u) => u.id)]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div>
      <div
        className={`dropzone ${dragging ? "dragging" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          upload(e.dataTransfer.files);
        }}
        onClick={() => input.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === "Enter" && input.current?.click()}
      >
        {busy ? "Uploading…" : "Drop files here or click to upload (PDF, DWG, images, Word, Excel…)"}
        <input ref={input} type="file" multiple hidden onChange={(e) => upload(e.target.files)} />
      </div>
      {error && <p className="form-error">{error}</p>}
      {value.length > 0 && (
        <ul className="file-chips">
          {value.map((id) => {
            const f = meta.find((m) => m.id === id);
            return (
              <li key={id}>
                <a href={files.url(id)} target="_blank" rel="noreferrer">
                  📄 {f?.name ?? "file"}
                </a>
                {f && <span className="muted"> {fmtSize(f.size)}</span>}
                <button
                  type="button"
                  className="icon-btn small"
                  aria-label="Remove file"
                  onClick={() => onChange(value.filter((v) => v !== id))}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
