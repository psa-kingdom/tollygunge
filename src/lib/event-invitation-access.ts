import type { Pool,PoolClient } from "pg";
type DB=Pick<Pool|PoolClient,"query">;
export async function invitationAccountAllowed(db:DB,userId:string,eventId:string){
 return !!(await db.query(`SELECT 1 FROM public."user" u JOIN tpa.events e ON e.id=$2 WHERE u.id=$1
  AND e.deleted_at IS NULL AND e.status='published' AND e.completed_at IS NULL AND e.archived_at IS NULL AND e.ends_at>now()
  AND NOT EXISTS(SELECT 1 FROM tpa.account_invitation_holds h WHERE h.user_id=u.id AND h.released_at IS NULL)
  AND NOT EXISTS(SELECT 1 FROM tpa.people p WHERE p.user_id=u.id AND p.archived_at IS NOT NULL)
  AND (e.visibility='public' OR EXISTS(SELECT 1 FROM tpa.event_registrations r WHERE r.user_id=u.id AND r.event_id=e.id AND r.status='registered') OR EXISTS(SELECT 1 FROM tpa.people p JOIN tpa.memberships m ON m.person_id=p.id WHERE p.user_id=u.id AND p.archived_at IS NULL AND m.status='active' AND m.type IS DISTINCT FROM 'Free' AND (m.valid_from IS NULL OR m.valid_from<=current_date) AND (m.valid_until IS NULL OR m.valid_until>=current_date)))`,[userId,eventId])).rowCount;
}
export async function personalEventInvitations(db:DB,userId:string){
 const rows=(await db.query(`SELECT r.id,r.name,r.registered,r.account_published_at,r.seen_at,e.id AS event_id,e.title,e.location,e.organiser,e.starts_at,e.ends_at,p.subject,p.body
  FROM tpa.event_invitation_recipients r JOIN tpa.event_invitation_plans p ON p.id=r.plan_id JOIN tpa.events e ON e.id=p.event_id
  WHERE r.user_id=$1 AND r.account_published_at IS NOT NULL AND p.approved_event_version=e.version ORDER BY r.account_published_at DESC,r.id LIMIT 100`,[userId])).rows;
 const allowed=[];for(const row of rows)if(await invitationAccountAllowed(db,userId,row.event_id))allowed.push(row);return allowed;
}
