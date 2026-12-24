import { openMail } from "./onboarding-mail";
import type { Pool,PoolClient } from "pg";
import { invitationAccountAllowed } from "./event-invitation-access";
/** Recheck after claim; pausing waits for an in-flight provider attempt to finish. */
export async function deliverEventInvitation(pool:Pool,mailId:string,send:(db:Pool|PoolClient)=>Promise<void>,secret=process.env.BETTER_AUTH_SECRET){
 const c=await pool.connect();try{await c.query("BEGIN");
  const match=(await c.query("SELECT r.*,p.event_id,p.status AS plan_status,p.event_version,p.audience FROM tpa.event_invitation_recipients r JOIN tpa.event_invitation_plans p ON p.id=r.plan_id WHERE r.mail_id=$1",[mailId])).rows[0];
  if(!match)throw Error("Invitation receipt missing");
  const event=(await c.query("SELECT * FROM tpa.events WHERE id=$1 FOR SHARE",[match.event_id])).rows[0];
  const plan=(await c.query("SELECT * FROM tpa.event_invitation_plans WHERE id=$1 FOR SHARE",[match.plan_id])).rows[0];
  const mail=(await c.query("SELECT * FROM tpa.onboarding_mail WHERE id=$1 FOR UPDATE",[mailId])).rows[0];
  if(!mail||mail.status!=="leased"){await c.query("COMMIT");return;}
  if(plan.status!=="active"){await c.query("UPDATE tpa.onboarding_mail SET status='queued',reason='plan_paused',available_at=now()+interval '1 minute',lease_until=NULL WHERE id=$1",[mailId]);await c.query("COMMIT");return;}
  let reason="";
  if(!event||event.deleted_at||event.status!=="published"||event.completed_at||event.archived_at||new Date(event.ends_at)<=new Date())reason="event_unavailable";
  else if(event.version!==plan.approved_event_version||openMail(mail.payload,secret).invitationEventVersion!==event.version)reason="event_changed_review_required";
  else if(!match.registered){
   if(!match.user_id||!await invitationAccountAllowed(c,match.user_id,event.id))reason="account_no_longer_eligible";
   else if(!(await c.query(`SELECT 1 FROM public."user" u JOIN tpa.newsletter_consents n ON n.user_id=u.id LEFT JOIN tpa.member_profiles profile ON profile.user_id=u.id WHERE u.id=$1 AND lower(u.email)=$2 AND u."emailVerified" AND n.subscribed AND coalesce(profile.preferences->>'contact','email')='email'`,[match.user_id,match.email])).rowCount)reason="email_consent_changed";
  }else if(match.roster_key?.startsWith("imported:")){
   if(!(await c.query("SELECT 1 FROM tpa.event_participant_overrides WHERE event_key=$1 AND identity=$2 AND data->>'registrationStatus'='registered' AND lower(data->>'email')=$3",[event.id,match.roster_key.slice(9),match.email])).rowCount)reason="registration_changed";
  }else if(!(await c.query("SELECT 1 FROM tpa.event_registrations r JOIN tpa.event_registration_contacts contact ON contact.registration_id=r.id WHERE r.id::text=$1 AND r.event_id=$2 AND r.status='registered' AND lower(contact.email)=$3",[match.roster_key,event.id,match.email])).rowCount)reason="registration_changed";
  if(reason)await c.query("UPDATE tpa.onboarding_mail SET status='failed',reason=$2,lease_until=NULL WHERE id=$1",[mailId,reason]);
  else {await c.query("UPDATE tpa.onboarding_mail SET first_attempt_at=coalesce(first_attempt_at,now()) WHERE id=$1",[mailId]);await send(c);}
  await c.query("COMMIT");
 }catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
}
