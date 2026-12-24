import { hasPermission } from "@/domain/access";
import { invitationInput,invitationDefaults,invitationMessage,noticeDelivery } from "@/domain/event-invitations";
import { uuid,version } from "@/domain/operations";
import { getDatabase } from "@/lib/database";
import { authorized,operation,transaction,jsonBody,OperationError,audit } from "@/lib/operation-api";
import { invitationAudience,invitationEvent,invitationFingerprint,invitationReviewToken,verifyInvitationReview,releaseInvitations,type InvitationPlan } from "@/lib/event-invitations";
export async function GET(request:Request){return operation(async()=>{
 const actor=await authorized(request,"events:manage"),query=new URL(request.url).searchParams,id=uuid(query.get("eventId")),db=getDatabase();
 const event=await invitationEvent(db,id),plan=(await db.query("SELECT * FROM tpa.event_invitation_plans WHERE event_id=$1",[id])).rows[0] as InvitationPlan|undefined;
 const audience=query.get("audience")==="everyone"?"everyone":query.get("audience")==="accounts"?"accounts":query.get("audience")==="registrants"?"registrants":plan?.audience??"everyone";
 const candidates=await invitationAudience(db,event,audience);
 const recipients=plan?(await db.query(`SELECT r.*,m.status AS mail_status,m.reason,m.available_at,m.provider_id,
  coalesce((SELECT jsonb_agg(type) FROM tpa.onboarding_mail_events WHERE provider_id=m.provider_id),'[]') AS provider_events
  FROM tpa.event_invitation_recipients r LEFT JOIN tpa.onboarding_mail m ON m.id=r.mail_id WHERE r.plan_id=$1 ORDER BY r.name,r.id`,[plan.id])).rows.map(r=>({...r,email_status:noticeDelivery(r.mail_status,r.reason,r.provider_events)})):[];
 const worker=(await db.query("SELECT status,quota,quota_checked_at,heartbeat_at FROM tpa.email_worker_state WHERE id='email'")).rows[0]??null;
 return {event,plan,candidates,recipients,worker,defaults:invitationDefaults,canRelease:hasPermission(actor.roles,"communications:manage"),history:plan?(await db.query("SELECT action,details,created_at FROM tpa.event_invitation_history WHERE plan_id=$1 ORDER BY created_at DESC LIMIT 20",[plan.id])).rows:[]};
});}
export async function POST(request:Request){return operation(async()=>{
 const actor=await authorized(request,"events:manage",true),body=await jsonBody(request,512000),id=uuid(body.eventId),expected=version(body.version??0);
 if(!["save","review","release","pause"].includes(body.action))throw new OperationError("Choose save, review, release or pause.");
 if(["release","pause"].includes(body.action)&&!hasPermission(actor.roles,"communications:manage"))throw new OperationError("Releasing or pausing invitations requires event and communications permissions.",403);
 return transaction(async c=>{
  const event=await invitationEvent(c,id,true),prior=(await c.query("SELECT * FROM tpa.event_invitation_plans WHERE event_id=$1 FOR UPDATE",[id])).rows[0] as InvitationPlan|undefined;
  if((prior?.version??0)!==expected)throw new OperationError("Invitation plan changed. Reload before continuing.",409);
  if(body.action==="save"){
   const input=invitationInput(body),people=await invitationAudience(c,event,input.audience);
   if(input.selectedKeys.some(key=>!people.some(p=>p.key===key)))throw new OperationError("A selected recipient changed. Reload the audience.",409);
   if(prior?.released_at&&((prior.audience!==input.audience&&input.audience!=="everyone")||prior.in_app!==input.inApp||prior.email!==input.email||prior.subject!==input.subject||prior.body!==input.body))throw new OperationError("Released invitation content is fixed. Use Announcements for a different event update.",409);
   const fingerprint=invitationFingerprint(event,people,input);
   const values=[id,input.audience,input.inApp,input.email,input.subject,input.body,input.selectedKeys,event.version,fingerprint,actor.id];
   const saved=prior?(await c.query("UPDATE tpa.event_invitation_plans SET audience=$2,in_app=$3,email=$4,subject=$5,body=$6,selected_keys=$7,event_version=$8,review_fingerprint=$9,updated_by=$10,updated_at=now(),status=CASE WHEN released_at IS NULL THEN 'draft' ELSE 'paused' END,version=version+1 WHERE event_id=$1 RETURNING *",values)).rows[0]
    :(await c.query("INSERT INTO tpa.event_invitation_plans(event_id,audience,in_app,email,subject,body,selected_keys,event_version,review_fingerprint,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) RETURNING *",values)).rows[0];
   await c.query("INSERT INTO tpa.event_invitation_history(plan_id,actor_id,action,details) VALUES($1,$2,'draft_saved',$3)",[saved.id,actor.id,{selected:input.selectedKeys.length}]);await audit(c,actor.id,"event.invitation_draft_saved",saved.id);return {saved:true};
  }
  if(!prior)throw new OperationError("Save an invitation plan first.",409);
  if(body.action==="pause"){
   await c.query("UPDATE tpa.event_invitation_plans SET status='paused',updated_by=$2,updated_at=now(),version=version+1 WHERE id=$1",[prior.id,actor.id]);
   await c.query("INSERT INTO tpa.event_invitation_history(plan_id,actor_id,action) VALUES($1,$2,'paused')",[prior.id,actor.id]);await audit(c,actor.id,"event.invitations_paused",prior.id);return {paused:true};
  }
  const input=invitationInput({audience:prior.audience,inApp:prior.in_app,email:prior.email,subject:prior.subject,body:prior.body,selectedKeys:prior.selected_keys}),people=await invitationAudience(c,event,prior.audience),fingerprint=invitationFingerprint(event,people,input);
  if(prior.event_version!==event.version||prior.review_fingerprint!==fingerprint)throw new OperationError("Event or recipients changed. Save and review the audience again.",409);
  const selected=people.filter(p=>prior.selected_keys.includes(p.key));if(!selected.length)throw new OperationError("Select recipients before reviewing.");
  const releasedKeys=new Set((await c.query("SELECT recipient_key FROM tpa.event_invitation_recipients WHERE plan_id=$1",[prior.id])).rows.map(r=>r.recipient_key));
  const pending=selected.filter(p=>!releasedKeys.has(p.key));
  if(body.action==="review")return {reviewToken:invitationReviewToken(actor.id,prior,fingerprint),count:pending.length,accounts:prior.in_app?pending.filter(p=>p.accountAvailable).length:0,email:prior.email?pending.filter(p=>p.emailAllowed).length:0,sample:pending.slice(0,3).map(p=>({name:p.name,...invitationMessage(prior,event,p,process.env.BETTER_AUTH_URL!)})),excluded:pending.filter(p=>!(prior.in_app&&p.accountAvailable)&&!(prior.email&&p.emailAllowed)).map(p=>({name:p.name,reason:p.emailReason??"no_eligible_channel"}))};
  verifyInvitationReview(body.reviewToken,actor.id,prior,fingerprint);
  const result=await releaseInvitations(c,prior,event,people);
  await c.query("UPDATE tpa.event_invitation_plans SET status='active',approved_event_version=event_version,released_at=coalesce(released_at,now()),released_by=coalesce(released_by,$2),updated_by=$2,updated_at=now(),version=version+1 WHERE id=$1",[prior.id,actor.id]);
  await c.query("INSERT INTO tpa.event_invitation_history(plan_id,actor_id,action,details) VALUES($1,$2,'released',$3)",[prior.id,actor.id,result]);await audit(c,actor.id,"event.invitations_released",prior.id);return result;
 });
});}
