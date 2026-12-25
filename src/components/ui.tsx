import type { ReactNode } from "react";
import { daysToExpiry, fmtDate, type Tone } from "../utils";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}


const ICON: Record<Tone, string> = { good: "✓", warning: "!", serious: "!", critical: "✕", neutral: "•", info: "i" };

/** Status chip: always icon + label, never colour alone. */
export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={`badge badge-${tone}`}>
      <span aria-hidden="true" className="badge-icon">
        {ICON[tone]}
      </span>
      {children}
    </span>
  );
}

export function ExpiryBadge({ date }: { date?: string }) {
  const d = daysToExpiry(date);
  if (d == null) return <span className="muted">No expiry</span>;
  if (d < 0) return <Badge tone="critical">Expired {fmtDate(date)}</Badge>;
  if (d <= 90) return <Badge tone="warning">Expires in {d} days</Badge>;
  return <Badge tone="good">Valid till {fmtDate(date)}</Badge>;
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { value: T; label: ReactNode }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          aria-selected={t.value === value}
          className={`tab ${t.value === value ? "active" : ""}`}
          onClick={() => onChange(t.value)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <p>{children}</p>
      {action}
    </div>
  );
}

export function Stat({
  label,
  value,
  sub,
  tone,
  onClick,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: Tone;
  /** Makes the whole tile a button (e.g. to open the related page). */
  onClick?: () => void;
}) {
  const body = (
    <>
      <div className="stat-label">
        {label}
        {onClick && (
          <span className="stat-go" aria-hidden="true">
            →
          </span>
        )}
      </div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </>
  );
  const cls = `stat ${tone ? `stat-${tone}` : ""}`;
  return onClick ? (
    <button type="button" className={`${cls} stat-link`} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** A dashboard card that opens a page when clicked anywhere (links and buttons inside still work). */
export function LinkCard({
  onOpen,
  label,
  className = "",
  children,
}: {
  onOpen: () => void;
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={`card card-link ${className}`}
      role="link"
      tabIndex={0}
      aria-label={label}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("button, a, input, select, textarea")) return;
        onOpen();
      }}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      {children}
    </section>
  );
}

export function RowActions({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
  return (
    <div className="row-actions">
      <button className="btn small ghost" onClick={onEdit}>
        Edit
      </button>
      <button className="btn small danger-ghost" onClick={onDelete}>
        Delete
      </button>
    </div>
  );
}

export function NeedProject() {
  return <Empty>Create or select a project first (top bar).</Empty>;
}
