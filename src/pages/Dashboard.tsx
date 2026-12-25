import { useApp } from "../context";
import { useCollection } from "../useCollection";
import {
  CATEGORY_COLOR,
  CONTRACTOR_TYPES,
  PART_SHORT,
  STATUS_TONE,
  TASK_CATEGORIES,
  daysToExpiry,
  fmtDate,
  fmtMoney,
  summarizeBill,
  today,
  weightedProgress,
  workTasks,
} from "../utils";
import { flatten, rollup } from "../gantt";
import { Gantt, ProgressBullets, Ring, StackedBars } from "../components/Charts";
import { Badge, Empty, LinkCard, PageHeader, Stat } from "../components/ui";

export default function Dashboard() {
  const { project, navigate } = useApp();
  const filter = project ? { projectId: project.id } : null;
  const licenses = useCollection("licenses", filter).rows;
  const forest = useCollection("forestDocs", filter).rows;
  const contractors = useCollection("contractors", filter).rows;
  const bills = useCollection("bills", filter).rows;
  const payments = useCollection("payments", filter).rows;
  const tasks = useCollection("tasks", filter).rows;

  if (!project) {
    return (
      <>
        <PageHeader title="Welcome to HydroCore" />
        <Empty
          action={
            <button className="btn primary" onClick={() => navigate("projects")}>
              + Create your first project
            </button>
          }
        >
          Start by creating a hydropower project. You can then add its licences, contractors, bills, schedule and
          documents.
        </Empty>
      </>
    );
  }

  const summaries = bills.map((b) => ({ bill: b, s: summarizeBill(b, payments) }));
  const contractorOf = (id: string) => contractors.find((c) => c.id === id);
  const progress = weightedProgress(tasks);

  const outstanding = summaries.reduce((t, x) => t + x.s.balance, 0);
  const overdue = summaries.filter((x) => x.s.status === "Overdue");
  const uncertified = bills.filter((b) => b.certification === "uncertified");

  // installments due (scheduled, unpaid) plus bills whose deadline is coming with nothing scheduled
  const upcoming = [
    ...payments
      .filter((p) => p.status === "scheduled")
      .map((p) => ({ date: p.dueDate, amount: p.amount, bill: bills.find((b) => b.id === p.billId), kind: "Installment" })),
    ...summaries
      .filter((x) => x.s.status !== "Paid" && !x.s.next && x.s.balance > 0)
      .map((x) => ({ date: x.s.dueDate, amount: x.s.balance, bill: x.bill, kind: "Bill deadline" })),
  ]
    .filter((u) => u.bill)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 8);

  const docs = [
    ...licenses.map((l) => ({
      name: `${l.type} (${PART_SHORT[l.part] ?? l.part})`,
      ref: l.number,
      expiry: l.expiryDate,
    })),
    ...forest.map((f) => ({ name: f.title, ref: f.refNo, expiry: f.expiryDate })),
  ]
    .filter((d) => d.expiry && (daysToExpiry(d.expiry) ?? 999) <= 120)
    .sort((a, b) => String(a.expiry).localeCompare(String(b.expiry)));

  const missing = (["hydropower", "transmission"] as const).flatMap((part) =>
    (["PPA", "Survey License", "Generation License"] as const)
      .filter((type) => !licenses.some((l) => l.part === part && l.type === type))
      .map((type) => `${type} (${PART_SHORT[part]})`),
  );

  const moneyRows = CONTRACTOR_TYPES.map((t) => {
    const ids = contractors.filter((c) => c.type === t.value).map((c) => c.id);
    const mine = summaries.filter((x) => ids.includes(x.bill.contractorId));
    const paid = mine.reduce((s, x) => s + x.s.paid, 0);
    const certUnpaid = mine.filter((x) => x.bill.certification === "certified").reduce((s, x) => s + x.s.balance, 0);
    const uncert = mine.filter((x) => x.bill.certification === "uncertified").reduce((s, x) => s + x.s.balance, 0);
    return { label: t.label, values: [paid, certUnpaid, uncert] };
  }).filter((r) => r.values.some((v) => v > 0));

  const byCategory = TASK_CATEGORIES.map((c) => {
    const ts = workTasks(tasks).filter((t) => t.category === c.value);
    const w = weightedProgress(ts);
    return { label: c.label, color: CATEGORY_COLOR[c.value], actual: w.actual, planned: w.planned, n: ts.length };
  }).filter((r) => r.n);

  return (
    <>
      <PageHeader
        title={project.name}
        subtitle={[
          project.capacityMW && `${project.capacityMW} MW`,
          project.river && `${project.river} river`,
          project.location,
          project.codDate && `COD ${fmtDate(project.codDate)}`,
        ]
          .filter(Boolean)
          .join(" · ")}
      />

      <div className="stats">
        <Stat
          label="Overall progress"
          value={`${progress.actual.toFixed(1)}%`}
          sub={`Planned ${progress.planned.toFixed(1)}% by today`}
          tone={tasks.length ? (progress.actual + 0.5 < progress.planned ? "warning" : "good") : undefined}
          onClick={() => navigate("progress")}
        />
        <Stat label="Contractors" value={contractors.length} sub={CONTRACTOR_TYPES.map((t) => `${contractors.filter((c) => c.type === t.value).length} ${t.label.split(" ")[0].toLowerCase()}`).join(" · ")} onClick={() => navigate("contractors")} />
        <Stat label="Outstanding to pay" value={fmtMoney(outstanding)} sub={`${uncertified.length} bills awaiting certification`} onClick={() => navigate("bills")} />
        <Stat
          label="Overdue bills"
          value={overdue.length}
          tone={overdue.length ? "critical" : "good"}
          sub={overdue.length ? fmtMoney(overdue.reduce((t, x) => t + x.s.balance, 0)) : "Nothing overdue"}
          onClick={() => navigate("bills")}
        />
      </div>

      <div className="dash-grid">
        <LinkCard onOpen={() => navigate("bills")} label="Open running bills">
          <div className="card-head">
            <h3>Upcoming payments</h3>
            <button className="link" onClick={() => navigate("bills")}>
              All bills →
            </button>
          </div>
          {!upcoming.length ? (
            <p className="muted">No pending installments.</p>
          ) : (
            <ul className="list">
              {upcoming.map((u, i) => {
                const days = daysToExpiry(u.date) ?? 0;
                return (
                  <li key={i}>
                    <div>
                      <strong>{u.bill!.billNo}</strong> · {contractorOf(u.bill!.contractorId)?.name}
                      <div className="muted small">
                        {u.kind} · {fmtDate(u.date)}
                      </div>
                    </div>
                    <div className="right">
                      <div>{fmtMoney(u.amount)}</div>
                      {days < 0 ? (
                        <Badge tone="critical">{-days}d late</Badge>
                      ) : days <= 7 ? (
                        <Badge tone="warning">in {days}d</Badge>
                      ) : (
                        <span className="muted small">in {days}d</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </LinkCard>

        <LinkCard onOpen={() => navigate("bills")} label="Open running bills">
          <div className="card-head">
            <h3>Payments by contractor type</h3>
          </div>
          <StackedBars
            rows={moneyRows}
            series={[
              { label: "Paid", color: "#257de0" },
              { label: "Certified, unpaid", color: "#f47230" },
              { label: "Uncertified claims", color: "#b9b9b9" },
            ]}
            format={fmtMoney}
          />
        </LinkCard>

        <LinkCard onOpen={() => navigate("licenses")} label="Open licences">
          <div className="card-head">
            <h3>Licences & permits</h3>
            <button className="link" onClick={() => navigate("licenses")}>
              Manage →
            </button>
          </div>
          {!docs.length && !missing.length && <p className="muted">All recorded, nothing expiring within 120 days.</p>}
          <ul className="list">
            {docs.map((d, i) => {
              const days = daysToExpiry(d.expiry) ?? 0;
              return (
                <li key={i}>
                  <div>
                    <strong>{d.name}</strong>
                    <div className="muted small">{d.ref || ""}</div>
                  </div>
                  {days < 0 ? (
                    <Badge tone="critical">Expired {fmtDate(d.expiry)}</Badge>
                  ) : (
                    <Badge tone="warning">Expires in {days}d</Badge>
                  )}
                </li>
              );
            })}
            {missing.map((m) => (
              <li key={m}>
                <span>{m}</span>
                <Badge tone="neutral">Not recorded</Badge>
              </li>
            ))}
          </ul>
        </LinkCard>

        <LinkCard onOpen={() => navigate("progress")} label="Open work progress">
          <div className="card-head">
            <h3>Progress by work category</h3>
            <button className="link" onClick={() => navigate("progress")}>
              Details →
            </button>
          </div>
          {byCategory.length ? (
            <div className="rings-inline">
              <Ring value={progress.actual} label="Actual" />
              <div className="grow">
                <ProgressBullets rows={byCategory} />
              </div>
            </div>
          ) : (
            <p className="muted">Add activities in Work Progress to see charts.</p>
          )}
        </LinkCard>

        {overdue.length > 0 && (
          <LinkCard className="span-2" onOpen={() => navigate("bills")} label="Open running bills">
            <h3>Overdue bills</h3>
            <div className="table-wrap flat">
              <table>
                <thead>
                  <tr>
                    <th>Bill</th>
                    <th>Contractor</th>
                    <th>Pay-by date</th>
                    <th className="num">Balance</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {overdue.map(({ bill, s }) => (
                    <tr key={bill.id}>
                      <td>{bill.billNo}</td>
                      <td>{contractorOf(bill.contractorId)?.name}</td>
                      <td>
                        {fmtDate(s.dueDate)} <span className="text-critical small">({-s.daysLeft} days late)</span>
                      </td>
                      <td className="num">{fmtMoney(s.balance)}</td>
                      <td>
                        <Badge tone={STATUS_TONE[s.status]}>{s.status}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </LinkCard>
        )}

        {tasks.length > 0 && (
          <LinkCard className="span-2" onOpen={() => navigate("progress")} label="Open work progress">
            <div className="card-head">
              <h3>Schedule</h3>
              <span className="muted small">as of {fmtDate(today())}</span>
            </div>
            <Gantt keepOrder tasks={flatten(rollup(tasks)).map((r) => r.task)} contractorName={(id) => contractorOf(id ?? "")?.name ?? "—"} />
          </LinkCard>
        )}
      </div>
    </>
  );
}
