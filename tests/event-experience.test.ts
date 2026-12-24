import test from "node:test";
import assert from "node:assert/strict";
import { eventOrganiserName } from "../src/domain/event-organiser";
import { ribbonSettings } from "../src/domain/event-ribbon";
import { invitationInput,invitationDefaults,invitationMessage,noticeDelivery } from "../src/domain/event-invitations";
import { validateEventMedia,MAX_EVENT_MEDIA_BYTES } from "../src/domain/event-media";
import { tablePermissions,columnPermissions } from "../scripts/security/database-permissions.mjs";
test("organiser presentation retains distinct payment/storage keys and does not guess unknown organisers",()=>{
 assert.equal(eventOrganiserName("CA CP Study Circle"),"Tollygunge CA CPE Study Circle of EIRC of ICAI");
 assert.equal(eventOrganiserName("TPA"),"Tollygunge Professional Association");
 assert.equal(eventOrganiserName("Recorded guest organiser"),"Recorded guest organiser");assert.equal(eventOrganiserName(null),"Organiser not recorded");
});
test("ribbon schedules require explicit zone, valid ranges and bounded priority",()=>{
 assert.deepEqual(ribbonSettings({enabled:true,priority:10,startsAt:"2026-12-23T15:00:00+05:30",endsAt:null}),{enabled:true,priority:10,startsAt:"2026-12-23T09:30:00.000Z",endsAt:null});
 for(const patch of [{startsAt:"2026-12-23T15:00"},{startsAt:"2026-02-30T10:00:00Z"},{startsAt:"2026-12-23T24:00:00Z"},{priority:1001},{enabled:"true"},{startsAt:"2026-12-23T10:00:00Z",endsAt:"2026-12-23T09:00:00Z"}])assert.throws(()=>ribbonSettings({enabled:false,priority:0,...patch}));
});
test("personal invitation messages escape user content, preserve event organiser and require explicit channels/selections",()=>{
 const input=invitationInput({audience:"accounts",inApp:true,email:false,...invitationDefaults,selectedKeys:["account:1","account:1"]});assert.deepEqual(input.selectedKeys,["account:1"]);
 const e={id:"00000000-0000-4000-8000-000000000001",version:1,title:"<Workshop>",location:"Test hall",organiser:"CA CP Study Circle",starts_at:"2026-12-24T09:30:00Z",ends_at:"2026-12-24T12:30:00Z",visibility:"public",status:"published"};
 const message=invitationMessage(input,e,{name:'<script>person</script>',registered:true},"https://example.invalid");assert.ok(message.text.includes("<script>person</script>"));assert.ok(!message.html.includes("<script>"));assert.ok(message.html.includes("&lt;script&gt;"));assert.ok(message.text.includes("EIRC of ICAI"));assert.ok(message.text.includes("3:00 pm IST"));assert.ok(message.text.includes("event register"));
 assert.throws(()=>invitationInput({...input,inApp:false,email:false}));assert.throws(()=>invitationInput({...input,body:"Unknown {password}"}));assert.throws(()=>invitationInput({...input,subject:"Line\r\nBcc: injected"}));
 assert.equal(noticeDelivery("accepted",null,[]),"accepted");assert.equal(noticeDelivery("accepted",null,["email.delivered"]),"delivered");assert.equal(noticeDelivery("queued","quota_wait"),"waiting_for_quota");assert.equal(noticeDelivery("accepted",null,["email.delivery_delayed"]),"delayed");
});
test("event recording validation does not widen document limits or allow mismatched/signature-spoofed uploads",()=>{
 const mp4=new Uint8Array(24);mp4.set(new TextEncoder().encode("ftyp"),4);assert.doesNotThrow(()=>validateEventMedia(mp4,"video/mp4","video"));assert.throws(()=>validateEventMedia(mp4,"video/mp4","photos"));assert.throws(()=>validateEventMedia(new Uint8Array(24),"video/mp4","video"));assert.throws(()=>validateEventMedia(new Uint8Array(MAX_EVENT_MEDIA_BYTES+1),"video/mp4","video"));
 const pdf=new TextEncoder().encode("%PDF-1.4\nSynthetic signature test");assert.doesNotThrow(()=>validateEventMedia(pdf,"application/pdf","notes"));assert.throws(()=>validateEventMedia(new Uint8Array(5*1024*1024+1),"application/pdf","notes"));
 const wav=new Uint8Array(44);wav.set(new TextEncoder().encode("RIFF"));wav.set(new TextEncoder().encode("WAVE"),8);assert.doesNotThrow(()=>validateEventMedia(wav,"audio/wav","audio"));assert.throws(()=>validateEventMedia(wav,"audio/wav","notes"));
});
test("invitation workers only read plans/receipts; import workers and mail workers cannot release or modify invitations",()=>{
 for(const table of ["homepage_event_ribbons","event_invitation_plans","event_invitation_recipients"]){assert.deepEqual(tablePermissions.web["tpa."+table],["SELECT","INSERT","UPDATE"]);assert.equal(tablePermissions.import["tpa."+table],undefined);}
 for(const table of ["event_invitation_plans","event_invitation_recipients"])assert.deepEqual(tablePermissions.email["tpa."+table],["SELECT"]);
 assert.deepEqual(columnPermissions.email["tpa.event_invitation_plans"],{UPDATE:["updated_at"]});
 assert.equal(tablePermissions.email["tpa.homepage_event_ribbons"],undefined);assert.equal(tablePermissions.email["tpa.event_invitation_history"],undefined);
});
