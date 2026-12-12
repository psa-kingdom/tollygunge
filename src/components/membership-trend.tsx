"use client";

import { useState } from "react";
import Link from "./navigation-link";
import styles from "./membership-trend.module.css";

type Point = { month: string; count: number };

export function MembershipTrend({ points }: { points: Point[] }) {
  const [range, setRange] = useState<6 | 12>(12);
  const [selected, setSelected] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const visible = points.slice(-range);
  const hasData = visible.some((point) => point.count > 0);
  const max = Math.max(1, ...visible.map((point) => point.count));
  const activeIndex = selected !== null && selected < visible.length ? selected : visible.length - 1;
  const active = visible[activeIndex];
  const label = (month: string) => new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });

  return <section className={styles.panel} aria-labelledby="membership-trend-title">
    <div className={styles.heading}>
      <div><span className={styles.eyebrow}>Membership intelligence</span><h2 id="membership-trend-title">Membership starts</h2>
        <p>Recorded membership start dates by month. Records without a start date are excluded.</p></div>
      <div className={styles.actions}>
        <div className={styles.segment} role="group" aria-label="Chart date range">
          {([6, 12] as const).map((months) => <button type="button" key={months} aria-pressed={range === months} onClick={() => { setRange(months); setSelected(null); }}>{months} months</button>)}
        </div>
        <button type="button" className={styles.tableToggle} aria-expanded={showTable} onClick={() => setShowTable(!showTable)}>{showTable ? "Hide table" : "View table"}</button>
      </div>
    </div>
    {hasData ? <>
      <div className={styles.chart} role="group" aria-label={`Membership starts over ${range} months; scroll horizontally on narrow screens`} style={{ gridTemplateColumns: `repeat(${visible.length}, minmax(38px, 1fr))` }}>
        {visible.map((point, index) => <button type="button" key={point.month} className={styles.column} aria-label={`${label(point.month)}: ${point.count} membership starts`} aria-pressed={index === activeIndex} onFocus={() => setSelected(index)} onMouseEnter={() => setSelected(index)} onClick={() => setSelected(index)}>
          <span className={styles.barTrack}><span className={styles.bar} style={{ height: `${Math.max(point.count ? 9 : 2, (point.count / max) * 100)}%` }} /></span>
          <span className={styles.month}>{label(point.month).split(" ")[0]}</span>
        </button>)}
      </div>
      {active && <p className={styles.readout}><strong>{active.count.toLocaleString("en-IN")}</strong> membership starts in {label(active.month)}</p>}
      {showTable && <div className={styles.tableWrap}><table><caption>Membership starts by month</caption><thead><tr><th scope="col">Month</th><th scope="col">Starts</th></tr></thead><tbody>{visible.map((point) => <tr key={point.month}><th scope="row">{label(point.month)}</th><td>{point.count.toLocaleString("en-IN")}</td></tr>)}</tbody></table></div>}
    </> : <div className={styles.empty}><strong>No dated membership starts in this period</strong><p>Membership records may have no start date or fall outside this range.</p></div>}
    <Link className={styles.link} href="/admin/workspaces/members">Open member directory <span aria-hidden="true">↗</span></Link>
  </section>;
}
