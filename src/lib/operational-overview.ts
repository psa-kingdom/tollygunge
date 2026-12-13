import "server-only";
import { getDatabase } from "./database";
import { hasPermission } from "@/domain/access";
export async function operationalOverview(roles: string[]) {
  const db = getDatabase(),
    metrics: { label: string; count: number; href: string }[] = [];
  const pending: Promise<unknown>[] = [];
  function metric(label: string, sql: string, href: string) {
    const item = { label, href, count: 0 };
    metrics.push(item);
    pending.push(
      db.query(sql).then((result) => {
        item.count = Number(result.rows[0].n);
      }),
    );
  }
  if (hasPermission(roles, "members:review")) {
    await metric(
      "Total members",
      "SELECT count(*)::int n FROM tpa.memberships m JOIN tpa.people p ON p.id=m.person_id WHERE p.archived_at IS NULL",
      "/admin/workspaces/members",
    );
    await metric(
      "Active members",
      "SELECT count(*)::int n FROM tpa.memberships m JOIN tpa.people p ON p.id=m.person_id WHERE p.archived_at IS NULL AND m.status='active' AND (m.valid_from IS NULL OR m.valid_from<=current_date) AND (m.valid_until IS NULL OR m.valid_until>=current_date)",
      "/admin/workspaces/members",
    );
    await metric(
      "Membership issues",
      "SELECT count(*)::int n FROM tpa.memberships m JOIN tpa.people p ON p.id=m.person_id WHERE p.archived_at IS NULL AND (m.status IS NULL OR m.status<>'active' OR m.valid_until<current_date)",
      "/admin/workspaces/members",
    );
    await metric(
      "Profiles needing review",
      "SELECT count(*)::int n FROM tpa.verification_submissions s JOIN tpa.people p ON p.id=s.person_id WHERE p.archived_at IS NULL AND s.status='pending'",
      "/admin/workspaces/verification",
    );
  }
  if (hasPermission(roles, "staff:manage"))
    await metric(
      "Invitations held",
      "SELECT count(*)::int n FROM tpa.memberships m JOIN tpa.people p ON p.id=m.person_id JOIN tpa.account_invitation_holds h ON h.user_id=p.user_id WHERE h.released_at IS NULL AND p.archived_at IS NULL",
      "/admin/workspaces/members?invitation=held",
    );
  if (hasPermission(roles, "payments:manage"))
    await metric(
      hasPermission(roles,"finance:approve") ? "Finance submissions awaiting approval" : "Member receipts awaiting verification",
      hasPermission(roles,"finance:approve") ? "SELECT count(*)::int n FROM tpa.finance_entries WHERE status='submitted' AND source<>'member'" : "SELECT count(*)::int n FROM tpa.finance_entries WHERE status='submitted' AND source='member'",
      "/admin/workspaces/payments",
    );
  if (hasPermission(roles, "events:manage")) {
    await metric(
      "Upcoming events",
      "SELECT count(*)::int n FROM tpa.events WHERE status='published' AND starts_at>now()",
      "/admin/workspaces/events",
    );
    await metric(
      "Upcoming registrations",
      "SELECT count(*)::int n FROM tpa.event_registrations r JOIN tpa.events e ON e.id=r.event_id WHERE r.status='registered' AND e.status='published' AND e.starts_at>now()",
      "/admin/workspaces/events",
    );
  }
  await Promise.all(pending);
  const membershipTrend = hasPermission(roles, "members:review")
    ? (
        await db.query<{ month: string; count: number }>(
          `WITH months AS (
             SELECT generate_series(date_trunc('month', current_date) - interval '11 months',
                                    date_trunc('month', current_date), interval '1 month')::date AS month
           )
           SELECT to_char(months.month, 'YYYY-MM') AS month,
                  count(m.id)::int AS count
           FROM months
           LEFT JOIN tpa.memberships m
             ON m.valid_from >= months.month AND m.valid_from < months.month + interval '1 month'
           LEFT JOIN tpa.people p ON p.id = m.person_id
           WHERE m.id IS NULL OR p.archived_at IS NULL
           GROUP BY months.month ORDER BY months.month`,
        )
      ).rows
    : [];
  const activity = (roles.includes("administrator") || roles.includes("super_administrator"))
    ? (
        await db.query(
          'SELECT a.action,a.created_at,u.name FROM tpa.audit_events a LEFT JOIN public."user" u ON u.id=a.actor_user_id ORDER BY a.created_at DESC LIMIT 12',
        )
      ).rows
    : [];
  const financeTrend = hasPermission(roles, "payments:manage")
    ? (await db.query<{ month: string; receipts: number; expenses: number }>(
        `WITH months AS (SELECT generate_series(date_trunc('month', current_date) - interval '11 months', date_trunc('month', current_date), interval '1 month')::date AS month)
         SELECT to_char(months.month, 'YYYY-MM') AS month,
           coalesce(sum(f.amount_paise) FILTER (WHERE f.kind='receipt'),0)::bigint AS receipts,
           coalesce(sum(f.amount_paise) FILTER (WHERE f.kind IN ('expenses','refund')),0)::bigint AS expenses
         FROM months LEFT JOIN tpa.finance_entries f ON f.entry_date >= months.month AND f.entry_date < months.month + interval '1 month' AND f.status='approved'
         GROUP BY months.month ORDER BY months.month`,
      )).rows.map((row) => ({ month: row.month, receipts: Number(row.receipts), expenses: Number(row.expenses) }))
    : [];
  const upcomingEvents = hasPermission(roles, "events:manage")
    ? (await db.query<{ id: string; title: string; starts_at: string; capacity: number; registrations: number }>(
        `SELECT e.id,e.title,e.starts_at,e.capacity,count(r.id)::int AS registrations
         FROM tpa.events e LEFT JOIN tpa.event_registrations r ON r.event_id=e.id AND r.status='registered'
         WHERE e.status='published' AND e.starts_at>now()
         GROUP BY e.id ORDER BY e.starts_at LIMIT 4`,
      )).rows
    : [];
  return { metrics, activity, membershipTrend, financeTrend, upcomingEvents };
}
