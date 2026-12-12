"use client";

import { useState } from "react";
import Link from "./navigation-link";
import { PortalIcon } from "./portal-icon";
import { dashboardMetricPresentation } from "@/domain/dashboard-presentation";
import styles from "./dashboard-metric-explorer.module.css";

type Metric = { label: string; count: number; href: string };
type Attention = { id: string; label: string; href: string; category: string; priority: string };

export function DashboardMetricExplorer({ metrics, attention }: { metrics: Metric[]; attention: Attention[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  const metric = metrics.find((item) => item.label === selected);
  const related = metric ? attention.filter((item) => item.href === metric.href ||
    (metric.label.toLowerCase().includes("payment") && item.category === "Finance") ||
    (metric.label.toLowerCase().includes("profile") && item.category === "Verification")) : [];

  return (
    <section className={styles.explorer} aria-label="Operational metrics">
      <div className={styles.grid}>
        {metrics.map((item, index) => {
          const presentation = dashboardMetricPresentation(item.label, item.count);
          const open = selected === item.label;
          return <button type="button" key={item.label} className={styles.card} data-tone={presentation.tone} data-position={index}
            style={{ background: ["var(--admin-membership-surface)", "var(--admin-review-surface)", "var(--admin-events-surface)", "var(--admin-participation-surface)", "var(--admin-finance-surface)", "var(--admin-communications-surface)"][index % 6], color: index === 0 ? "#ffffff" : "var(--ink)" }}
            aria-expanded={open} aria-controls="metric-detail" onClick={() => setSelected(open ? null : item.label)}>
            <span className={styles.kicker}>{item.label.toLowerCase().includes("member") || item.label.toLowerCase().includes("profile") ? "Membership" : item.label.toLowerCase().includes("event") || item.label.toLowerCase().includes("registration") ? "Events" : item.label.toLowerCase().includes("payment") || item.label.toLowerCase().includes("finance") ? "Finance" : "Communications"}</span>
            <span className={styles.icon}><PortalIcon name={presentation.icon} /></span>
            <strong>{item.count.toLocaleString("en-IN")}</strong>
            <span className={styles.label}>{item.label}</span>
            <span className={styles.hint} aria-hidden="true">{open ? "Close details −" : "Explore details ↗"}</span>
          </button>;
        })}
      </div>
      {metric && <div className={styles.detail} id="metric-detail" role="region" aria-label={`${metric.label} details`}>
        <div className={styles.detailHeader}>
          <div><span className={styles.eyebrow}>Selected measure</span><h3>{metric.label}</h3>
            <p>{metric.count.toLocaleString("en-IN")} in the current operational snapshot</p></div>
          <button className={styles.close} type="button" onClick={() => setSelected(null)} aria-label="Close metric details">×</button>
        </div>
        <div className={styles.detailBody}>
          <div><h4>Related work</h4>{related.length ? <ul>{related.map((item) =>
            <li key={item.id}><Link href={item.href}><span>{item.priority} priority</span>{item.label}<span aria-hidden="true">↗</span></Link></li>)}</ul>
            : <p>No related attention items in this snapshot.</p>}</div>
          <Link className={styles.workspaceLink} href={metric.href}>Open workspace <span aria-hidden="true">↗</span></Link>
        </div>
      </div>}
    </section>
  );
}
