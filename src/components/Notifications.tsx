import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { records } from "../api";
import { useApp } from "../context";
import type { License } from "../types";
import { daysToExpiry, fmtDate, PART_SHORT } from "../utils";

/** How many days before expiry an alert appears. */
const WARN_DAYS = 30;
/** Reload licences this often while the app is open. */
const REFRESH_MS = 30 * 60 * 1000;

type Alert = { lic: License; days: number; stage: "30" | "7" | "expired"; key: string };

const stageOf = (days: number): Alert["stage"] => (days < 0 ? "expired" : days <= 7 ? "7" : "30");

const loadSet = (k: string) => {
  try {
    return new Set<string>(JSON.parse(localStorage.getItem(k) ?? "[]"));
  } catch {
    return new Set<string>();
  }
};
const saveSet = (k: string, s: Set<string>) => localStorage.setItem(k, JSON.stringify([...s]));

const whenText = (days: number) =>
  days < 0 ? `expired ${-days} day${days === -1 ? "" : "s"} ago` : days === 0 ? "expires today" : `expires in ${days} day${days === 1 ? "" : "s"}`;

/** Bell in the top bar: licences that expire within 30 days (or have expired), across all projects. */
export default function Notifications() {
  const { projects, setProjectId, navigate } = useApp();
  const [licenses, setLicenses] = useState<License[]>([]);
  const [open, setOpen] = useState(false);
  // Alerts the user cleared. Keyed by licence, expiry date and stage, so a later stage
  // (7 days left, then expired) or a new expiry date shows again.
  const [dismissed, setDismissed] = useState(() => loadSet("notify.dismissed"));
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(() =>
    "Notification" in window ? Notification.permission : "unsupported",
  );
  const ref = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    records
      .list("licenses")
      .then(setLicenses)
      .catch(() => {});
  }, []);

  // Load now, every 30 minutes, when the window regains focus, and on every page change
  // (so a licence just edited on the Licences page is picked up).
  useEffect(() => {
    load();
    const t = window.setInterval(load, REFRESH_MS);
    window.addEventListener("focus", load);
    window.addEventListener("hashchange", load);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("focus", load);
      window.removeEventListener("hashchange", load);
    };
  }, [load]);

  const alerts = useMemo<Alert[]>(
    () =>
      licenses
        .map((lic) => ({ lic, days: daysToExpiry(lic.expiryDate) }))
        .filter((a): a is { lic: License; days: number } => a.days != null && a.days <= WARN_DAYS)
        .map(({ lic, days }) => {
          const stage = stageOf(days);
          return { lic, days, stage, key: `${lic.id}|${lic.expiryDate}|${stage}` };
        })
        .sort((a, b) => a.days - b.days),
    [licenses],
  );
  const unread = alerts.filter((a) => !dismissed.has(a.key));

  const projectName = useCallback((id: string) => projects.find((p) => p.id === id)?.name ?? "Unknown project", [projects]);
  const title = (a: Alert) => `${a.lic.type}${a.lic.number ? ` ${a.lic.number}` : ""} (${PART_SHORT[a.lic.part] ?? a.lic.part})`;

  // Desktop pop-up once per alert stage, while HydroCore is open in a tab.
  useEffect(() => {
    if (permission !== "granted") return;
    const shown = loadSet("notify.shown");
    let changed = false;
    for (const a of alerts) {
      if (shown.has(a.key) || dismissed.has(a.key)) continue;
      try {
        new Notification(`Licence ${a.days < 0 ? "expired" : "expiring soon"}: ${title(a)}`, {
          body: `${projectName(a.lic.projectId)} — ${whenText(a.days)} (${fmtDate(a.lic.expiryDate)}).`,
          tag: a.key,
        });
      } catch {
        /* some browsers only allow notifications from a service worker */
      }
      shown.add(a.key);
      changed = true;
    }
    if (changed) saveSet("notify.shown", shown);
  }, [alerts, permission, dismissed, projectName]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const dismiss = (keys: string[]) => {
    const next = new Set(dismissed);
    keys.forEach((k) => next.add(k));
    // Forget keys for alerts that no longer exist, so the list stays small.
    const live = new Set(alerts.map((a) => a.key));
    for (const k of next) if (!live.has(k)) next.delete(k);
    setDismissed(next);
    saveSet("notify.dismissed", next);
  };

  const openLicence = (a: Alert) => {
    setProjectId(a.lic.projectId);
    navigate("licenses");
    setOpen(false);
  };

  const enableDesktop = async () => {
    if (!("Notification" in window)) return;
    setPermission(await Notification.requestPermission());
  };

  return (
    <div className="notify" ref={ref}>
      <button
        className={`icon-btn notify-btn ${unread.length ? "has-unread" : ""}`}
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notifications${unread.length ? ` (${unread.length} new)` : ""}`}
        title="Licence expiry alerts"
      >
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <path
            d="M12 3a6 6 0 0 0-6 6v3.6L4.3 15.4A1 1 0 0 0 5.2 17h13.6a1 1 0 0 0 .9-1.6L18 12.6V9a6 6 0 0 0-6-6Zm-2 15a2 2 0 0 0 4 0"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
        {unread.length > 0 && <span className="notify-count">{unread.length > 9 ? "9+" : unread.length}</span>}
      </button>

      {open && (
        <div className="notify-panel" role="dialog" aria-label="Licence expiry alerts">
          <div className="notify-head">
            <strong>Licence alerts</strong>
            {unread.length > 0 && (
              <button className="btn small ghost" onClick={() => dismiss(unread.map((a) => a.key))}>
                Mark all as read
              </button>
            )}
          </div>
          <p className="muted small notify-sub">Licences, PPAs and agreements expiring within {WARN_DAYS} days, in all projects.</p>

          {!alerts.length && <p className="notify-empty muted">Nothing is expiring in the next {WARN_DAYS} days.</p>}
          <ul className="notify-list">
            {alerts.map((a) => {
              const isNew = !dismissed.has(a.key);
              return (
                <li key={a.key} className={`notify-item ${a.days < 0 ? "is-expired" : a.days <= 7 ? "is-soon" : ""} ${isNew ? "is-new" : ""}`}>
                  <button className="notify-main" onClick={() => openLicence(a)}>
                    <span className="notify-icon" aria-hidden="true">
                      {a.days < 0 ? "!" : "⏱"}
                    </span>
                    <span>
                      <strong>{title(a)}</strong>
                      <span className="small"> — {whenText(a.days)}</span>
                      <span className="small muted notify-meta">
                        {projectName(a.lic.projectId)} · {a.days < 0 ? "Expired" : "Expires"} {fmtDate(a.lic.expiryDate)}
                      </span>
                    </span>
                  </button>
                  {isNew && (
                    <button className="notify-x" title="Mark as read" aria-label="Mark as read" onClick={() => dismiss([a.key])}>
                      ✓
                    </button>
                  )}
                </li>
              );
            })}
          </ul>

          <div className="notify-foot small">
            {permission === "granted" && <span className="muted">Desktop pop-ups are on.</span>}
            {permission === "default" && (
              <button className="btn small" onClick={enableDesktop}>
                Turn on desktop pop-ups
              </button>
            )}
            {permission === "denied" && (
              <span className="muted">Desktop pop-ups are blocked. Allow notifications for this site in your browser settings.</span>
            )}
            {permission === "unsupported" && <span className="muted">This browser cannot show desktop pop-ups.</span>}
          </div>
        </div>
      )}
    </div>
  );
}
