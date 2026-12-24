import { authorized, operation, transaction, jsonBody, audit, OperationError } from "@/lib/operation-api";
import { uuid,version } from "@/domain/operations";
import { ribbonSettings } from "@/domain/event-ribbon";
export async function GET(request:Request){return operation(async()=>{
 await authorized(request,"events:manage");const id=uuid(new URL(request.url).searchParams.get("eventId"));
 return transaction(async c=>{
  const event=(await c.query("SELECT id,status,visibility,starts_at,ends_at FROM tpa.events WHERE id=$1 AND deleted_at IS NULL",[id])).rows[0];
  if(!event)throw new OperationError("Event not found.",404);
  return {event,settings:(await c.query("SELECT * FROM tpa.homepage_event_ribbons WHERE event_id=$1",[id])).rows[0]??null};
 });
});}
export async function POST(request:Request){return operation(async()=>{
 const actor=await authorized(request,"events:manage",true),body=await jsonBody(request),id=uuid(body.eventId),expected=version(body.version??0);
 const settings=ribbonSettings(body);
 return transaction(async c=>{
  const event=(await c.query("SELECT id,starts_at,ends_at,status,visibility FROM tpa.events WHERE id=$1 AND deleted_at IS NULL FOR SHARE",[id])).rows[0];
  if(!event)throw new OperationError("Event not found.",404);
  if(settings.enabled && settings.startsAt && new Date(settings.startsAt)>=new Date(event.starts_at))throw new OperationError("Start an upcoming-event ribbon before the event begins.");
  const prior=(await c.query("SELECT version FROM tpa.homepage_event_ribbons WHERE event_id=$1 FOR UPDATE",[id])).rows[0];
  if((prior?.version??0)!==expected)throw new OperationError("Ribbon settings changed. Reload before saving.",409);
  if(prior)await c.query("UPDATE tpa.homepage_event_ribbons SET enabled=$2,starts_at=$3,ends_at=$4,priority=$5,updated_by=$6,updated_at=now(),version=version+1 WHERE event_id=$1",[id,settings.enabled,settings.startsAt,settings.endsAt,settings.priority,actor.id]);
  else await c.query("INSERT INTO tpa.homepage_event_ribbons(event_id,enabled,starts_at,ends_at,priority,updated_by) VALUES($1,$2,$3,$4,$5,$6)",[id,settings.enabled,settings.startsAt,settings.endsAt,settings.priority,actor.id]);
  await audit(c,actor.id,"event.ribbon_updated",id);return {saved:true};
 });
});}
