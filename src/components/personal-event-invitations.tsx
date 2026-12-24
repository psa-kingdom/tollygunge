"use client";
import { useEffect,useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { api } from "./operations-client";
import { eventTime } from "@/domain/event-flow";
import { eventOrganiserName } from "@/domain/event-organiser";
import styles from "./event-invitations.module.css";
type Invite={id:string;name:string;title:string;event_id:string;location:string;organiser:string|null;starts_at:string;seen_at:string|null;registered:boolean;message:string};
export function PersonalEventInvitations({full=false}:{full?:boolean}){
 const path=usePathname(),[data,setData]=useState<{name:string;invitations:Invite[]}>(),[error,setError]=useState("");
 const visible=full||["/admin","/member/events","/member/application"].includes(path);
 useEffect(()=>{if(!visible)return;let active=true;api<{name:string;invitations:Invite[]}>("/api/member/event-invitations").then(d=>{if(active)setData(d);}).catch(()=>{if(active&&full)setError("Your invitations could not be loaded. Reload to try again.");});return()=>{active=false;};},[visible,full]);
 if(!visible||!full&&!data?.invitations.length)return null;
 return <section className={styles.personal} aria-label="Your personal event invitations"><header><div><h2>{full?"Your event invitations":"A personal invitation for you"}</h2><p>{data?.name?`${data.name}, we would be pleased to welcome you.`:"Invitations from your TPA community."}</p></div>{!full&&<Link href="/member/invitations">View all invitations</Link>}</header>
  {error&&<p role="alert">{error}</p>}{full&&data&&!data.invitations.length&&<p>No released event invitations at the moment. New invitations will appear here and in your notification bell.</p>}
  {data?.invitations.slice(0,full?100:3).map(invite=><article key={invite.id}><div><small>{invite.seen_at?"Marked as read":"New invitation"}</small><h3>{invite.title}</h3><p>{eventOrganiserName(invite.organiser)}</p><p>{eventTime(invite.starts_at)} · {invite.location}</p>{invite.registered&&<p>Your registration is recorded in the event register.</p>}{full&&<p style={{whiteSpace:"pre-line"}}>{invite.message}</p>}</div><div className={styles.actions}><Link className="button" href={`/events/${invite.event_id}`}>View event</Link>{!invite.seen_at&&<button className="button secondary" onClick={async()=>{try{await api("/api/member/event-invitations",{id:invite.id});setData(await api("/api/member/event-invitations"));}catch(e){setError((e as Error).message);}}}>Mark as read</button>}</div></article>)}
 </section>;
}
