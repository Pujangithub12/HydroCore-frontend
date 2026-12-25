import { useEffect, useRef, useSyncExternalStore } from "react";
import { AlertTriangle, HelpCircle } from "lucide-react";
import { answerConfirm, currentConfirm, subscribeConfirm } from "../confirm";

/** Shows the confirmation asked for with askConfirm(). Mount once, near the root of the app. */
export default function ConfirmDialog() {
  const req = useSyncExternalStore(subscribeConfirm, currentConfirm);
  const okRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!req) return;
    const before = document.activeElement as HTMLElement | null;
    // Destructive actions start on Cancel, so a stray Enter does not delete anything.
    (req.danger ? cancelRef : okRef).current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        answerConfirm(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      before?.focus?.();
    };
  }, [req]);

  if (!req) return null;
  const Icon = req.danger ? AlertTriangle : HelpCircle;

  return (
    <div className="modal-backdrop confirm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && answerConfirm(false)}>
      <div
        className={`confirm ${req.danger ? "danger" : ""}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`confirm-t-${req.id}`}
        aria-describedby={req.message ? `confirm-m-${req.id}` : undefined}
      >
        <div className="confirm-icon" aria-hidden>
          <Icon size={22} />
        </div>
        <div className="confirm-text">
          <h2 id={`confirm-t-${req.id}`}>{req.title}</h2>
          {req.message && <p id={`confirm-m-${req.id}`}>{req.message}</p>}
        </div>
        <div className="confirm-actions">
          <button ref={cancelRef} className="btn ghost" onClick={() => answerConfirm(false)}>
            {req.cancelLabel ?? "Cancel"}
          </button>
          <button ref={okRef} className={`btn ${req.danger ? "danger" : "primary"}`} onClick={() => answerConfirm(true)}>
            {req.confirmLabel ?? (req.danger ? "Delete" : "Confirm")}
          </button>
        </div>
      </div>
    </div>
  );
}
