import { DashboardAttention } from "./dashboard-attention";
import { ExecutiveAnalytics } from "./executive-analytics";
import styles from "./executive-analytics.module.css";
import type { ReactNode } from "react";

export type MetricItem = { label: string; count: number; href: string };
export type AttentionItem = { id: string; label: string; href: string; category: string; priority: string; count?: number };
export type ActivityItem = { name: string; action: string; time: string };
export type AdminDashboardViewProps = {
  adminName: string;
  badge?: ReactNode;
  subsections?: ReactNode;
  metrics: MetricItem[];
  membershipTrend?: { month: string; count: number }[];
  financeTrend?: { month: string; receipts: number; expenses: number }[];
  upcomingEvents?: { id: string; title: string; starts_at: string; capacity: number; registrations: number }[];
  attentionItems: AttentionItem[];
  workspaceCount: number;
  activity: ActivityItem[];
  extraSections?: ReactNode;
  liveAttention?: boolean;
};

export function AdminDashboardView({ metrics, membershipTrend = [], financeTrend = [], upcomingEvents = [], attentionItems, workspaceCount, extraSections, liveAttention = true }: AdminDashboardViewProps) {
  return <main id="main" className="workspace-main portal-overview">
    <h1 className="sr-only">Staff workspace</h1>
    <ExecutiveAnalytics metrics={metrics} membershipTrend={membershipTrend} financeTrend={financeTrend} upcomingEvents={upcomingEvents} attentionItems={attentionItems} isIsolatedPreview={process.env.TPA_DATABASE_NAME === "tpa_modernization"} />
    <details className={styles.fullQueue} id="attention"><summary>Complete action queue <span>{attentionItems.length} categories <span aria-hidden="true">⌄</span></span></summary>
      <DashboardAttention live={liveAttention} initialItems={attentionItems.map(item => ({ ...item, count: item.count ?? 0 }))} workspaceCount={workspaceCount} />
    </details>
    {extraSections}
  </main>;
}
