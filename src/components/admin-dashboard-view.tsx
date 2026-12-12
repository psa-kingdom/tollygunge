import { DashboardAttention } from "./dashboard-attention";
import { DashboardActivity } from "./dashboard-activity";
import { DashboardMetricExplorer } from "./dashboard-metric-explorer";
import { MembershipTrend } from "./membership-trend";
import type { ReactNode } from "react";

export type MetricItem = {
  label: string;
  count: number;
  href: string;
};

export type AttentionItem = {
  id: string;
  label: string;
  href: string;
  category: string;
  priority: string;
  count?: number;
};

export type ActivityItem = {
  name: string;
  action: string;
  time: string;
};

export type AdminDashboardViewProps = {
  adminName: string;
  badge?: ReactNode;
  subsections?: ReactNode;
  metrics: MetricItem[];
  membershipTrend?: { month: string; count: number }[];
  attentionItems: AttentionItem[];
  workspaceCount: number;
  activity: ActivityItem[];
  extraSections?: ReactNode;
  liveAttention?: boolean;
};

export function AdminDashboardView({
  metrics,
  membershipTrend = [],
  attentionItems,
  workspaceCount,
  activity,
  extraSections,
  liveAttention = true,
}: AdminDashboardViewProps) {
  return (
    <main id="main" className="workspace-main portal-overview">
      <h1 className="sr-only">Staff workspace</h1>
      <div className="executive-heading">
        <div><span>TPA / Executive workspace</span><h2>Association overview</h2></div>
        <nav className="executive-jump" aria-label="Dashboard sections"><a href="#attention">Priorities</a>{activity.length > 0 && <a href="#activity">Activity</a>}{extraSections && <a href="#review-applications">Review queue</a>}</nav>
      </div>

      <DashboardMetricExplorer metrics={metrics} attention={attentionItems} />
      {membershipTrend.length > 0 && <MembershipTrend points={membershipTrend} />}

      <div className="executive-briefing">
        <DashboardAttention live={liveAttention} initialItems={attentionItems.map(item => ({ ...item, count: item.count ?? 0 }))} workspaceCount={workspaceCount} />
        {activity.length > 0 && <DashboardActivity activity={activity} />}
      </div>

      {extraSections}
    </main>
  );
}
