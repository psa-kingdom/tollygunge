import { randomUUID } from 'node:crypto';
import { authorized, operation, jsonBody, audit, OperationError } from '@/lib/operation-api';
import { getDatabase } from '@/lib/database';
import { ensureHistoricalFinanceEvent, historicalFinanceDate, historicalFinanceEvents, historicalFinanceId } from '@/lib/finance-events';
import { validEventDate } from '@/domain/event-date-range';
import { record, uuid, version } from '@/domain/operations';
import { assetInput, eventResourceUrl } from '@/domain/event-engagement';
import { hasPermission } from '@/domain/access';
import { boundedBody } from '@/domain/request-body';
import { MAX_EVENT_MEDIA_BYTES,validateEventMedia } from '@/domain/event-media';
import { eventAssetStorage, privateStorageConfigured } from '@/lib/private-storage';
import { uploadWithCleanup, UploadFailure } from '@/domain/upload-workflow';
export const runtime='nodejs';

async function resourceEvent(value: unknown) {
 const date = typeof value === "string" ? validEventDate(value) : "";
 const id = date ? historicalFinanceId(date) : uuid(value);
 const historicalDate = date || historicalFinanceDate(id);
 if (!historicalDate) return { id, historical: null, publicPage: false };
 const { rows: [published] } = await getDatabase().query(
   `SELECT title,location,deleted_at FROM tpa.historical_event_details
    WHERE source_date=$1 AND source_date<=(now() AT TIME ZONE 'Asia/Kolkata')::date`, [historicalDate],
 );
 if (published?.deleted_at) throw new OperationError("Historical event not found.",404);
 if (published) return { id, publicPage: true, historical: {
   id,date:historicalDate,title:published.title,location:published.location,
   starts_at:`${historicalDate}T12:00:00+05:30`,ends_at:`${historicalDate}T13:00:00+05:30`,
 } };
 const historical = (await historicalFinanceEvents(historicalDate)).find(event => event.id === id);
 if (!historical) throw new OperationError("Historical event not found.",404);
 return { id,historical,publicPage:false };
}
export async function GET(request:Request) {return operation(async()=>{
 const actor=await authorized(request,'events:manage');const {id:eventId,publicPage}=await resourceEvent(new URL(request.url).searchParams.get('eventId'));
 return {publicPage,canManageFinance:hasPermission(actor.roles,'payments:manage'), assets:(await getDatabase().query("SELECT * FROM tpa.event_assets WHERE event_id=$1 AND ($2 OR eligibility<>'finance') ORDER BY uploaded_at DESC",[eventId,hasPermission(actor.roles,'payments:manage')])).rows,
 members:(await getDatabase().query(`SELECT DISTINCT u.id,u.name FROM public."user" u JOIN tpa.people p ON p.user_id=u.id JOIN tpa.memberships m ON m.person_id=p.id ORDER BY u.name,u.id LIMIT 10000`)).rows};
});}
export async function POST(request:Request) {return operation(async()=>{
 const actor=await authorized(request,'events:manage',true);
 let body:Record<string,unknown>,file:File|null=null;
 if(request.headers.get('content-type')?.startsWith('multipart/form-data')) {
  const bytes=await boundedBody(request,MAX_EVENT_MEDIA_BYTES+65536);
  const form=await new Response(bytes as BodyInit,{headers:{'Content-Type':request.headers.get('content-type')!}}).formData();
  body=record(JSON.parse(String(form.get('details'))));const upload=form.get('file');
  if(!(upload instanceof File)) throw new OperationError('Choose a supported document, photo or recording.');file=upload;
 }else body=record(await jsonBody(request));
 const input=assetInput(body), target=await resourceEvent(body.eventId), eventId=target.id, id=body.id?uuid(body.id):randomUUID();
 if(target.historical && ["confirmed","attended"].includes(input.eligibility))
  throw new OperationError("Choose public, members, or selected members for this historical event.");
 if(target.historical && !target.publicPage && input.status==="published" && input.eligibility==="public")
  throw new OperationError("Add the historical event’s public details before publishing a public resource.");
 if(input.eligibility==='finance'&&!hasPermission(actor.roles,'payments:manage')) throw new OperationError('Financial resources require finance permission.',403);
 const url=body.url?eventResourceUrl(body.url):null;
 const replacing=body.replacesId?uuid(body.replacesId):null;
 if(replacing&&(body.id||!file&&!url||Array.isArray(body.links)&&body.links.length>0))throw new OperationError('Choose one new file or link for the replacement.');
 const rawLinks=body.links??[];
 if(!Array.isArray(rawLinks)||rawLinks.length>10) throw new OperationError('Add up to 10 resource links.');
 const links=[...new Set(rawLinks.map(eventResourceUrl))];
 if(links.length && (body.id || url || input.type==='photos')) throw new OperationError('Add links when creating a session resource.');
 let bytes:Uint8Array|undefined;
 if(file) {
  if(file.size>MAX_EVENT_MEDIA_BYTES)throw new OperationError('Choose a recording up to 20 MB.');
  bytes=new Uint8Array(await file.arrayBuffer());
  try{validateEventMedia(bytes,file.type,input.type);}catch(e){throw new OperationError((e as Error).message);}

 }
 if(!body.id&&!file&&!url&&!links.length) throw new OperationError('Choose a file or add an HTTPS resource link.');
 if(file&&url) throw new OperationError('Choose either a file or a link.');
 if(body.id&&file) throw new OperationError('Upload a new resource to replace a file.');
 if(file&&!privateStorageConfigured()) throw new OperationError('Private storage is unavailable.',503);
 const c=await getDatabase().connect();
 try {await c.query('BEGIN');
  if(target.historical) await ensureHistoricalFinanceEvent(c,actor.id,target.historical);
  const event=(await c.query('SELECT * FROM tpa.events WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[eventId])).rows[0];if(!event) throw new OperationError('Event not found.',404);
  if(event.completed_at || event.archived_at || event.status==='cancelled') throw new OperationError('Reopen the event before changing resources.',409);
  if(input.type==='photos' && (url || (file && !['image/jpeg','image/png'].includes(file.type)))) throw new OperationError('Upload event photos as JPEG or PNG files.');
  const previousId=body.id?id:replacing;
  if(previousId){
   const prior=(await c.query('SELECT * FROM tpa.event_assets WHERE id=$1 AND event_id=$2 FOR UPDATE',[previousId,eventId])).rows[0];
   if(!prior)throw new OperationError('Resource not found.',404);
   if(prior.eligibility==='finance'&&!hasPermission(actor.roles,'payments:manage'))throw new OperationError('Financial resources require finance permission.',403);
   if(replacing&&prior.version!==version(body.replacesVersion))throw new OperationError('Resource changed. Reload before replacing.',409);
   if(body.id&&prior.content_type){const allowed=input.type==='photos'?['image/jpeg','image/png']:input.type==='audio'?['audio/mpeg','audio/wav']:input.type==='video'?['video/mp4']:null;if(allowed&&!allowed.includes(prior.content_type))throw new OperationError('Upload a new version when changing the file type.');}
  }

  if(input.selectedMembers.length && (await c.query(`SELECT DISTINCT p.user_id FROM tpa.people p JOIN tpa.memberships m ON m.person_id=p.id WHERE p.user_id=ANY($1::text[])`,[input.selectedMembers])).rowCount!==input.selectedMembers.length) throw new OperationError('Select existing member accounts.');
  const values=[eventId,input.title,input.description,input.type,input.status,input.eligibility,input.selectedMembers,actor.id,id];
  const insert=async(assetId:string,title:string,resourceFile:File|null,resourceUrl:string|null)=>{
   const {rows:[row]}=await c.query(`INSERT INTO tpa.event_assets(event_id,title,description,type,status,eligibility,selected_members,updated_by,id,content_type,byte_size,url,replaces_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
    [eventId,title,input.description,input.type,input.status,input.eligibility,input.selectedMembers,actor.id,assetId,resourceFile?.type??null,resourceFile?.size??null,resourceUrl,replacing]);
   await audit(c,actor.id,'event.asset_saved',assetId);
   return row;
  };
  const persist=async()=>{
   if(!body.id){
    let row=file||url ? await insert(id,input.title,file,url) : undefined;
    for(const [index,link] of links.entries()){
     const suffix=links.length>1||file ? ` (Link ${index+1})` : '';
     const entry=await insert(row?randomUUID():id,input.title.slice(0,120-suffix.length)+suffix,null,link);
     row??=entry;
    }
    if(replacing)await c.query("UPDATE tpa.event_assets SET status='archived',version=version+1,updated_by=$2,updated_at=now() WHERE id=$1",[replacing,actor.id]);
    return row;
   }
   const row=(await c.query(`UPDATE tpa.event_assets SET title=$2,description=$3,type=$4,status=$5,eligibility=$6,selected_members=$7,updated_by=$8,version=version+1,updated_at=now() WHERE event_id=$1 AND id=$9 AND version=$10 RETURNING *`,[...values,version(body.version)])).rows[0];
   if(!row) throw new OperationError('Resource changed. Reload first.',409);
   await audit(c,actor.id,'event.asset_saved',id);return row;
  };
  if(file) {
   let saved;
   await uploadWithCleanup({store:()=>eventAssetStorage(id,'store',bytes!,file!.type),persist:async()=>{saved=await persist();await c.query('COMMIT');},remove:()=>eventAssetStorage(id,'remove')});
   return saved;
  }
  const row=await persist();await c.query('COMMIT');return row;
 }catch(error){await c.query('ROLLBACK');
  if(error instanceof UploadFailure) {
   if(error.cleanupFailed) await getDatabase().query("INSERT INTO tpa.audit_events(actor_user_id,action,entity_id) VALUES($1,'event.asset_cleanup_required',$2)",[actor.id,id]);
   throw new OperationError('Resource upload did not complete. Please try again later.',503);
  }
  throw error;
 }finally{c.release();}
});}
