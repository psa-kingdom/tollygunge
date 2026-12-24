import { invitationMessage } from "@/domain/event-invitations";
import { authorized,operation,transaction,jsonBody,OperationError } from "@/lib/operation-api";
import { getDatabase } from "@/lib/database";
import { uuid } from "@/domain/operations";
import { invitationAccountAllowed,personalEventInvitations } from "@/lib/event-invitation-access";
export async function GET(request:Request){return operation(async()=>{
 const actor=await authorized(request),rows=await personalEventInvitations(getDatabase(),actor.id);
 return {invitations:rows.map(row=>({...row,message:invitationMessage(row,{...row,id:row.event_id},row,process.env.BETTER_AUTH_URL!).text})),name:actor.name};
});}
export async function POST(request:Request){return operation(async()=>{
 const actor=await authorized(request,undefined,true),body=await jsonBody(request),id=uuid(body.id);
 return transaction(async c=>{
  const invitation=(await c.query("SELECT r.id,r.user_id,r.account_published_at,p.event_id FROM tpa.event_invitation_recipients r JOIN tpa.event_invitation_plans p ON p.id=r.plan_id JOIN tpa.events e ON e.id=p.event_id AND p.approved_event_version=e.version WHERE r.id=$1 FOR UPDATE OF r",[id])).rows[0];
  if(!invitation||invitation.user_id!==actor.id||!invitation.account_published_at||!await invitationAccountAllowed(c,actor.id,invitation.event_id))throw new OperationError("Invitation not found.",404);
  await c.query("UPDATE tpa.event_invitation_recipients SET seen_at=coalesce(seen_at,now()) WHERE id=$1",[id]);return {read:true};
 });
});}
