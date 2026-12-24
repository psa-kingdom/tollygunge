import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHmac } from "node:crypto";
import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { openSync, closeSync } from "node:fs";
import { Pool } from "pg";
import {createServer} from "node:http";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {PNG} from "pngjs";
import {build} from "esbuild";
import {invitationDefaults} from "../src/domain/event-invitations";
import { chromium, expect } from "@playwright/test";
import { syntheticEnvironment } from "./launch-test-safety.mjs";
import { tablePermissions, columnPermissions, sequencePermissions, quoteIdentifier as q, quoteObject as qo } from "./security/database-permissions.mjs";

const maintenance = new URL(process.env.DATABASE_URL || "");
assert.ok(["postgres:", "postgresql:"].includes(maintenance.protocol));
assert.equal(maintenance.hostname, "127.0.0.1"); assert.ok(["55439", "55479"].includes(maintenance.port));
assert.equal(maintenance.pathname, "/postgres"); assert.ok(["tpa_qa", "postgres"].includes(maintenance.username)); assert.ok(!maintenance.search && !maintenance.hash);
const root = new Pool({ connectionString: maintenance.href, ssl: false });
const name = "tpa_acceptance_event_" + randomUUID().replaceAll("-", ""), url = new URL(maintenance); url.pathname = "/" + name;
const db = new Pool({ connectionString: url.href, ssl: false }), base = "http://127.0.0.1:3199";
const output = process.env.TPA_EVENT_QA_OUTPUT || ".local/event-experience";
await mkdir(output, { recursive: true });
const env = await syntheticEnvironment(process.env, process.cwd());
Object.assign(env, { DATABASE_URL: url.href, TPA_DATABASE_NAME: name, BETTER_AUTH_URL: base, TPA_DEPLOYMENT_ENV: "local" });
if (process.env.TPA_NEXT_DIST_DIR) { assert.match(process.env.TPA_NEXT_DIST_DIR, /^\.next-finance-[a-z0-9-]+$/); env.TPA_NEXT_DIST_DIR = process.env.TPA_NEXT_DIST_DIR; }
const evidence: string[] = [], cookies: string[] = [], users: string[] = [], roles: string[] = [], rolePasswords: string[] = [];
const objects=new Map<string,Buffer>();let failStorage=false;
const storage=createServer(async(req,res)=>{const key=req.url!.split('?')[0];if(req.method==='PUT'){if(failStorage){res.writeHead(500,{'Content-Type':'application/xml'});res.end('<Error><Code>InternalError</Code></Error>');return;}const chunks=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));objects.set(key,Buffer.concat(chunks));res.writeHead(200);res.end();}else if(req.method==='DELETE'){objects.delete(key);res.writeHead(204);res.end();}else if(req.method==='GET'){const bytes=objects.get(key);if(!bytes){res.writeHead(404);res.end();return;}res.writeHead(200,{'Content-Length':bytes.length});res.end(bytes);}else{res.writeHead(405);res.end();}});
await new Promise<void>(r=>storage.listen(0,'127.0.0.1',r));const storagePort=(storage.address() as {port:number}).port;
const shim=resolve(output,'storage-shim.cjs');await writeFile(shim,`const https=require('node:https'),http=require('node:http');const original=https.request;https.request=function(options,callback){if((options.hostname??options.host)?.endsWith('.r2.cloudflarestorage.com'))return http.request({...options,hostname:'127.0.0.1',host:undefined,port:${storagePort},protocol:'http:',agent:undefined},callback);return original.apply(this,arguments);};`);
Object.assign(env,{R2_ACCOUNT_ID:'0'.repeat(32),R2_ACCESS_KEY_ID:'synthetic-access',R2_SECRET_ACCESS_KEY:'synthetic-secret',R2_BUCKET_NAME:'tpa-private-documents',AWS_MAX_ATTEMPTS:'1',NODE_OPTIONS:'--require '+JSON.stringify(shim)});
let workerDb:Pool|undefined;
let server: ReturnType<typeof spawn> | undefined, browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const pass = (message: string) => { evidence.push(message); console.log("PASS " + message); };
try {
  await root.query("CREATE DATABASE " + q(name));
  for (const file of (await readdir("migrations")).filter(file => file.endsWith(".sql")).sort()) await db.query(await readFile("migrations/" + file, "utf8"));
  // Same reviewed grants as the production-role rehearsal, scoped to this owned disposable DB.
  // The extra native-QA port never changes the security runner's existing 55439 guard.
  for (const kind of ["web", "email", "import"] as const) {
    const role = "eventqa_" + randomBytes(8).toString("hex"); roles.push(role); const password = randomBytes(24).toString("hex"); rolePasswords.push(password);
    await root.query(`CREATE ROLE ${q(role)} LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT`);
    await db.query(`GRANT CONNECT ON DATABASE ${q(name)} TO ${q(role)}`);
    await db.query(`GRANT USAGE ON SCHEMA public,tpa TO ${q(role)}`);
    for (const [table, verbs] of Object.entries(tablePermissions[kind])) await db.query(`GRANT ${verbs.join(",")} ON TABLE ${qo(table)} TO ${q(role)}`);
    for (const sequence of sequencePermissions[kind]) await db.query(`GRANT USAGE ON SEQUENCE ${qo(sequence)} TO ${q(role)}`);
    for (const [table, verbs] of Object.entries(columnPermissions[kind])) for (const [verb, columns] of Object.entries(verbs)) await db.query(`GRANT ${verb} (${columns.map(q).join(",")}) ON ${qo(table)} TO ${q(role)}`);
    for (const table of ["ledger_groups", "ledger_account_profiles", "accounting_voucher_details"]) {
      const privilege = (await db.query("SELECT has_table_privilege($1,$2,'SELECT') AS readable,has_table_privilege($1,$2,'DELETE') AS deletable", [role, "tpa." + table])).rows[0];
      assert.equal(privilege.readable, kind === "web"); assert.equal(privilege.deletable, false);
    }
  }
  const webUrl = new URL(url); webUrl.username = roles[0]; webUrl.password = rolePasswords[0]; env.DATABASE_URL = webUrl.href;
  for (const [index, role] of ["super_administrator", "event_operator", "", "", "communications_operator", ""].entries()) {
    const actor = randomUUID(), token = randomBytes(24).toString("hex"); users.push(actor);
    await db.query('INSERT INTO public."user"(id,name,email,"emailVerified") VALUES($1,$2,$3,true)', [actor, "Synthetic event actor " + index, `event-${index}@example.invalid`]);
    if (role) await db.query("INSERT INTO tpa.staff_roles(user_id,role) VALUES($1,$2)", [actor, role]);
    await db.query('INSERT INTO public."session"(id,token,"userId","expiresAt","updatedAt") VALUES($1,$2,$3,now()+interval \'2 hours\',now())', [randomUUID(), token, actor]);
    cookies.push(encodeURIComponent(token + "." + createHmac("sha256", env.BETTER_AUTH_SECRET!).update(token).digest("base64")));
  }
  await db.query("INSERT INTO tpa.account_invitation_holds(user_id) VALUES($1)",[users[5]]);
  await db.query("INSERT INTO tpa.newsletter_consents(user_id,subscribed,source) VALUES($1,true,'synthetic_event_qa')",[users[2]]);
  const workerUrl=new URL(url);workerUrl.username=roles[1];workerUrl.password=rolePasswords[1];workerDb=new Pool({connectionString:workerUrl.href,ssl:false});
  const log = openSync(output + "/event-server.log", "w");
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", "3199"], { env, stdio: ["ignore", log, log] }); closeSync(log);
  let ready = false;
  for (let i = 0; i < 90; i++) { if (server.exitCode !== null) throw Error("Synthetic server exited"); try { if ((await fetch(base + "/api/health")).ok) { ready = true; break; } } catch {} await new Promise(resolve => setTimeout(resolve, 500)); }
  assert.ok(ready);
  async function request(path: string, body?: object, actor = 0, status = 200) {
    const response = await fetch(base + path, { method: body ? "POST" : "GET", headers: { cookie: "better-auth.session_token=" + cookies[actor], origin: base, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const result = await response.json(); assert.equal(response.status, status, `${path}: ${JSON.stringify(result)}`); return result;
  }
  const eventsPath="/api/staff/event-invitations",ribbonPath="/api/staff/event-ribbon";
  const study=await createEvent("Synthetic study-circle workshop","CA CP Study Circle",1),association=await createEvent("Synthetic association workshop","TPA",2),ui=await createEvent("Synthetic browser event","CA CP Study Circle",3);
  async function createEvent(title:string,organiser:string,days:number,visibility="public"){
   const id=randomUUID();await db.query("INSERT INTO tpa.events(id,title,description,location,starts_at,ends_at,capacity,status,updated_by,visibility,speakers,organiser,fee_paise) VALUES($1,$2,'Synthetic event description','Synthetic hall',$3,$4,100,'published',$5,$6,'[]',$7,0)",[id,title,new Date(Date.now()+days*86400000),new Date(Date.now()+days*86400000+3600000),users[0],visibility,organiser]);return (await db.query("SELECT * FROM tpa.events WHERE id=$1",[id])).rows[0];
  }
  for(const path of [eventsPath+"?eventId="+study.id,ribbonPath+"?eventId="+study.id]){assert.equal((await fetch(base+path)).status,401);await request(path,undefined,2,403);}
  assert.equal((await fetch(base+ribbonPath,{method:"POST",headers:{cookie:"better-auth.session_token="+cookies[0],origin:"https://example.invalid","content-type":"application/json"},body:JSON.stringify({eventId:study.id})})).status,403);
  const ribbonHtml=async()=>((await(await fetch(base)).text()).match(/<aside[^>]*aria-label="Upcoming event"[\s\S]*?<\/aside>/)?.[0]||"");
  assert.ok((await ribbonHtml()).includes("Tollygunge CA CPE Study Circle of EIRC of ICAI"));
  await request(ribbonPath,{eventId:association.id,version:0,enabled:true,priority:50,startsAt:new Date(Date.now()+3600000).toISOString(),endsAt:null});
  assert.ok((await ribbonHtml()).includes(study.title));
  await request(ribbonPath,{eventId:association.id,version:1,enabled:true,priority:50,startsAt:null,endsAt:null});assert.ok((await ribbonHtml()).includes(association.title));
  await request(ribbonPath,{eventId:association.id,version:1,enabled:false,priority:0},0,409);
  await request(ribbonPath,{eventId:association.id,version:2,enabled:false,priority:0});assert.ok((await ribbonHtml()).includes(study.title));
  assert.equal((await db.query("SELECT version FROM tpa.events WHERE id=$1",[association.id])).rows[0].version,1);assert.equal((await db.query("SELECT count(*)::int n FROM tpa.onboarding_mail")).rows[0].n,0);
  pass("Authenticated, same-origin and stale-version controls hold; canonical organiser labels and independently scheduled/prioritised ribbons leave event versions, payment keys and mail untouched");

  await db.query("INSERT INTO tpa.event_registrations(id,event_id,user_id,status,payment_status) VALUES(gen_random_uuid(),$1,$2,'registered','not_required')",[study.id,users[2]]);
  async function imported(eventId:string,identity:string,email:string,name:string){await db.query("INSERT INTO tpa.event_participant_overrides(event_key,identity,data,updated_by) VALUES($1,$2,$3,$4)",[eventId,identity,{name,email,phone:"",number:"",plan:"",organisation:"",registrationStatus:"registered",attendance:"Not recorded",source:"imported"},users[0]]);}
  await imported(study.id,"synthetic-import-1","event-3@example.invalid","Synthetic event actor 3");await imported(study.id,"synthetic-import-2","outside@example.invalid","Synthetic outside registrant");
  async function state(id:string){return request(eventsPath+"?eventId="+id);}
  async function savePlan(eventId:string,audience="everyone",selectedKeys?:string[],email=true,inApp=true){const s=await request(eventsPath+"?eventId="+eventId+"&audience="+audience);const keys=selectedKeys??s.candidates.filter((p:{emailAllowed:boolean;accountAvailable:boolean})=>email&&p.emailAllowed||inApp&&p.accountAvailable).map((p:{key:string})=>p.key);await request(eventsPath,{action:"save",eventId,version:s.plan?.version??0,audience,inApp,email,...invitationDefaults,selectedKeys:keys});return state(eventId);}
  async function release(eventId:string){const s=await state(eventId),review=await request(eventsPath,{action:"review",eventId,version:s.plan.version});return request(eventsPath,{action:"release",eventId,version:s.plan.version,reviewToken:review.reviewToken});}
  let current=await savePlan(study.id,"registrants");assert.equal(current.candidates.length,3);assert.equal(current.recipients.length,0);assert.equal((await db.query("SELECT count(*)::int n FROM tpa.onboarding_mail")).rows[0].n,0);assert.equal((await request("/api/member/event-invitations",undefined,2)).invitations.length,0);
  const operatorReview=await request(eventsPath,{action:"review",eventId:study.id,version:current.plan.version},1);
  await request(eventsPath,{action:"release",eventId:study.id,version:current.plan.version,reviewToken:operatorReview.reviewToken},1,403);
  await request(eventsPath,{action:"release",eventId:study.id,version:current.plan.version,reviewToken:"invalid"},0,409);
  await assert.rejects(workerDb.query("UPDATE tpa.event_invitation_plans SET status='active'"),/permission denied/);
  await assert.rejects(workerDb.query("UPDATE tpa.event_invitation_plans SET updated_at=now()"),/versions are controlled/);
  const initialRelease=await release(study.id);assert.equal(initialRelease.accounts,2);assert.equal(initialRelease.queued,3);
  const duplicateRelease=await release(study.id);assert.equal(duplicateRelease.queued,0);assert.equal(duplicateRelease.accounts,0);assert.equal((await state(study.id)).recipients.length,3);
  const own=(await request("/api/member/event-invitations",undefined,2)).invitations;assert.equal(own.length,1);assert.equal(own[0].name,"Synthetic event actor 2");assert.equal(own[0].seen_at,null);
  await request("/api/member/event-invitations",{id:own[0].id},3,404);await request("/api/member/event-invitations",{id:own[0].id},2);assert.ok((await request("/api/member/event-invitations",undefined,2)).invitations[0].seen_at);
  await assert.rejects(db.query("UPDATE tpa.event_invitation_recipients SET email='other@example.invalid' WHERE id=$1",[own[0].id]),/immutable/);
  pass("Drafts send nothing; imported/registered recipients link only to their own accounts, explicit permission/review release is deduplicated, and read acknowledgement cannot cross accounts or rewrite receipts");

  const workerFile=resolve(output,"invitation-worker.mjs");await build({stdin:{contents:"export {runOnboardingTick,recordOnboardingEvent} from './src/lib/onboarding-delivery';export {EmailProviderError} from './src/lib/email-provider';export {sealMail} from './src/lib/onboarding-mail';",resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"node",format:"esm",target:"node24",outfile:workerFile,external:["pg"],banner:{js:"import{createRequire}from'node:module';const require=createRequire(import.meta.url);"}});
  const worker=await import(pathToFileURL(workerFile).href);process.env.ONBOARDING_ENABLED="true";
  const sendingEnv={...env,TPA_MAIL_SINK:"false",ONBOARDING_ENABLED:"true",RESEND_API_KEY:"synthetic-not-a-real-key",RESEND_RECEIVING_API_KEY:"synthetic-not-a-real-key",RESEND_DOMAIN_VERIFIED:"true"};
  let calls=0,quotaUsed=100;const reset=new Date(Date.now()+3600000).toISOString();
  const deps={quota:async()=>({daily:{used:quotaUsed,limit:100,resets_at:reset},monthly:{used:quotaUsed,limit:3000,resets_at:reset}}),request:async(_path:string,_key:string,payload:Record<string,unknown>)=>{assert.equal(payload.invitationEventVersion,undefined);calls++;return {id:"synthetic-provider-"+calls};}};
  await worker.runOnboardingTick(workerDb,sendingEnv,deps);assert.equal(calls,0);assert.equal((await db.query("SELECT count(*)::int n FROM tpa.onboarding_mail WHERE kind='event_invitation' AND reason='quota_wait' AND attempts=0")).rows[0].n,3);
  quotaUsed=80;await db.query("INSERT INTO tpa.onboarding_mail(id,dedupe,user_id,recipient,kind,payload) VALUES($1,'synthetic-auth-priority',$2,$3,'verification',$4)",[randomUUID(),users[2],"event-2@example.invalid",worker.sealMail({subject:"Synthetic auth",text:"Synthetic verification",html:"<p>Synthetic verification</p>"},env.BETTER_AUTH_SECRET)]);
  await worker.runOnboardingTick(workerDb,sendingEnv,deps);assert.equal(calls,1);
  current=await state(study.id);await request(eventsPath,{action:"pause",eventId:study.id,version:current.plan.version});quotaUsed=0;await db.query("UPDATE tpa.onboarding_mail SET available_at=now() WHERE kind='event_invitation'");await worker.runOnboardingTick(workerDb,sendingEnv,deps);assert.equal(calls,1);
  await release(study.id);for(let i=0;i<3;i++)await worker.runOnboardingTick(workerDb,sendingEnv,deps);assert.equal(calls,4,JSON.stringify((await db.query("SELECT kind,status,reason,attempts,available_at,first_attempt_at FROM tpa.onboarding_mail")).rows));
  current=await state(study.id);assert.equal(current.recipients.filter((r:{email_status:string})=>r.email_status==="accepted").length,3);
  const providerId=current.recipients[0].provider_id;await worker.recordOnboardingEvent(workerDb,"synthetic-delay",{type:"email.delivery_delayed",data:{email_id:providerId}});assert.equal((await state(study.id)).recipients.find((r:{provider_id:string})=>r.provider_id===providerId).email_status,"delayed");
  await worker.recordOnboardingEvent(workerDb,"synthetic-delivery",{type:"email.delivered",data:{email_id:providerId}});assert.equal((await state(study.id)).recipients.find((r:{provider_id:string})=>r.provider_id===providerId).email_status,"delivered");
  await imported(study.id,"synthetic-late","late@example.invalid","Synthetic late registrant");current=await state(study.id);assert.equal(current.candidates.length,4);assert.equal(current.recipients.length,3);assert.ok(!current.plan.selected_keys.includes(current.candidates.find((p:{email:string})=>p.email==="late@example.invalid").key));
  const late=current.candidates.find((p:{email:string})=>p.email==="late@example.invalid");await savePlan(study.id,"registrants",[late.key]);await release(study.id);
  await worker.runOnboardingTick(workerDb,sendingEnv,{...deps,request:async()=>{throw new worker.EmailProviderError(true,false,"rate_limited",new Date(reset));}});
  const waiting=(await db.query("SELECT * FROM tpa.onboarding_mail WHERE recipient='late@example.invalid'")).rows[0];assert.equal(waiting.status,"queued");assert.equal(waiting.reason,"quota_wait");assert.equal(waiting.attempts,0);assert.equal(waiting.first_attempt_at,null);
  await db.query("UPDATE tpa.onboarding_mail SET available_at=now() WHERE id=$1",[waiting.id]);await worker.runOnboardingTick(workerDb,sendingEnv,deps);assert.equal(calls,5);
  pass("Restricted mail worker waits for quota, preserves security-mail reserve, pauses/resumes without duplicates, distinguishes accepted/delayed/delivered, and rate-limit retries do not consume failure attempts; late registrants remain unselected");

  const accountCandidates=(await request(eventsPath+"?eventId="+association.id+"&audience=accounts")).candidates;
  assert.equal(accountCandidates.find((p:{userId:string})=>p.userId===users[5]).accountAvailable,false);
  await savePlan(association.id,"accounts",["account:"+users[2],"account:"+users[3]]);const accountsRelease=await release(association.id);assert.equal(accountsRelease.accounts,2);assert.equal(accountsRelease.queued,1);
  await db.query("UPDATE tpa.newsletter_consents SET subscribed=false WHERE user_id=$1",[users[2]]);await worker.runOnboardingTick(workerDb,sendingEnv,deps);assert.equal(calls,5);assert.equal((await state(association.id)).recipients.find((r:{user_id:string})=>r.user_id===users[2]).reason,"email_consent_changed");
  const privateEvent=await createEvent("Synthetic restricted event","TPA",4,"members");assert.equal((await request(eventsPath+"?eventId="+privateEvent.id+"&audience=accounts")).candidates.length,0);
  assert.equal((await fetch(base+"/api/public/events/"+privateEvent.id)).status,404);
  pass("Account invitations respect held accounts, member-only visibility and promotional consent; revoking email consent blocks mail while independently released account invitations remain personalized");

  const png=new PNG({width:200,height:300});png.data.fill(220);const pngBytes=new Uint8Array(PNG.sync.write(png));
  await db.query("INSERT INTO tpa.event_banners(event_id,content_type,image) VALUES($1,'image/png',$2)",[ui.id,Buffer.from(pngBytes)]);
  async function upload(title:string,type:string,mime:string,bytes:Uint8Array,extra:Record<string,unknown>={},expected=200){const form=new FormData();form.set("details",JSON.stringify({eventId:ui.id,title,type,description:"Synthetic resource",status:"published",eligibility:"public",selectedMembers:[],...extra}));form.set("file",new Blob([new Uint8Array(bytes)],{type:mime}),type==="photos"?"photo.png":"resource.bin");const r=await fetch(base+"/api/staff/event-assets",{method:"POST",headers:{cookie:"better-auth.session_token="+cookies[0],origin:base},body:form});const result=await r.json();assert.equal(r.status,expected,JSON.stringify(result));return result;}
  const photo1=await upload("Synthetic first gallery photo","photos","image/png",pngBytes),photo2=await upload("Synthetic second gallery photo","photos","image/png",pngBytes);
  let publicUi=await request("/api/public/events/"+ui.id);assert.equal(publicUi.resources.length,2);
  failStorage=true;await upload("Failed replacement","photos","image/png",pngBytes,{replacesId:photo1.id,replacesVersion:1},503);failStorage=false;
  assert.equal((await db.query("SELECT status FROM tpa.event_assets WHERE id=$1",[photo1.id])).rows[0].status,"published");assert.ok([...objects.keys()].some(key=>key.endsWith("/event-assets/"+photo1.id)));
  const replacement=await upload("Synthetic replacement photo","photos","image/png",pngBytes,{replacesId:photo1.id,replacesVersion:1});assert.notEqual(replacement.id,photo1.id);assert.equal((await db.query("SELECT status FROM tpa.event_assets WHERE id=$1",[photo1.id])).rows[0].status,"archived");assert.ok([...objects.keys()].some(key=>key.endsWith("/event-assets/"+photo1.id)));
  publicUi=await request("/api/public/events/"+ui.id);assert.deepEqual(publicUi.resources.map((r:{id:string})=>r.id).sort(),[replacement.id,photo2.id].sort());
  const videoBytes=new Uint8Array(24);videoBytes.set(new TextEncoder().encode("ftyp"),4);const video=await upload("Synthetic video signature fixture","video","video/mp4",videoBytes);const mediaResponse=await fetch(base+`/api/event-assets/${video.id}?view=media`);assert.equal(mediaResponse.status,200);assert.equal(mediaResponse.headers.get("content-type"),"video/mp4");assert.ok(mediaResponse.headers.get("content-disposition")?.startsWith("inline"));
  await upload("Invalid video","video","video/mp4",new Uint8Array(24),{},400);
  await request("/api/staff/event-assets",{eventId:ui.id,title:"Synthetic recording link",description:"",type:"recording",status:"published",eligibility:"public",selectedMembers:[],url:"https://www.youtube.com/watch?v=example-session"});
  await request("/api/staff/event-assets",{eventId:ui.id,title:"Invalid resource link",type:"recording",status:"published",eligibility:"public",url:"http://example.invalid/video"},0,400);
  pass("Multiple gallery photos append independently; failed replacement preserves original row/object; successful replacement archives without deleting originals; media MIME/signature and safe HTTPS-link controls remain scoped");

  if(process.argv.includes("--browser")){
   browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:"reduce"});await context.addCookies([{name:"better-auth.session_token",value:cookies[0],url:base}]);const page=await context.newPage();page.setDefaultTimeout(20000);const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
   await request(ribbonPath,{eventId:ui.id,version:0,enabled:true,priority:99});await page.goto(base);await page.getByRole("link",{name:/^View event/}).click();const popup=page.getByRole("dialog");await expect(popup.getByRole("region",{name:"Event summary"})).toContainText("Tollygunge CA CPE Study Circle of EIRC of ICAI");
   const publicFacts=await popup.locator('[data-event-overview] dl').innerText();await expect(popup.getByRole("heading",{name:/Event gallery/})).toContainText("2 photos");await page.screenshot({path:output+"/public-popup-desktop.png",fullPage:true});await popup.getByRole("button",{name:"Close event details"}).click();
   await page.goto(base+"/events/"+ui.id);assert.equal(await page.locator('[data-event-overview] dl').innerText(),publicFacts);
   await page.goto(base+"/admin/workspaces/events");await page.getByRole("button",{name:"View "+ui.title,exact:true}).click();await expect(page.getByRole("region",{name:"Event summary"})).toContainText("EIRC of ICAI");
   const adminFacts=await page.locator('[data-event-overview] dl').innerText();assert.ok(adminFacts.startsWith(publicFacts));
   await page.locator('input[type="file"][multiple]').setInputFiles({name:"Synthetic appended gallery.png",mimeType:"image/png",buffer:Buffer.from(pngBytes)});
   await expect(page.getByText("1 of 1 photos uploaded.",{exact:false})).toBeVisible();
   assert.equal((await request("/api/public/events/"+ui.id)).resources.filter((r:{type:string})=>r.type==="photos").length,3);
   assert.deepEqual((await db.query("SELECT image FROM tpa.event_banners WHERE event_id=$1",[ui.id])).rows[0].image,Buffer.from(pngBytes));
   await page.getByRole("button",{name:"Edit or replace Synthetic appended gallery",exact:true}).click();
   const resourceDetails=page.getByRole("group",{name:"Resource details",exact:true});await resourceDetails.getByRole("textbox",{name:"Resource title",exact:true}).fill("Synthetic renamed gallery");
   await resourceDetails.getByRole("button",{name:"Save resource changes",exact:true}).click();await expect(page.getByRole("button",{name:"Edit or replace Synthetic renamed gallery",exact:true})).toBeVisible();
   assert.equal((await request("/api/public/events/"+ui.id)).resources.filter((r:{type:string})=>r.type==="photos").length,3);
   await page.getByRole("button",{name:"Notifications",exact:true}).click();await page.getByRole("link",{name:"Open notification centre"}).click();const centre=page.getByRole("region",{name:"Event notification centre",exact:true});await expect(centre.getByRole("heading",{name:ui.title,exact:true})).toBeVisible();
   await centre.getByRole("combobox",{name:"Audience",exact:true}).selectOption("accounts");await centre.getByRole("checkbox",{name:"Select Synthetic event actor 2",exact:true}).check();await centre.getByRole("checkbox",{name:"Email",exact:true}).uncheck();
   await centre.getByRole("button",{name:"Save notification plan",exact:true}).click();await expect(centre.getByRole("status")).toContainText("Nothing has been released");assert.equal((await state(ui.id)).recipients.length,0);
   await centre.getByRole("button",{name:"Review saved recipients and message",exact:true}).click();const review=centre.getByRole("region",{name:"Invitation release review"});await expect(review).toContainText("Dear Synthetic event actor 2");await review.getByRole("checkbox").check();await review.getByRole("button",{name:"Release account invites and queue selected email"}).click();await expect(centre.getByRole("status")).toContainText("1 new account invitations");
   const memberContext=await browser.newContext({viewport:{width:1440,height:1000}});await memberContext.addCookies([{name:"better-auth.session_token",value:cookies[2],url:base}]);const member=await memberContext.newPage();await member.goto(base+"/member/events");await expect(member.getByRole("region",{name:"Your personal event invitations",exact:true})).toContainText(ui.title);await member.getByRole("button",{name:/Notifications:/}).click();await expect(member.getByRole("region",{name:"Notifications",exact:true})).toContainText("Synthetic event actor 2, you’re invited to "+ui.title);
   await member.getByRole("region",{name:"Notifications",exact:true}).getByRole("link").filter({hasText:ui.title}).click();await expect(member).toHaveURL(base+"/member/invitations");const inviteCard=member.locator('article').filter({has:member.getByRole('heading',{name:ui.title,exact:true})});await expect(inviteCard).toContainText('Dear Synthetic event actor 2');await inviteCard.getByRole('button',{name:'Mark as read',exact:true}).click();await expect(inviteCard).toContainText("Marked as read");assert.ok((await state(ui.id)).recipients[0].seen_at);
   await page.setViewportSize({width:390,height:844});await page.screenshot({path:output+"/notification-centre-phone.png",fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.goto(base+"/events/"+ui.id);await page.screenshot({path:output+"/event-summary-phone.png",fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
   pass("Real browser shares public/popup/admin facts, displays an append-only gallery, saves a no-send draft, explicitly releases only synthetic in-app invites, personalizes bell/workspace, records read acknowledgement, and fits phone layout without page errors");
  }
  const combined=await createEvent("Synthetic combined audience","TPA",5);
  await db.query("INSERT INTO tpa.event_registrations(id,event_id,user_id,status,payment_status) VALUES(gen_random_uuid(),$1,$2,'registered','not_required')",[combined.id,users[2]]);
  await imported(combined.id,"synthetic-combined","combined@example.invalid","Synthetic combined registrant");
  const combinedPeople=(await request(eventsPath+"?eventId="+combined.id+"&audience=everyone")).candidates;
  assert.equal(combinedPeople.length,7);assert.equal(combinedPeople.filter((p:{userId:string})=>p.userId===users[2]).length,1);
  assert.equal(combinedPeople.find((p:{userId:string})=>p.userId===users[2]).registered,true);
  await savePlan(combined.id,"accounts",undefined,false,true);assert.equal((await release(combined.id)).accounts,5);
  await savePlan(combined.id,"everyone",undefined,false,true);assert.equal((await release(combined.id)).accounts,0);
  assert.equal((await state(combined.id)).recipients.length,5);
  pass("Combined account/registration audiences consolidate linked accounts, omit held accounts from release, and audience expansion never duplicates account invitations");

  // Event changes invalidate approved delivery before another provider call.
  await imported(study.id,"synthetic-stale","stale@example.invalid","Synthetic stale recipient");current=await state(study.id);await savePlan(study.id,"registrants",[current.candidates.find((p:{email:string})=>p.email==="stale@example.invalid").key]);await release(study.id);await db.query("UPDATE tpa.events SET title=title||' revised',version=version+1 WHERE id=$1",[study.id]);await worker.runOnboardingTick(workerDb,sendingEnv,deps);assert.equal(calls,5);assert.equal((await state(study.id)).recipients.find((r:{email:string})=>r.email==="stale@example.invalid").reason,"event_changed_review_required");
  pass("Changed events cannot send a stale invitation; production and external providers were never used as fixtures");
  const revised=await createEvent("Synthetic reviewed update","TPA",6);
  await imported(revised.id,"synthetic-revised","revised@example.invalid","Synthetic reviewed recipient");
  await savePlan(revised.id,"registrants");await release(revised.id);
  await db.query("UPDATE tpa.events SET title=title||' revised',version=version+1 WHERE id=$1",[revised.id]);
  await savePlan(revised.id,"registrants");const refreshed=await release(revised.id);assert.equal(refreshed.queued,0);
  await worker.runOnboardingTick(workerDb,sendingEnv,{...deps,request:async(_path:string,_key:string,payload:Record<string,unknown>)=>{assert.ok(String(payload.text).includes('Synthetic reviewed update revised'));return deps.request(_path,_key,payload);}});assert.equal(calls,6);
  assert.equal((await state(revised.id)).recipients.length,1);
  pass("Explicit reapproval refreshes only never-attempted mail with current event details and preserves original delivery identities");
  await writeFile(output+"/event-experience.json",JSON.stringify({passed:evidence,syntheticOnly:true,externalEmails:0,externalStorageWrites:0},null,2));
}catch(error){if(browser)for(const context of browser.contexts())for(const page of context.pages()){await page.screenshot({path:output+"/failure.png",fullPage:true}).catch(()=>{});await writeFile(output+"/failure.txt",page.url()+"\n"+await page.locator('body').innerText()).catch(()=>{});}throw error;
}finally{
 if(browser)await browser.close();if(server){server.kill();await new Promise(r=>setTimeout(r,1000));}await workerDb?.end();await db.end();await root.query("DROP DATABASE IF EXISTS "+q(name)+" WITH (FORCE)");for(const role of roles)await root.query("DROP ROLE IF EXISTS "+q(role));await root.end();await new Promise<void>(r=>storage.close(()=>r()));
}
