"use client";

import { useEffect, useState } from "react";
import { operationalFinanceOverview, type FinanceOverviewData } from "@/domain/finance-overview";
import { rupees } from "@/domain/finance";
import { api } from "./operations-client";
import styles from "./finance-command-centre.module.css";

const monthLabel = new Intl.DateTimeFormat("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
const label = (month: string) => monthLabel.format(new Date(`${month}-01T00:00:00Z`));

export function FinanceCommandCentre({ onOpen }: { onOpen: (section: "Events" | "Memberships" | "Others" | "Setup") => void }) {
  const [range, setRange] = useState<6 | 12>(12);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<FinanceOverviewData>();
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  const [readiness, setReadiness] = useState<{ approved: number; required: number; ready: boolean }>();
  useEffect(() => { let active = true; api<{readiness:{approved:number;required:number;ready:boolean}}>("/api/staff/finance/setup")
    .then(result => { if (active) setReadiness(result.readiness); }).catch(() => {});
    return () => { active = false; }; }, []);
  useEffect(() => {
    let active = true;
    api<FinanceOverviewData>(`/api/staff/finance/overview?months=${range}`)
      .then(result => { if (active) { setData(result); setError(""); setSelected(result.months.at(-1) ?? ""); } })
      .catch(cause => { if (active) { setData(undefined); setError((cause as Error).message); } });
    return () => { active = false; };
  }, [range, attempt]);
  if (error) return <div className={styles.state} role="alert"><strong>Finance overview is unavailable.</strong><p>{error}</p><button data-custom-control onClick={() => { setError(""); setAttempt(value => value + 1); }}>Try again</button></div>;
  if (!data) return <div className={styles.state} role="status">Loading finance overview…</div>;
  const report = operationalFinanceOverview(data);
  const active = report.months.find(month => month.month === selected) ?? report.months.at(-1);
  const max = Math.max(1, ...report.months.map(month => month.membership + month.event + month.other + month.expenses + month.refunds));
  const sources = [
    { name: "Membership", amount: report.membership, section: "Memberships" as const, tone: "membership" },
    { name: "Events", amount: report.event, section: "Events" as const, tone: "events" },
    { name: "Other income", amount: report.other, section: "Others" as const, tone: "other" },
  ];
  return <section className={styles.centre} aria-label="Consolidated operational finance overview">
    <header className={styles.heading}>
      <div><p className={styles.eyebrow}>Finance intelligence</p><h2>Operational overview</h2>
        <p>Approved collections and expenses across association activity.</p></div>
      <div className={styles.range} role="group" aria-label="Finance period">
        {([6, 12] as const).map(value => <button data-custom-control key={value} type="button" aria-pressed={range === value} onClick={() => { setData(undefined); setRange(value); }}>{value} months</button>)}
      </div>
    </header>
    <p className={styles.basis}>{data.basis}</p>
    <div className={styles.metrics} aria-label="Finance measures for selected period">
      <div><span>Approved receipts</span><strong>{rupees(report.receipts)}</strong><small>Before refunds</small></div>
      <div><span>Approved expenses</span><strong>{rupees(report.expenses)}</strong><small>Event and other entries</small></div>
      <div><span>Approved refunds</span><strong>{rupees(report.refunds)}</strong><small>Event refunds</small></div>
      <div className={styles.net}><span>Net approved entries</span><strong>{rupees(report.net)}</strong><small>Receipts less refunds and expenses</small></div>
    </div>
    <div className={styles.grid}>
      <section className={styles.panel} aria-labelledby="finance-trend-title">
        <div className={styles.panelHeading}><div><p className={styles.eyebrow}>Monthly movement</p><h3 id="finance-trend-title">Receipts and outflow</h3></div><span>₹ · approved records</span></div>
        {report.receipts === 0 && report.expenses === 0 && report.refunds === 0
          ? <p className={styles.empty}>No approved records in this period. Select another range or inspect the operational sections.</p>
          : <><div className={styles.chart} data-range={range} role="group" aria-label="Select a month to inspect its values">
            {report.months.map(month => {
              const receipts = month.membership + month.event + month.other;
              const outflow = month.expenses + month.refunds;
              return <button data-custom-control key={month.month} type="button" className={styles.month} aria-pressed={active?.month === month.month}
                aria-label={`${label(month.month)}: receipts ${rupees(receipts)}, outflow ${rupees(outflow)}`}
                onClick={() => setSelected(month.month)}>
                <span className={styles.bars}><i className={styles.receiptBar} style={{ height: `${Math.max(receipts ? 3 : 0, receipts / max * 100)}%` }} />
                  <i className={styles.outflowBar} style={{ height: `${Math.max(outflow ? 3 : 0, outflow / max * 100)}%` }} /></span>
                <span className={styles.monthLabel}>{label(month.month)}</span>
              </button>;
            })}</div><div className={styles.chartDetail} aria-live="polite"><strong>{active ? label(active.month) : ""}</strong><span>Receipts {rupees((active?.membership ?? 0) + (active?.event ?? 0) + (active?.other ?? 0))}</span><span>Expenses {rupees(active?.expenses ?? 0)}</span><span>Refunds {rupees(active?.refunds ?? 0)}</span></div></>}
      </section>
      <div className={styles.stack}>
        <section className={styles.panel} aria-labelledby="finance-source-title">
          <div className={styles.panelHeading}><div><p className={styles.eyebrow}>Source mix</p><h3 id="finance-source-title">Where receipts came from</h3></div></div>
          {sources.map(source => <button data-custom-control type="button" key={source.name} className={styles.source} onClick={() => onOpen(source.section)}>
            <span><b>{source.name}</b><small>{rupees(source.amount)}</small></span><span className={styles.track}><i className={styles[source.tone]} style={{ width: `${report.receipts ? source.amount / report.receipts * 100 : 0}%` }} /></span><span aria-hidden="true">↗</span>
          </button>)}
        </section>
        <section className={styles.pending} aria-label="Finance approval queue"><div><p className={styles.eyebrow}>Decision queue</p>
          <strong>{report.pendingCount} {report.pendingCount === 1 ? "submission" : "submissions"} awaiting review</strong>
          <p>Pending records are excluded from the approved figures above.</p></div>
          <div><button data-custom-control type="button" onClick={() => onOpen("Events")}>Event approvals ↗</button><button data-custom-control type="button" onClick={() => onOpen("Others")}>Other approvals ↗</button></div>
        </section>
      </div>
    </div>
    {readiness && <section className={styles.readiness} aria-label="Finance setup readiness">
      <div><p className={styles.eyebrow}>First-time setup</p><strong>{readiness.approved} of {readiness.required} sections approved</strong>
        <p>{readiness.ready ? "Configuration reviewed. Activation of official reports and automatic posting remains separately gated." : "Complete and review the finance settings before official reports or automatic posting can be activated."}</p></div>
      <button data-custom-control type="button" onClick={() => onOpen("Setup")}>Open guided setup ↗</button>
    </section>}
  </section>;
}
