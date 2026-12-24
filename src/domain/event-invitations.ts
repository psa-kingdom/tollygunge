import { record,text } from "./operations";
import { escaped,emailAddress,deliveryOutcome } from "./email";
import { eventTime } from "./event-flow";
import { eventOrganiserName } from "./event-organiser";
export const invitationDefaults={subject:"Your personal invitation · {eventTitle}",body:"Dear {name},\n\nWe would be delighted to welcome you to {eventTitle}, organised by {organiser}.\n\n{when}\nVenue: {venue}\n\n{registrationNote}\nView the event: {eventUrl}\n\nWe look forward to your participation."};
export function invitationInput(value:unknown){
 const v=record(value);if(!["registrants","accounts","everyone"].includes(String(v.audience))||typeof v.inApp!=="boolean"||typeof v.email!=="boolean"||!v.inApp&&!v.email)throw Error("Choose an audience and at least one channel.");
 if(!Array.isArray(v.selectedKeys)||v.selectedKeys.length>1000||v.selectedKeys.some(k=>typeof k!=="string"||k.length>200||!k.length))throw Error("Select up to 1,000 recipients per review.");
 const subject=text(v.subject,"Subject",180,3),body=text(v.body,"Message",4000,10);
 for(const token of (subject+body).matchAll(/\{([^{}]+)\}/g))if(!["name","eventTitle","organiser","when","venue","eventUrl","registrationNote"].includes(token[1]))throw Error("Use the supported personalization fields.");
 if(/[\r\n]/.test(subject))throw Error("Use one line for the subject.");
 return {audience:v.audience as "registrants"|"accounts"|"everyone",inApp:v.inApp,email:v.email,subject,body,selectedKeys:[...new Set(v.selectedKeys as string[])].sort()};
}
export type InviteEvent={id:string;version:number;title:string;organiser?:string|null;location:string;starts_at:string|Date;ends_at:string|Date;visibility:string;status:string;deleted_at?:unknown;completed_at?:unknown;archived_at?:unknown};
export type InvitePerson={key:string;name:string;email:string;userId:string|null;rosterKey:string|null;registered:boolean;emailAllowed:boolean;emailReason:string|null;accountAvailable:boolean};
export function invitationMessage(plan:{subject:string;body:string},event:InviteEvent,person:Pick<InvitePerson,"name"|"registered">,origin:string){
 const url=new URL(`/events/${event.id}`,origin).href;
 const fields:Record<string,string>={name:person.name,eventTitle:event.title,organiser:eventOrganiserName(event.organiser),when:`${eventTime(event.starts_at)} – ${eventTime(event.ends_at)}`,venue:event.location,eventUrl:url,registrationNote:person.registered?"Your registration is recorded in the event register.":"Please review the event details and register if you would like to attend."};
 const fill=(s:string)=>s.replace(/\{([^{}]+)\}/g,(_,key)=>fields[key]??"");const subject=fill(plan.subject),body=fill(plan.body);
 return {subject,text:body,html:`<html><body><main style="font-family:Arial,sans-serif;max-width:640px;margin:24px auto;color:#142e40"><h2>${escaped(fields.organiser)}</h2><div style="white-space:pre-wrap;line-height:1.7">${escaped(body)}</div></main></body></html>`};
}
export function validInvitationEmail(value:string){try{return emailAddress(value);}catch{return null;}}
export function noticeDelivery(status:string|null,reason:string|null,events:string[]=[]){
 const outcome=deliveryOutcome(events);if(["delivered","bounced","complained","suppressed","failed","delayed"].includes(outcome))return outcome;
 return status==="queued"&&reason==="quota_wait"?"waiting_for_quota":status??"not_queued";
}
