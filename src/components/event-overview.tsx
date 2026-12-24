import Image from "next/image";
import { eventTime, speakerDesignation, type Speaker } from "@/domain/event-flow";
import { formatCpeHours } from "@/domain/cpe-hours";
import { eventOrganiserName } from "@/domain/event-organiser";
import styles from "./event-overview.module.css";
export type EventOverviewData={id:string;title:string;starts_at:Date|string;ends_at:Date|string;location:string;organiser?:string|null;cpe_hours?:string|null;fee_paise:number;has_banner?:boolean;speakers?:Speaker[];description?:string;version?:number};
export function EventOverview({event,capacity,heading=true,details=true}:{event:EventOverviewData;capacity?:string;heading?:boolean;details?:boolean}) {
 return <section className={styles.overview} aria-label="Event summary" data-event-overview>
  {heading&&<h2>{event.title}</h2>}
  <div className={`${styles.grid} ${event.has_banner?styles.withPoster:""}`}>
   {event.has_banner&&<div className={styles.poster}><Image unoptimized width={960} height={1360} src={`/api/event-banners/${event.id}${event.version?`?v=${event.version}`:""}`} alt={`${event.title} event flyer`}/></div>}
   <dl className={styles.facts}>
    <div><dt>Date &amp; time</dt><dd>{eventTime(event.starts_at)} – {eventTime(event.ends_at)}</dd></div>
    <div><dt>Venue</dt><dd>{event.location||"Not recorded"}</dd></div>
    <div><dt>Organiser</dt><dd>{eventOrganiserName(event.organiser)}</dd></div>
    {event.cpe_hours&&<div><dt>CPE hours</dt><dd>{formatCpeHours(event.cpe_hours)}</dd></div>}
    <div><dt>Registration fee</dt><dd>{event.fee_paise?new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"}).format(event.fee_paise/100):"Free"}</dd></div>
    {capacity&&<div><dt>Capacity</dt><dd>{capacity}</dd></div>}
   </dl>
  </div>
  {details&&event.description&&<section><h3>About this event</h3><p className="prose-text">{event.description}</p></section>}
  {details&&!!event.speakers?.length&&<section><h3>Eminent Speakers</h3><div className={styles.speakers}>{event.speakers.map((speaker,i)=><div className={styles.speaker} key={i}>
   {speaker.photo&&<Image unoptimized width={64} height={64} className="event-speaker-photo" src={speaker.photo} alt=""/>}
   <div><strong>{speaker.name}</strong>{speakerDesignation(speaker)&&<p>{speakerDesignation(speaker)}</p>}{speaker.description&&<p>{speaker.description}</p>}</div>
  </div>)}</div></section>}
 </section>;
}
