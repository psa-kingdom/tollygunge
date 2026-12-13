"use client";

import { useState } from "react";
import Link from "./navigation-link";
import type { AttentionItem, MetricItem } from "./admin-dashboard-view";
import styles from "./executive-analytics.module.css";

type Month = { month: string; count: number };
type FinanceMonth = { month: string; receipts: number; expenses: number };
type Event = { id: string; title: string; starts_at: string; capacity: number; registrations: number };
type Props = { metrics: MetricItem[]; membershipTrend: Month[]; financeTrend: FinanceMonth[]; upcomingEvents: Event[]; attentionItems: AttentionItem[]; isIsolatedPreview?: boolean };
const number = (value: number) => value.toLocaleString("en-IN");
const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;
const monthName = (month: string) => new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" });
const eventDate = (date: string) => new Date(date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const metric = (items: MetricItem[], label: string) => items.find(item => item.label === label);

function Sparkline({ values, tone }: { values: number[]; tone: "blue" | "green" | "orange" }) {
  const max = Math.max(1, ...values);
  const min = Math.min(0, ...values);
  const span = Math.max(1, max - min);
  const points = values.map((value, index) => `${(index / Math.max(1, values.length - 1)) * 100},${34 - ((value - min) / span) * 28}`).join(" ");
  return <svg className={styles.sparkline} data-tone={tone} viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><polyline points={points} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

export function ExecutiveAnalytics({ metrics, membershipTrend, financeTrend, upcomingEvents, attentionItems, isIsolatedPreview = false }: Props) {
  const [range, setRange] = useState<6 | 12>(12);
  const [activeMonth, setActiveMonth] = useState<number | null>(null);
  const [activeFinance, setActiveFinance] = useState<number | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [table, setTable] = useState(false);
  const months = membershipTrend.slice(-range);
  const finances = financeTrend.slice(-6);
  const hasStarts = months.some(item => item.count > 0);
  const hasFinance = finances.some(item => item.receipts > 0 || item.expenses > 0);
  const active = metric(metrics, "Active members");
  const reviews = metric(metrics, "Profiles needing review");
  const registrations = metric(metrics, "Upcoming registrations");
  const pendingFinance = metric(metrics, "Finance submissions awaiting approval") ?? metric(metrics, "Member receipts awaiting verification");
  const thisMonth = membershipTrend.at(-1)?.count ?? 0;
  const previousMonth = membershipTrend.at(-2)?.count ?? 0;
  const sixMonthNet = finances.reduce((sum, item) => sum + item.receipts - item.expenses, 0);
  const kpis = [
    { id: "members", label: "Active members", value: number(active?.count ?? 0), context: "Current active register", href: active?.href ?? "/admin/workspaces/members", tone: "blue" as const, series: membershipTrend.slice(-6).map(item => item.count), delta: `${thisMonth} new this month` },
    { id: "growth", label: "New memberships", value: number(thisMonth), context: "Dated starts this month", href: "/admin/workspaces/members", tone: "green" as const, series: membershipTrend.slice(-6).map(item => item.count), delta: previousMonth ? `${thisMonth >= previousMonth ? "+" : ""}${thisMonth - previousMonth} vs last month` : "Previous month: 0" },
    { id: "events", label: "Event registrations", value: number(registrations?.count ?? 0), context: "Across upcoming events", href: registrations?.href ?? "/admin/workspaces/events", tone: "orange" as const, series: upcomingEvents.map(item => item.registrations), delta: `${upcomingEvents.length} upcoming events` },
    { id: "finance", label: "Net approved entries", value: rupees(sixMonthNet), context: "Receipts less expenses · 6 months", href: "/admin/workspaces/payments", tone: "blue" as const, series: finances.map(item => item.receipts - item.expenses), delta: `${pendingFinance?.count ?? 0} awaiting action` },
  ];
  const selectedKpi = kpis.find(item => item.id === detail);
  const chartMax = Math.max(1, ...months.map(item => item.count));
  const chartPoints = months.map((item, index) => ({ x: 32 + index * (636 / Math.max(1, months.length - 1)), y: 184 - item.count / chartMax * 148 }));
  const line = chartPoints.map((point, index) => `${index ? "L" : "M"}${point.x} ${point.y}`).join(" ");
  const pickedMonth = months[activeMonth ?? months.length - 1];
  const pickedFinance = finances[activeFinance ?? finances.length - 1];
  const financeMax = Math.max(1, ...finances.flatMap(item => [item.receipts, item.expenses]));

  return <div className={`${styles.dashboard} executive-dashboard`}>
    <header className={styles.header}>
      <div><p className={styles.eyebrow}>Executive overview</p><h2>Association overview</h2><p className={styles.subhead}>Membership, events, finance and decisions in one view.</p></div>
      <div className={styles.headerActions}><span className={styles.liveDot}>{isIsolatedPreview ? "Synthetic local QA data" : "Live operational data"}</span><Link href="#attention">Review priorities <span aria-hidden="true">↗</span></Link></div>
    </header>

    <section className={styles.kpis} aria-label="Executive measures">
      {kpis.map((item, index) => <button key={item.id} type="button" className={styles.kpi} data-tone={item.tone} data-featured={index === 0 || undefined} aria-expanded={detail === item.id} onClick={() => setDetail(detail === item.id ? null : item.id)}>
        <span className={styles.kpiTop}><span>{item.label}</span><span aria-hidden="true">↗</span></span>
        <strong>{item.value}</strong><span className={styles.kpiContext}>{item.context}</span>
        <span className={styles.kpiBottom}><span className={styles.kpiDelta}>{item.delta}</span><Sparkline values={item.series.length > 1 ? item.series : [0, 0]} tone={item.tone} /></span>
      </button>)}
    </section>
    {selectedKpi && <aside className={styles.detail} aria-label={`${selectedKpi.label} details`}>
      <div><span className={styles.eyebrow}>Measure details</span><h3>{selectedKpi.label}</h3><p>{selectedKpi.context}. {selectedKpi.delta}.</p></div>
      <div className={styles.detailActions}><Link href={selectedKpi.href}>Open workspace ↗</Link><button type="button" onClick={() => setDetail(null)} aria-label="Close measure details">×</button></div>
    </aside>}

    <div className={styles.analyticsGrid}>
      <section className={styles.growthPanel} aria-labelledby="growth-title">
        <div className={styles.panelHeading}><div><span className={styles.eyebrow}>Membership intelligence</span><h3 id="growth-title">Membership momentum</h3><p>Monthly starts from recorded membership dates</p></div><div className={styles.segment} role="group" aria-label="Membership chart range">{([6, 12] as const).map(value => <button key={value} type="button" aria-pressed={range === value} onClick={() => { setRange(value); setActiveMonth(null); }}>{value}M</button>)}</div></div>
        {hasStarts ? <><div className={styles.growthSummary}><strong>{number(months.reduce((sum, item) => sum + item.count, 0))}</strong><span>starts in the last {range} months</span><button type="button" onClick={() => setTable(!table)} aria-expanded={table}>{table ? "Hide data" : "View data"}</button></div>
          <div className={styles.chartWrap}><svg viewBox="0 0 700 215" preserveAspectRatio="none" role="img" aria-label="Membership starts by month"><defs><linearGradient id="tpaGrowthFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#2c63d7" stopOpacity=".22"/><stop offset="100%" stopColor="#2c63d7" stopOpacity="0"/></linearGradient></defs>{[36, 110, 184].map(y => <line key={y} x1="32" x2="668" y1={y} y2={y} stroke="var(--line)" strokeDasharray="4 5" />)}<path d={`${line} L${chartPoints.at(-1)?.x ?? 668} 184 L32 184 Z`} fill="url(#tpaGrowthFill)"/><path d={line} fill="none" stroke="#2c63d7" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />{chartPoints.map((point, index) => <circle key={months[index].month} cx={point.x} cy={point.y} r={index === (activeMonth ?? months.length - 1) ? 5 : 3} fill="#fff" stroke="#2c63d7" strokeWidth="2.5" />)}</svg><div className={styles.chartTargets} style={{ gridTemplateColumns: `repeat(${months.length}, 1fr)` }}>{months.map((item, index) => <button key={item.month} type="button" aria-label={`${monthName(item.month)} ${item.month.slice(0, 4)}: ${item.count} starts`} aria-pressed={index === (activeMonth ?? months.length - 1)} onFocus={() => setActiveMonth(index)} onMouseEnter={() => setActiveMonth(index)} onClick={() => setActiveMonth(index)}><span>{monthName(item.month)}</span></button>)}</div></div>
          <div className={styles.chartReadout}><span className={styles.readoutDot} /> <strong>{number(pickedMonth?.count ?? 0)} starts</strong><span>{pickedMonth ? `${monthName(pickedMonth.month)} ${pickedMonth.month.slice(0, 4)}` : ""}</span></div>
          {table && <div className={styles.tableWrap}><table><caption>Membership starts by month</caption><thead><tr><th>Month</th><th>Starts</th></tr></thead><tbody>{months.map(item => <tr key={item.month}><th>{item.month}</th><td>{number(item.count)}</td></tr>)}</tbody></table></div>}</>
          : <div className={styles.empty}><strong>No dated starts in this period</strong><p>Memberships without a start date are excluded. Try the 12 month range or open the directory.</p></div>}
        <Link className={styles.panelLink} href="/admin/workspaces/members">Explore member directory <span aria-hidden="true">↗</span></Link>
      </section>

      <section className={styles.financePanel} aria-labelledby="finance-title"><div className={styles.panelHeading}><div><span className={styles.eyebrow}>Financial pulse</span><h3 id="finance-title">Approved receipts & expenses</h3><p>Last 6 months · approved entries</p></div><Link className={styles.smallLink} href="/admin/workspaces/payments">Details ↗</Link></div>
        {hasFinance ? <><div className={styles.financeTotal}><strong>{rupees(sixMonthNet)}</strong><span>net approved entries</span></div><div className={styles.financeChart} role="group" aria-label="Approved monthly receipts and expenses">{finances.map((item, index) => <button key={item.month} type="button" aria-label={`${monthName(item.month)}: receipts ${rupees(item.receipts)}, expenses ${rupees(item.expenses)}`} aria-pressed={index === (activeFinance ?? finances.length - 1)} onFocus={() => setActiveFinance(index)} onMouseEnter={() => setActiveFinance(index)} onClick={() => setActiveFinance(index)}><span className={styles.barPair}><i style={{ height: `${Math.max(2, item.receipts / financeMax * 100)}%` }} /><i style={{ height: `${Math.max(2, item.expenses / financeMax * 100)}%` }} /></span><span>{monthName(item.month)}</span></button>)}</div><div className={styles.financeReadout}><strong>{pickedFinance ? monthName(pickedFinance.month) : ""}</strong><span><i className={styles.receiptKey}/> {rupees(pickedFinance?.receipts ?? 0)} receipts</span><span><i className={styles.expenseKey}/> {rupees(pickedFinance?.expenses ?? 0)} expenses</span></div></>
          : <div className={styles.empty}><strong>No approved entries yet</strong><p>Receipts and expenses appear after approval.</p></div>}
      </section>
    </div>

    <div className={styles.lowerGrid}>
      <section className={styles.priorityPanel} aria-labelledby="priority-title"><div className={styles.panelHeading}><div><span className={styles.eyebrow}>Decision desk</span><h3 id="priority-title">Operational priorities</h3><p>Items needing staff attention</p></div><span className={styles.priorityCount}>{attentionItems.reduce((sum, item) => sum + (item.count ?? 0), 0)} open</span></div>
        {attentionItems.length ? <div className={styles.priorityList}>{attentionItems.slice(0, 4).map(item => <Link key={item.id} href={item.href}><span className={styles.priorityMark} data-priority={item.priority}/><span><strong>{item.label}</strong><small>{item.category} · {item.priority} priority</small></span><b>{number(item.count ?? 0)}</b><span aria-hidden="true">↗</span></Link>)}</div> : <div className={styles.empty}><strong>All clear</strong><p>No current actions require review.</p></div>}
        <div className={styles.priorityFooter}>{(reviews?.count ?? 0) > 0 && <Link href={reviews?.href ?? "/admin/workspaces/verification"}>{reviews?.count} profiles to review ↗</Link>}{(pendingFinance?.count ?? 0) > 0 && <Link href={pendingFinance?.href ?? "/admin/workspaces/payments"}>{pendingFinance?.count} finance submissions ↗</Link>}</div>
      </section>
      <section className={styles.eventsPanel} aria-labelledby="events-title"><div className={styles.panelHeading}><div><span className={styles.eyebrow}>Programme outlook</span><h3 id="events-title">Upcoming events</h3><p>Registration and capacity at a glance</p></div><Link className={styles.smallLink} href="/admin/workspaces/events">Calendar ↗</Link></div>
        {upcomingEvents.length ? <div className={styles.eventList}>{upcomingEvents.map(item => <Link key={item.id} href="/admin/workspaces/events"><span className={styles.eventDate}>{eventDate(item.starts_at)}</span><span className={styles.eventInfo}><strong>{item.title}</strong><small>{number(item.registrations)} / {number(item.capacity)} registered</small><i><span style={{ width: `${Math.min(100, item.registrations / item.capacity * 100)}%` }} /></i></span><span aria-hidden="true">↗</span></Link>)}</div> : <div className={styles.empty}><strong>No upcoming published events</strong><p>Scheduled events will appear here once published.</p></div>}
      </section>
    </div>
  </div>;
}
