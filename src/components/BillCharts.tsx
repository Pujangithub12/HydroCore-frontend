import { useState, type MouseEvent, type ReactNode } from "react";
import type { RunningBill } from "../types";
import { calcItem } from "../billCalc";
import { Tabs } from "./ui";

/*
 * Charts for one IPC, shown in its Summary tab:
 *  - bars for its amounts (as per BOQ, upto previous bill, this bill, upto this bill), each split by section or material,
 *  - a pie of the bill split by section (the heading rows of the abstract of cost),
 *  - a bar per section showing work done against its BOQ amount, in the same colours as the pie.
 */

/** Categorical colours, always given out in this order (checked for colour-blind separation). */
const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const OTHER = "#9aa1aa";
const MAX_NAMED = 7; // past this the smallest sections fold into "Other"

const full = (n: number) => "Rs " + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Short Indian-style amounts for axes and labels: 12.5 L, 3.42 Cr. */
const short = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e7) return `${(n / 1e7).toFixed(a >= 1e9 ? 0 : 2)} Cr`;
  if (a >= 1e5) return `${(n / 1e5).toFixed(a >= 1e7 ? 0 : 1)} L`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(0)}K`;
  return n.toFixed(0);
};
const pctText = (p: number) => (p > 0 && p < 0.1 ? "<0.1%" : `${p.toFixed(p >= 10 ? 0 : 1)}%`);

type Metric = "cum" | "thisBill" | "boq";
const METRICS: { value: Metric; label: string }[] = [
  { value: "cum", label: "Upto this bill" },
  { value: "thisBill", label: "This bill" },
  { value: "boq", label: "As per BOQ" },
];

interface Section {
  key: string;
  name: string;
  boq: number;
  cum: number;
  thisBill: number;
  color: string;
}

/** Sum the items of a bill under the heading rows they sit below (or item by item if there are no headings). */
function sectionsOf(bill: RunningBill): Section[] {
  const hasHeadings = bill.items.some((i) => i.kind === "group");
  const list: Omit<Section, "color">[] = [];
  let cur: Omit<Section, "color"> | null = null;
  bill.items.forEach((it, idx) => {
    if (it.kind === "group") {
      cur = { key: it.id, name: [it.code, it.description].filter((s) => s.trim()).join(" · ") || "Untitled heading", boq: 0, cum: 0, thisBill: 0 };
      list.push(cur);
      return;
    }
    if (!hasHeadings) {
      cur = { key: it.id, name: [it.code, it.description.split("\n")[0]].filter((s) => s?.trim()).join(" · ") || `Row ${idx + 1}`, boq: 0, cum: 0, thisBill: 0 };
      list.push(cur);
    } else if (!cur) {
      cur = { key: "none", name: "Items without a heading", boq: 0, cum: 0, thisBill: 0 };
      list.push(cur);
    }
    const c = calcItem(it);
    cur.boq += c.boqAmount;
    cur.cum += c.cumAmount;
    cur.thisBill += c.thisAmount;
  });
  const used = list.filter((s) => s.boq || s.cum || s.thisBill);

  // Keep the biggest sections by name (in bill order, so colours follow the section) and fold the rest.
  let kept = used;
  let rest: Omit<Section, "color">[] = [];
  if (used.length > MAX_NAMED + 1) {
    const big = new Set([...used].sort((a, b) => b.boq + b.cum - (a.boq + a.cum)).slice(0, MAX_NAMED).map((s) => s.key));
    kept = used.filter((s) => big.has(s.key));
    rest = used.filter((s) => !big.has(s.key));
  }
  const out: Section[] = kept.map((s, i) => ({ ...s, color: SERIES[i % SERIES.length]! }));
  if (rest.length) {
    out.push({
      key: "other",
      name: `Other (${rest.length} sections)`,
      boq: rest.reduce((a, s) => a + s.boq, 0),
      cum: rest.reduce((a, s) => a + s.cum, 0),
      thisBill: rest.reduce((a, s) => a + s.thisBill, 0),
      color: OTHER,
    });
  }
  return out;
}

/** A rounded axis maximum with 4 even steps. */
function niceScale(max: number) {
  if (max <= 0) return { top: 1, step: 0.25 };
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  return { top: step * 4, step };
}

function useTip() {
  const [tip, setTip] = useState<{ x: number; y: number; body: ReactNode } | null>(null);
  return {
    show: (e: MouseEvent, body: ReactNode) => setTip({ x: e.clientX, y: e.clientY, body }),
    hide: () => setTip(null),
    node: tip && (
      <div className="chart-tip" style={{ left: tip.x + 14, top: tip.y + 14 }} role="tooltip">
        {tip.body}
      </div>
    ),
  };
}

export default function BillCharts({ bill, name }: { bill: RunningBill; name: string }) {
  const [metric, setMetric] = useState<Metric>("cum");
  return (
    <div className="bc">
      <AmountsBar bill={bill} name={name} />
      <div className="bc-toolbar">
        <Tabs tabs={METRICS} value={metric} onChange={setMetric} />
      </div>
      <BillBreakdown bill={bill} name={name} metric={metric} />
    </div>
  );
}

// ---------------------------------------------------------------- amounts of this IPC, stacked by material
type BarKey = "boq" | "prev" | "thisBill" | "cum";
const BARS: { key: BarKey; label: string }[] = [
  { key: "boq", label: "As per BOQ" },
  { key: "prev", label: "Upto previous bill" },
  { key: "thisBill", label: "This bill" },
  { key: "cum", label: "Upto this bill" },
];
const partOf = (s: Section, k: BarKey) => Math.max(k === "prev" ? s.cum - s.thisBill : s[k], 0);

function AmountsBar({ bill, name }: { bill: RunningBill; name: string }) {
  const { show, hide, node } = useTip();
  const sections = sectionsOf(bill);
  const word = bill.items.some((i) => i.kind === "group") ? "section" : "material";
  const bars = BARS.map((b) => ({ ...b, total: sections.reduce((a, s) => a + partOf(s, b.key), 0) }));
  const { top, step } = niceScale(Math.max(...bars.map((b) => b.total), 0));
  const ticks = [0, 1, 2, 3, 4].map((i) => i * step);

  return (
    <section className="card bc-card">
      <header className="bc-head">
        <div>
          <h2>Amounts of {name} by {word}</h2>
          <p className="muted">
            Works only, before plumbing, electrical and VAT. Each colour is one {word}, the same colours as the pie chart.
          </p>
        </div>
      </header>
      {!sections.length ? (
        <p className="muted bc-empty">{name} has no quantities or rates yet, so there is nothing to chart.</p>
      ) : (
        <>
          <div className="bc-vplot" onMouseLeave={hide}>
            <div className="bc-yaxis" aria-hidden>
              {ticks.map((v) => (
                <span key={v} style={{ bottom: `${(v / top) * 100}%` }}>
                  {short(v)}
                </span>
              ))}
            </div>
            <div className="bc-area">
              {ticks.map((v) => (
                <div key={v} className={`bc-grid ${v === 0 ? "base" : ""}`} style={{ bottom: `${(v / top) * 100}%` }} />
              ))}
              <div className="bc-cols">
                {bars.map((b) => (
                  <div key={b.key} className="bc-col" role="img" aria-label={`${b.label}: ${full(b.total)}`}>
                    <span className="bc-bar bc-stack" style={{ height: `${(b.total / top) * 100}%` }}>
                      <span className="bc-val">{short(b.total)}</span>
                      {sections.map((s) => {
                        const v = partOf(s, b.key);
                        if (v <= 0) return null;
                        return (
                          <span
                            key={s.key}
                            className="bc-seg"
                            style={{ flexGrow: v, background: s.color }}
                            onMouseMove={(e) =>
                              show(
                                e,
                                <>
                                  <strong>{s.name}</strong>
                                  <div>
                                    {b.label}: {full(v)}
                                  </div>
                                  {b.total > 0 && <div className="muted-tip">{pctText((v / b.total) * 100)} of this bar</div>}
                                </>,
                              )
                            }
                          />
                        );
                      })}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="bc-xaxis">
            {bars.map((b) => (
              <span key={b.key}>{b.label}</span>
            ))}
          </div>
          <ul className="bc-keys" aria-label={`Colour of each ${word}`}>
            {sections.map((s) => (
              <li key={s.key}>
                <span className="bc-swatch" style={{ background: s.color }} />
                {s.name}
              </li>
            ))}
          </ul>
        </>
      )}
      {node}
    </section>
  );
}

// ---------------------------------------------------------------- pie + progress for one bill
function BillBreakdown({ bill, name, metric }: { bill: RunningBill; name: string; metric: Metric }) {
  const sections = sectionsOf(bill);
  const metricLabel = METRICS.find((m) => m.value === metric)!.label;
  const [hover, setHover] = useState("");
  const { show, hide, node } = useTip();

  if (!sections.length) {
    return (
      <section className="card bc-card">
        <p className="muted bc-empty">{name} has no quantities or rates yet, so there is nothing to chart.</p>
      </section>
    );
  }

  const total = sections.reduce((a, s) => a + s[metric], 0);
  const grouped = bill.items.some((i) => i.kind === "group");

  // pie slices, starting at 12 o'clock and going clockwise
  const positive = sections.filter((s) => s[metric] > 0);
  const slices = positive.map((s, i) => {
    const before = positive.slice(0, i).reduce((a, p) => a + p[metric], 0);
    const start = total > 0 ? (before / total) * Math.PI * 2 : 0;
    const end = total > 0 ? ((before + s[metric]) / total) * Math.PI * 2 : 0;
    return { s, start, end };
  });
  const pt = (a: number, r: number) => `${(Math.sin(a) * r).toFixed(4)} ${(-Math.cos(a) * r).toFixed(4)}`;
  const arc = (start: number, end: number, r: number) =>
    end - start >= Math.PI * 2 - 1e-6
      ? `M 0 ${-r} A ${r} ${r} 0 1 1 0 ${r} A ${r} ${r} 0 1 1 0 ${-r} Z`
      : `M 0 0 L ${pt(start, r)} A ${r} ${r} 0 ${end - start > Math.PI ? 1 : 0} 1 ${pt(end, r)} Z`;

  const tipFor = (s: Section) => (
    <>
      <strong>{s.name}</strong>
      <div>
        {metricLabel}: {full(s[metric])}
      </div>
      {total > 0 && <div>{pctText((s[metric] / total) * 100)} of the total</div>}
      {metric !== "boq" && s.boq > 0 && <div className="muted-tip">BOQ amount {full(s.boq)}</div>}
    </>
  );

  return (
    <div className="bc-grid2" onMouseLeave={() => { setHover(""); hide(); }}>
      <section className="card bc-card">
        <header className="bc-head">
          <div>
            <h2>Share by {grouped ? "section" : "item"}</h2>
            <p className="muted">
              {name} · {metricLabel.toLowerCase()} · works only, before plumbing, electrical and VAT
            </p>
          </div>
        </header>
        {total <= 0 ? (
          <p className="muted bc-empty">Nothing claimed {metric === "thisBill" ? "in this bill" : "yet"}.</p>
        ) : (
          <div className="bc-pie-wrap">
            <svg className="bc-pie" viewBox="-1.08 -1.08 2.16 2.16" role="img" aria-label={`Pie chart of ${metricLabel.toLowerCase()} by section`}>
              {slices.map(({ s, start, end }) => (
                <path
                  key={s.key}
                  d={arc(start, end, hover === s.key ? 1.05 : 1)}
                  fill={s.color}
                  stroke="#fff"
                  strokeWidth={0.02}
                  strokeLinejoin="round"
                  opacity={hover && hover !== s.key ? 0.45 : 1}
                  onMouseMove={(e) => { setHover(s.key); show(e, tipFor(s)); }}
                  onMouseLeave={() => { setHover(""); hide(); }}
                />
              ))}
            </svg>
            <ul className="bc-legend">
              <li className="bc-legend-total">
                <span>Total</span>
                <strong>{full(total)}</strong>
              </li>
              {sections.map((s) => (
                <li
                  key={s.key}
                  className={hover === s.key ? "on" : undefined}
                  onMouseEnter={() => setHover(s.key)}
                  onMouseLeave={() => setHover("")}
                >
                  <span className="bc-swatch" style={{ background: s.color }} />
                  <span className="bc-legend-name" title={s.name}>
                    {s.name}
                  </span>
                  <span className="bc-legend-pct">{pctText(total > 0 ? (s[metric] / total) * 100 : 0)}</span>
                  <span className="bc-legend-amt">{short(s[metric])}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="card bc-card">
        <header className="bc-head">
          <div>
            <h2>Work done against BOQ</h2>
            <p className="muted">{name} · amount upto this bill as a share of each {grouped ? "section's" : "item's"} BOQ amount</p>
          </div>
        </header>
        <div className="bc-meters">
          {sections.map((s) => {
            const p = s.boq > 0 ? (s.cum / s.boq) * 100 : 0;
            return (
              <div
                key={s.key}
                className={`bc-meter ${hover === s.key ? "on" : ""}`}
                onMouseEnter={() => setHover(s.key)}
                onMouseMove={(e) =>
                  show(
                    e,
                    <>
                      <strong>{s.name}</strong>
                      <div>Upto this bill: {full(s.cum)}</div>
                      <div>BOQ amount: {full(s.boq)}</div>
                      <div>This bill: {full(s.thisBill)}</div>
                    </>,
                  )
                }
                onMouseLeave={() => { setHover(""); hide(); }}
              >
                <div className="bc-meter-name" title={s.name}>
                  <span className="bc-swatch" style={{ background: s.color }} />
                  <span className="bc-ell">{s.name}</span>
                </div>
                <div className="bc-meter-track">
                  <div className="bc-meter-fill" style={{ width: `${Math.min(p, 100)}%`, background: s.color }} />
                </div>
                <div className={`bc-meter-val ${p > 100 ? "over" : ""}`}>
                  {s.boq > 0 ? pctText(p) : "No BOQ"}
                  <small>
                    {short(s.cum)} / {short(s.boq)}
                  </small>
                </div>
              </div>
            );
          })}
        </div>
      </section>
      {node}
    </div>
  );
}
