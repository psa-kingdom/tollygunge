import { personalEventInvitations } from "./event-invitation-access";
import "server-only";
import { getDatabase } from "./database";
import { hasPermission } from "@/domain/access";
type Actor = { id: string; roles: string[] };
export async function attentionFor(actor: Actor) {
  const db = getDatabase();
  const items: {
    id: string;
    label: string;
    href: string;
    category: string;
    priority: "High" | "Normal" | "Low";
    count: number;
  }[] = [];
  async function add(
    id: string,
    sql: string,
    label: string | ((count: number) => string),
    href: string,
    category: string,
    priority: "High" | "Normal" | "Low" = "Normal",
    args: unknown[] = [],
  ) {
    const count = Number((await db.query(sql, args)).rows[0]?.n || 0);
    if (count)
      items.push({
        id,
        label: `${count} ${typeof label === "function" ? label(count) : label}`,
        href,
        category,
        priority,
        count,
      });
  }
  if (hasPermission(actor.roles, "payments:manage"))
    await add(
      "pending-payments",
      hasPermission(actor.roles,"finance:approve") ? "SELECT count(*)::int n FROM tpa.finance_entries WHERE status='submitted' AND source<>'member'" : "SELECT count(*)::int n FROM tpa.finance_entries WHERE status='submitted' AND source='member'",
      hasPermission(actor.roles,"finance:approve") ? "financial submissions awaiting approval" : "member receipts awaiting verification",
      "/admin/workspaces/payments",
      "Finance",
      "High",
    );
  if (hasPermission(actor.roles, "payments:manage"))
    await add(
      "refund-review",
      "SELECT count(*)::int n FROM tpa.event_registrations WHERE status='cancelled' AND payment_status='paid'",
      "cancelled paid registrations needing refund review",
      "/admin/workspaces/payments",
      "Finance",
      "High",
    );
  if (hasPermission(actor.roles, "members:review"))
    await add(
      "membership-records",
      "SELECT count(*)::int n FROM tpa.memberships m JOIN tpa.people p ON p.id=m.person_id WHERE p.archived_at IS NULL AND (m.status IS NULL OR (m.status='active' AND m.valid_until<current_date))",
      "membership records need status review",
      "/admin/workspaces/members",
      "Memberships",
    );
  if (hasPermission(actor.roles, "members:review"))
    await add(
      "verification",
      "SELECT count(*)::int n FROM tpa.verification_submissions s JOIN tpa.people p ON p.id=s.person_id WHERE p.archived_at IS NULL AND s.status='pending'",
      count => count === 1 ? "application awaiting profile review" : "applications awaiting profile review",
      "/admin/workspaces/verification",
      "Verification",
    );
  if (hasPermission(actor.roles, "members:review"))
    await add(
      "new-signups",
      `SELECT count(*)::int n FROM public."user" u
       WHERE u."createdAt">=now()-interval '7 days'
       AND NOT EXISTS(SELECT 1 FROM tpa.people p WHERE p.user_id=u.id AND p.archived_at IS NOT NULL)
       AND NOT EXISTS(SELECT 1 FROM tpa.staff_roles r WHERE r.user_id=u.id)
       AND NOT EXISTS(SELECT 1 FROM tpa.people p JOIN tpa.memberships m ON m.person_id=p.id WHERE p.user_id=u.id)
       AND NOT EXISTS(SELECT 1 FROM tpa.account_invitation_holds h WHERE h.user_id=u.id)
       AND NOT EXISTS(SELECT 1 FROM tpa.onboarding_invitations i WHERE i.user_id=u.id)
       AND NOT EXISTS(SELECT 1 FROM tpa.verification_submissions s WHERE s.user_id=u.id)`,
      count => count === 1 ? "new sign-up awaiting an application (last 7 days)" : "new sign-ups awaiting applications (last 7 days)",
      "/admin/workspaces/members?view=accounts",
      "Account",
      "Low",
    );
  if (hasPermission(actor.roles, "content:publish"))
    await add(
      "content",
      "SELECT count(*)::int n FROM tpa.content_entries WHERE archived_at IS NULL AND (published IS NULL OR draft<>published)",
      "content drafts awaiting publication",
      "/admin/workspaces/content",
      "Publication",
      "Low",
    );
  if ((actor.roles.includes("administrator") || actor.roles.includes("super_administrator")))
    await add(
      "profile-reviews",
      "SELECT count(*)::int n FROM tpa.profile_reviews WHERE status='pending'",
      "personal profile changes awaiting review",
      "/admin?review=profile-reviews",
      "Verification",
    );
  if (hasPermission(actor.roles, "content:publish"))
    await add(
      "profile-publication",
      "SELECT count(*)::int n FROM tpa.people WHERE archived_at IS NULL AND publishing_deleted_at IS NULL AND accepted_verified AND (published IS NULL OR (jsonb_set(accepted,'{links}',coalesce((SELECT jsonb_agg(l) FROM jsonb_array_elements(coalesce(accepted->'links','[]')) l WHERE l->>'public'='true'),'[]'))-'phone')<>(published-'verified'-'phone')) AND jsonb_array_length(coalesce(accepted->'assignments','[]'))>0",
      "association profiles awaiting publication",
      "/admin/workspaces/content?view=members",
      "Publication",
      "Low",
    );
  if (hasPermission(actor.roles, "communications:manage")) {
    await add(
      "overdue",
      "SELECT count(*)::int n FROM tpa.inquiries WHERE status<>'closed' AND follow_up_at<now()",
      "overdue inquiries",
      "/admin/workspaces/crm?focus=overdue",
      "Inquiries",
      "High",
    );
    await add(
      "unassigned",
      "SELECT count(*)::int n FROM tpa.inquiries WHERE status<>'closed' AND assigned_to IS NULL",
      "unassigned inquiries",
      "/admin/workspaces/crm?focus=unassigned",
      "Inquiries",
    );
    await add(
      "inbox",
      "SELECT count(*)::int n FROM tpa.email_conversations WHERE unread AND NOT archived",
      "unread conversations",
      "/admin/workspaces/communications",
      "Communications",
    );
    await add(
      "delivery",
      "SELECT count(*)::int n FROM tpa.email_jobs WHERE status IN ('failed','review')",
      "email jobs needing attention",
      "/admin/workspaces/communications",
      "Delivery",
      "High",
    );
    await add(
      "quota",
      "SELECT count(*)::int n FROM tpa.email_jobs WHERE status='queued' AND reason='quota_wait'",
      "email jobs waiting for quota",
      "/admin/workspaces/communications",
      "Delivery",
      "Low",
    );
    if (process.env.EMAIL_OPERATIONS_ENABLED === "true")
      await add(
        "worker",
        "SELECT CASE WHEN EXISTS(SELECT 1 FROM tpa.email_worker_state WHERE id='email' AND heartbeat_at>now()-interval '90 seconds') THEN 0 ELSE 1 END n",
        "email worker health alert",
        "/admin/workspaces/communications",
        "Delivery",
        "High",
      );
  }
  if (!actor.roles.length) {
    await add(
      "email",
      'SELECT count(*)::int n FROM public."user" WHERE id=$1 AND NOT "emailVerified"',
      "email verification required",
      "/member",
      "Account",
      "Normal",
      [actor.id],
    );
    await add(
      "updates",
      "SELECT count(*)::int n FROM tpa.people WHERE user_id=$1 AND verification_update_requested",
      "profile update requested",
      "/member/application",
      "Verification",
      "Normal",
      [actor.id],
    );
  }
  if (!actor.roles.length)
    await add(
      "corrections",
      "SELECT count(*)::int n FROM tpa.verification_submissions s WHERE s.user_id=$1 AND s.status IN ('corrections','rejected') AND NOT EXISTS(SELECT 1 FROM tpa.verification_submissions newer WHERE newer.user_id=s.user_id AND newer.created_at>s.created_at)",
      "profile review feedback to address",
      "/member/application",
      "Verification",
      "Normal",
      [actor.id],
    );
  for(const invite of await personalEventInvitations(db,actor.id))if(!invite.seen_at)items.push({id:"event-invite-"+invite.id,label:`${invite.name}, you’re invited to ${invite.title}`,href:"/member/invitations",category:"Events",priority:"Normal",count:1});
  return items.sort(
    (a, b) =>
      ["High", "Normal", "Low"].indexOf(a.priority) -
      ["High", "Normal", "Low"].indexOf(b.priority),
  );
}
