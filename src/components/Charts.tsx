import { useState, type ReactNode, type MouseEvent } from "react";
import type { Task } from "../types";
import { CATEGORY_COLOR, TASK_CATEGORIES, daysBetween, fmtDate, parseDate, plannedPct, toISO, today } from "../utils";

// ---------------------------------------------------------------- tooltip
type Tip = { x: number; y: number; content: ReactNode } | null;

function useTooltip() {
  const [tip, setTip] = useState<Tip>(null);
  const show = (e: MouseEvent, content: ReactNode) => setTip({ x: e.clientX, y: e.clientY, content });
  const hide = () => setTip(null);
  const node = tip && (
    <div className="chart-tip" style={{ left: tip.x + 14, top: tip.y + 14 }} role="tooltip">
      {tip.content}
    </div>
  );
  return { show, hide, node };
}

export function Legend({ items }: { items: { label: string; color: string; hollow?: boolean }[] }) {
  return (
    <div className="legend">
      {items.map((i) => (
        <span key={i.label} className="legend-item">
          <span
            className="legend-swatch"
            style={i.hollow ? { border: `2px solid ${i.color}`, background: "transparent" } : { background: i.color }}
          />
          {i.label}
        </span>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- gantt
export function Gantt({
  tasks,
  contractorName,
  keepOrder,
}: {
  tasks: Task[];
  contractorName?: (id?: string) => string;
  /** Draw rows in the given order instead of sorting by start date. */
  keepOrder?: boolean;
}) {
  const { show, hide, node } = useTooltip();
  const valid = tasks.filter((t) => parseDate(t.startDate) && parseDate(t.endDate));
  if (!valid.length) return <p className="muted">Add activities with start and end dates to see the Gantt chart.</p>;

  const sorted = keepOrder ? valid : [...valid].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const minStart = sorted.reduce((m, t) => (t.startDate < m ? t.startDate : m), sorted[0].startDate);
  const maxEnd = sorted.reduce((m, t) => (t.endDate > m ? t.endDate : m), sorted[0].endDate);

  // pad to whole months
  const s = parseDate(minStart)!;
  const start = toISO(new Date(s.getFullYear(), s.getMonth(), 1));
  const e = parseDate(maxEnd)!;
  const end = toISO(new Date(e.getFullYear(), e.getMonth() + 1, 1));
  const span = Math.max(daysBetween(start, end), 1);
  const pct = (d: string) => (daysBetween(start, d) / span) * 100;

  const months: { label: string; left: number; width: number }[] = [];
  for (let d = parseDate(start)!; toISO(d) < end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    const next = toISO(new Date(d.getFullYear(), d.getMonth() + 1, 1));
    const iso = toISO(d);
    months.push({
      label: d.toLocaleDateString("en-GB", { month: "short", year: d.getMonth() === 0 || months.length === 0 ? "2-digit" : undefined }),
      left: pct(iso),
      width: pct(next) - pct(iso),
    });
  }
  const showEvery = Math.ceil(months.length / 18);
  const t = today();
  const todayPct = t >= start && t <= end ? pct(t) : null;

  return (
    <div className="gantt" onMouseLeave={hide}>
      <div className="gantt-row gantt-axis">
        <div className="gantt-label muted">Activity</div>
        <div className="gantt-track">
          {months.map((m, i) => (
            <div key={i} className="gantt-month" style={{ left: `${m.left}%`, width: `${m.width}%` }}>
              {i % showEvery === 0 ? m.label : ""}
            </div>
          ))}
        </div>
      </div>
      <div className="gantt-body">
        {sorted.map((task) => {
          const color = CATEGORY_COLOR[task.category] ?? CATEGORY_COLOR.other;
          const left = pct(task.startDate);
          const width = Math.max(pct(task.endDate) - left, 0.6);
          const planned = plannedPct(task);
          const behind = task.progress + 0.5 < planned;
          return (
            <div className="gantt-row" key={task.id}>
              <div className="gantt-label" title={task.name}>
                <span className="dot" style={{ background: color }} />
                {task.name}
              </div>
              <div className="gantt-track">
                {months.map((m, i) => (
                  <div key={i} className="gantt-grid" style={{ left: `${m.left}%` }} />
                ))}
                <div
                  className="gantt-bar"
                  style={{ left: `${left}%`, width: `${width}%`, borderColor: color, background: `${color}33` }}
                  onMouseMove={(ev) =>
                    show(
                      ev,
                      <>
                        <strong>{task.name}</strong>
                        <div>
                          {fmtDate(task.startDate)} → {fmtDate(task.endDate)}
                        </div>
                        <div>
                          Actual {Math.round(task.progress)}% · Planned {Math.round(planned)}%
                        </div>
                        {behind && <div className="tip-warn">! Behind schedule</div>}
                        {task.contractorId && contractorName && <div>Contractor: {contractorName(task.contractorId)}</div>}
                      </>,
                    )
                  }
                  onMouseLeave={hide}
                >
                  <div className="gantt-fill" style={{ width: `${Math.min(task.progress, 100)}%`, background: color }} />
                </div>
                <span className="gantt-pct" style={{ left: `calc(${left + width}% + 6px)` }}>
                  {Math.round(task.progress)}%{behind ? " !" : ""}
                </span>
              </div>
            </div>
          );
        })}
        {todayPct != null && (
          <div className="gantt-today" style={{ left: `calc(var(--gantt-label) + (100% - var(--gantt-label)) * ${todayPct / 100})` }}>
            <span>Today</span>
          </div>
        )}
      </div>
      <Legend
        items={TASK_CATEGORIES.filter((c) => valid.some((t) => t.category === c.value)).map((c) => ({
          label: c.label,
          color: CATEGORY_COLOR[c.value],
        }))}
      />
      {node}
    </div>
  );
}

// ---------------------------------------------------------------- bullet bars (actual vs planned)
export function ProgressBullets({ rows }: { rows: { label: string; color: string; actual: number; planned: number }[] }) {
  const { show, hide, node } = useTooltip();
  if (!rows.length) return <p className="muted">No data yet.</p>;
  return (
    <div className="bullets" onMouseLeave={hide}>
      {rows.map((r) => (
        <div
          className="bullet-row"
          key={r.label}
          onMouseMove={(e) =>
            show(
              e,
              <>
                <strong>{r.label}</strong>
                <div>Actual {r.actual.toFixed(1)}%</div>
                <div>Planned by today {r.planned.toFixed(1)}%</div>
                <div>{r.actual >= r.planned ? "✓ On / ahead of schedule" : `! ${(r.planned - r.actual).toFixed(1)} pts behind`}</div>
              </>,
            )
          }
        >
          <div className="bullet-label">{r.label}</div>
          <div className="bullet-track">
            <div className="bullet-fill" style={{ width: `${r.actual}%`, background: r.color }} />
            <div className="bullet-marker" style={{ left: `${r.planned}%` }} />
          </div>
          <div className="bullet-value">{Math.round(r.actual)}%</div>
        </div>
      ))}
      <Legend
        items={[
          { label: "Actual progress", color: "#666" },
          { label: "Planned by today (marker)", color: "#191919", hollow: true },
        ]}
      />
      {node}
    </div>
  );
}

// ---------------------------------------------------------------- stacked money bars
export function StackedBars({
  rows,
  series,
  format,
}: {
  rows: { label: string; values: number[] }[];
  series: { label: string; color: string }[];
  format: (n: number) => string;
}) {
  const { show, hide, node } = useTooltip();
  const max = Math.max(...rows.map((r) => r.values.reduce((a, b) => a + b, 0)), 1);
  if (!rows.length) return <p className="muted">No data yet.</p>;
  return (
    <div className="stacked" onMouseLeave={hide}>
      <Legend items={series} />
      {rows.map((r) => {
        const total = r.values.reduce((a, b) => a + b, 0);
        return (
          <div className="bullet-row" key={r.label}>
            <div className="bullet-label">{r.label}</div>
            <div className="stack-track">
              {r.values.map((v, i) =>
                v > 0 ? (
                  <div
                    key={i}
                    className="stack-seg"
                    style={{ width: `${(v / max) * 100}%`, background: series[i].color }}
                    onMouseMove={(e) =>
                      show(
                        e,
                        <>
                          <strong>{r.label}</strong>
                          <div>
                            {series[i].label}: {format(v)}
                          </div>
                          <div className="muted-tip">Total {format(total)}</div>
                        </>,
                      )
                    }
                  />
                ) : null,
              )}
            </div>
            <div className="bullet-value wide">{format(total)}</div>
          </div>
        );
      })}
      {node}
    </div>
  );
}

// ---------------------------------------------------------------- ring meter
export function Ring({ value, label, color = "#257de0" }: { value: number; label: string; color?: string }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const v = Math.min(Math.max(value, 0), 100);
  return (
    <div className="ring">
      <svg viewBox="0 0 100 100" width="110" height="110" role="img" aria-label={`${label}: ${Math.round(v)}%`}>
        <circle cx="50" cy="50" r={r} fill="none" stroke="#e7e7e7" strokeWidth="9" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={`${(v / 100) * c} ${c}`}
          transform="rotate(-90 50 50)"
        />
        <text x="50" y="55" textAnchor="middle" fontSize="20" fontWeight="600" fill="#191919">
          {Math.round(v)}%
        </text>
      </svg>
      <div className="ring-label">{label}</div>
    </div>
  );
}
