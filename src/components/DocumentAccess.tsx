import { useState } from "react";
import type { User } from "../api";
import type { AccessLevel, DocumentRec } from "../types";

export type AccessValue = { everyone: AccessLevel; grants: Record<string, AccessLevel> };

const RANK: Record<AccessLevel, number> = { none: 0, view: 1, download: 2 };

const LEVEL_TEXT: Record<AccessLevel, string> = {
  none: "No access",
  view: "View only",
  download: "View & download",
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/**
 * Who may open a document. The owner always has full access; `everyone` applies to all other
 * users, and particular people can be given more than that.
 */
export function AccessEditor({
  value,
  onChange,
  users,
  ownerId,
  meId,
}: {
  value: AccessValue;
  onChange: (v: AccessValue) => void;
  users: User[];
  ownerId: string;
  meId: string;
}) {
  const [q, setQ] = useState("");
  const others = users.filter((u) => u.id !== ownerId);
  const owner = users.find((u) => u.id === ownerId);
  const shown = others.filter((u) => `${u.name} ${u.email} ${u.organization ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  const setGrant = (id: string, lvl: AccessLevel | "") => {
    const grants = { ...value.grants };
    if (!lvl) delete grants[id];
    else grants[id] = lvl;
    onChange({ ...value, grants });
  };
  // People can only be given more than everyone else gets.
  const extra = (["view", "download"] as const).filter((l) => RANK[l] > RANK[value.everyone]);

  return (
    <div className="acc">
      <div className="acc-everyone">
        <div>
          <strong>Everyone else</strong>
          <span className="muted small">All other HydroCore users</span>
        </div>
        <div className="acc-levels" role="radiogroup" aria-label="Access for everyone else">
          {(["none", "view", "download"] as const).map((l) => (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={value.everyone === l}
              className={value.everyone === l ? "on" : ""}
              onClick={() => onChange({ everyone: l, grants: value.grants })}
            >
              <LevelIcon level={l} />
              {LEVEL_TEXT[l]}
            </button>
          ))}
        </div>
      </div>

      <div className="acc-people">
        <div className="acc-people-head">
          <strong>Specific people</strong>
          {others.length > 6 && (
            <input className="acc-search" placeholder="Find a person…" value={q} onChange={(e) => setQ(e.target.value)} />
          )}
        </div>
        <ul>
          <li className="acc-person">
            <span className="acc-avatar owner">{initials(owner?.name ?? "?")}</span>
            <span className="acc-who">
              <span className="acc-name">
                {owner?.name ?? "Owner"}
                {ownerId === meId && <span className="muted"> (you)</span>}
              </span>
              <span className="muted small">{owner?.email}</span>
            </span>
            <span className="acc-fixed">Owner · full access</span>
          </li>
          {value.everyone === "download" && (
            <li className="acc-note muted small">Everyone can already view and download. Choose “View only” or “No access” above to limit it.</li>
          )}
          {value.everyone !== "download" &&
            shown.map((u) => {
              const g = value.grants[u.id];
              const current = g && RANK[g] > RANK[value.everyone] ? g : "";
              return (
                <li key={u.id} className={`acc-person ${current ? "granted" : ""}`}>
                  <span className="acc-avatar">{initials(u.name)}</span>
                  <span className="acc-who">
                    <span className="acc-name">
                      {u.name}
                      {u.id === meId && <span className="muted"> (you)</span>}
                    </span>
                    <span className="muted small">{u.email}</span>
                  </span>
                  <select
                    aria-label={`Access for ${u.name}`}
                    value={current}
                    onChange={(e) => setGrant(u.id, e.target.value as AccessLevel | "")}
                  >
                    <option value="">Same as everyone</option>
                    {extra.map((l) => (
                      <option key={l} value={l}>
                        {LEVEL_TEXT[l]}
                      </option>
                    ))}
                  </select>
                </li>
              );
            })}
          {value.everyone !== "download" && !others.length && <li className="acc-note muted small">No other users yet.</li>}
        </ul>
      </div>
    </div>
  );
}

export function LevelIcon({ level }: { level: AccessLevel | "lock" }) {
  const paths: Record<string, string> = {
    none: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM5.6 5.6l12.8 12.8",
    view: "M2.5 12C3.6 8.3 7 5 12 5s8.4 3.3 9.5 7c-1.1 3.7-4.5 7-9.5 7s-8.4-3.3-9.5-7Zm9.5 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
    download: "M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14",
    lock: "M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z",
  };
  return (
    <svg className="lvl-icon" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
      <path d={paths[level]} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Small label on a document card saying who can see it (owner) or what you can do (others). */
export function AccessBadge({ doc, users }: { doc: DocumentRec; users: User[] }) {
  const everyone = doc.everyone ?? "download";
  if (doc.canManage) {
    if (everyone === "download") return null;
    const n = Object.keys(doc.grants ?? {}).length;
    return (
      <span className="acc-badge restricted" title="Only you decide who can see this document">
        <LevelIcon level="lock" />
        {everyone === "view" ? "Others: view only" : "Private"}
        {n > 0 && ` · ${n} ${n === 1 ? "person" : "people"} added`}
      </span>
    );
  }
  const owner = users.find((u) => u.id === doc.createdBy)?.name;
  if (doc.myAccess === "view") {
    return (
      <span className="acc-badge viewonly" title={owner ? `Ask ${owner} for download access` : undefined}>
        <LevelIcon level="view" />
        View only
      </span>
    );
  }
  if (everyone !== "download") {
    return (
      <span className="acc-badge shared" title={owner ? `Shared by ${owner}` : undefined}>
        <LevelIcon level="download" />
        Shared with you
      </span>
    );
  }
  return null;
}
