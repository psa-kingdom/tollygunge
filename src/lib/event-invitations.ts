import "server-only";
import { randomUUID,randomBytes,createHash,createHmac,timingSafeEqual } from "node:crypto";
import type { Pool,PoolClient } from "pg";
import { eventRoster } from "./event-roster";
import { sealMail,openMail } from "./onboarding-mail";
import { invitationInput,invitationMessage,validInvitationEmail,type InviteEvent,type InvitePerson } from "../domain/event-invitations";
import { tokenHash,escaped } from "../domain/email";
import { OperationError } from "./operation-error";
type DB=Pick<Pool|PoolClient,"query">;
export type InvitationPlan={id:string;event_id:string;audience:"registrants"|"accounts"|"everyone";in_app:boolean;email:boolean;subject:string;body:string;selected_keys:string[];event_version:number;review_fingerprint:string;status:string;version:number;released_at:Date|string|null};
export async function invitationEvent(db:DB,id:string,lock=false){
 const row=(await db.query("SELECT * FROM tpa.events WHERE id=$1 AND deleted_at IS NULL"+(lock?" FOR SHARE":""),[id])).rows[0];if(!row)throw new OperationError("Event not found.",404);return row as InviteEvent;
}
export async function invitationAudience(db:DB,event:InviteEvent,audience:"registrants"|"accounts"|"everyone"):Promise<InvitePerson[]>{
 if(audience==="everyone"){
  const [accounts,registered]=await Promise.all([invitationAudience(db,event,"accounts"),invitationAudience(db,event,"registrants")]);
  const people=new Map(accounts.map(p=>[p.key,p]));for(const p of registered)people.set(p.key,p);return [...people.values()];
 }
 const accounts=(await db.query(`SELECT u.id,u.name,u.email,
  NOT EXISTS(SELECT 1 FROM tpa.account_invitation_holds h WHERE h.user_id=u.id AND h.released_at IS NULL)
   AND NOT EXISTS(SELECT 1 FROM tpa.people p WHERE p.user_id=u.id AND p.archived_at IS NOT NULL) AS available,
  ($1='public' OR EXISTS(SELECT 1 FROM tpa.event_registrations r WHERE r.user_id=u.id AND r.event_id=$2 AND r.status='registered') OR EXISTS(SELECT 1 FROM tpa.people p JOIN tpa.memberships m ON m.person_id=p.id WHERE p.user_id=u.id AND p.archived_at IS NULL AND m.status='active' AND m.type IS DISTINCT FROM 'Free' AND (m.valid_from IS NULL OR m.valid_from<=current_date) AND (m.valid_until IS NULL OR m.valid_until>=current_date))) AS event_access,
  coalesce(n.subscribed,false) AND u."emailVerified" AND coalesce(profile.preferences->>'contact','email')='email' AND s.email IS NULL AS campaign_allowed,
  s.email IS NOT NULL AS suppressed FROM public."user" u LEFT JOIN tpa.member_profiles profile ON profile.user_id=u.id
  LEFT JOIN tpa.newsletter_consents n ON n.user_id=u.id LEFT JOIN tpa.email_suppressions s ON s.email=lower(u.email)
  WHERE u.email NOT LIKE '%@accounts.invalid' ORDER BY u.id`,[event.visibility,event.id])).rows;
 if(audience==="accounts")return accounts.filter(a=>a.event_access).map(a=>({key:"account:"+a.id,name:a.name,email:a.email,userId:a.id,rosterKey:null,registered:false,accountAvailable:a.available,emailAllowed:a.available&&a.campaign_allowed,emailReason:!a.available?"account_held_or_archived":a.suppressed?"suppressed":!a.campaign_allowed?"email_consent_required":null}));
 const roster=(await eventRoster(db as Pool,event.id)).filter(r=>r.registrationStatus==="registered");
 const recipients=new Map<string,InvitePerson>();
 for(const row of roster){
  const email=validInvitationEmail(row.email||""),matches=accounts.filter(a=>a.email.toLowerCase()===(email??"")),account=matches.length===1?matches[0]:null;
  const key=account?"account:"+account.id:"registrant:"+row.id;
  const duplicate=email?"email:"+email:key;if(recipients.has(duplicate))continue;
  const suppressed=email?!!(await db.query("SELECT 1 FROM tpa.email_suppressions WHERE email=$1",[email])).rowCount:false;
  recipients.set(duplicate,{key,name:row.name,email:email??row.email??"",userId:account?.id??null,rosterKey:row.id,registered:true,accountAvailable:!!account?.available&&!!account?.event_access,emailAllowed:!!email&&!suppressed,emailReason:!email?"invalid_email":suppressed?"suppressed":null});
 }
 return [...recipients.values()];
}
export function invitationFingerprint(event:InviteEvent,people:InvitePerson[],input:ReturnType<typeof invitationInput>){
 return createHash("sha256").update(JSON.stringify({event:[event.id,event.version,event.status,event.visibility,event.title,event.organiser,event.location,event.starts_at,event.ends_at],input,people:people.filter(p=>input.selectedKeys.includes(p.key)).sort((a,b)=>a.key.localeCompare(b.key))})).digest("hex");
}
export function invitationReviewToken(actorId:string,plan:InvitationPlan,fingerprint:string){
 const body=Buffer.from(JSON.stringify({actorId,id:plan.id,version:plan.version,fingerprint,expires:Date.now()+10*60000})).toString("base64url");
 return body+"."+createHmac("sha256",process.env.BETTER_AUTH_SECRET!).update("event-invitation-review\0"+body).digest("base64url");
}
export function verifyInvitationReview(token:unknown,actorId:string,plan:InvitationPlan,fingerprint:string){
 try{if(typeof token!=="string"||token.length>2000)throw Error();const [body,signature,...rest]=token.split(".");if(rest.length)throw Error();const proof=JSON.parse(Buffer.from(body,"base64url").toString());const expected=createHmac("sha256",process.env.BETTER_AUTH_SECRET!).update("event-invitation-review\0"+body).digest(),actual=Buffer.from(signature,"base64url");if(actual.length!==expected.length||!timingSafeEqual(actual,expected)||proof.actorId!==actorId||proof.id!==plan.id||proof.version!==plan.version||proof.fingerprint!==fingerprint||!Number.isFinite(proof.expires)||proof.expires<Date.now())throw Error();}
 catch{throw new OperationError("Event, audience or plan changed. Review the saved plan again.",409);}
}
async function invitationPayload(c:PoolClient,plan:InvitationPlan,event:InviteEvent,person:Pick<InvitePerson,"name"|"registered"|"userId">){
 const content=invitationMessage(plan,event,person,process.env.BETTER_AUTH_URL!);
 if(!person.registered){
    const token=randomBytes(32).toString("base64url");await c.query("INSERT INTO tpa.email_unsubscribe_tokens(token_hash,user_id) VALUES($1,$2)",[tokenHash(token),person.userId]);
    const url=new URL("/unsubscribe",process.env.BETTER_AUTH_URL!);url.hash="token="+token;
    content.text+="\n\nUnsubscribe from promotional email: "+url.href;
    content.html=content.html.replace("</main>",`<p><a href="${escaped(url.href)}">Unsubscribe from promotional email</a></p></main>`);
   }
 return sealMail({...content,invitationEventVersion:event.version});
}
export async function releaseInvitations(c:PoolClient,plan:InvitationPlan,event:InviteEvent,people:InvitePerson[]){
 if(event.status!=="published"||event.completed_at||event.archived_at||new Date(event.ends_at)<=new Date())throw new OperationError("Release invitations only for a published upcoming event.",409);
 const selected=people.filter(p=>plan.selected_keys.includes(p.key));if(!selected.length)throw new OperationError("Select recipients before release.");
 let accounts=0,queued=0;
 const previous=(await c.query("SELECT r.*,m.status,m.payload,m.first_attempt_at,m.attempts,m.id AS mail FROM tpa.event_invitation_recipients r JOIN tpa.onboarding_mail m ON m.id=r.mail_id WHERE r.plan_id=$1 AND m.status IN ('queued','leased','failed') FOR UPDATE OF m",[plan.id])).rows;
 for(const r of previous){
  let oldVersion;try{oldVersion=openMail(r.payload).invitationEventVersion;}catch{continue;}
  if(oldVersion===event.version)continue;
  if(!r.first_attempt_at&&r.attempts===0){
   const payload=await invitationPayload(c,plan,event,{name:r.name,registered:r.registered,userId:r.user_id});
   await c.query("UPDATE tpa.onboarding_mail SET payload=$2,status='queued',reason=NULL,available_at=now(),lease_until=NULL WHERE id=$1",[r.mail,payload]);
  }else await c.query("UPDATE tpa.onboarding_mail SET status='failed',reason='event_changed_review_required',lease_until=NULL WHERE id=$1",[r.mail]);
 }
 for(const person of selected){
  if((await c.query("SELECT 1 FROM tpa.event_invitation_recipients WHERE plan_id=$1 AND recipient_key=$2",[plan.id,person.key])).rowCount)continue;
  const inApp=plan.in_app&&person.accountAvailable&&person.userId;
  const canEmail=plan.email&&person.emailAllowed;
  if(!inApp&&!canEmail)continue;
  const mailId=canEmail?randomUUID():null;
  if(mailId){
   const content=await invitationPayload(c,plan,event,person);
   await c.query("INSERT INTO tpa.onboarding_mail(id,dedupe,user_id,recipient,kind,payload,event_id) VALUES($1,$2,$3,$4,'event_invitation',$5,$6)",[mailId,`event-invitation-${plan.id}-${person.key}`,person.userId,person.email,content,event.id]);queued++;
  }
  await c.query(`INSERT INTO tpa.event_invitation_recipients(plan_id,recipient_key,user_id,roster_key,name,email,registered,email_allowed,email_reason,mail_id,account_published_at)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,CASE WHEN $11 THEN now() END)`,[plan.id,person.key,person.userId,person.rosterKey,person.name,person.email,person.registered,person.emailAllowed,person.emailReason,mailId,!!inApp]);if(inApp)accounts++;
 }
 return {accounts,queued};
}
