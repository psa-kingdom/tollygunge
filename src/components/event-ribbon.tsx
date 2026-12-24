"use client";

import { eventOrganiserName } from "@/domain/event-organiser";
import { useState } from "react";
import { eventTime } from "@/domain/event-flow";
import Link from "./navigation-link";
import styles from "./event-ribbon.module.css";

export function EventRibbon({ event }: { event: { id: string; title: string; starts_at: Date; location: string; organiser?: string | null; speakers: { name: string }[] } }) {
  const [stopped, setStopped] = useState(false);
  const details = <>
    <b>{event.title}</b>
    <span className={styles.organiser}>Organised by {eventOrganiserName(event.organiser)}</span>
    {event.speakers?.length > 0 && <span><small>Speakers</small> {event.speakers.map(speaker => speaker.name).join(", ")}</span>}
    {event.location && <span><small>Venue</small> {event.location}</span>}
  </>;
  return <aside className={styles.ribbon} aria-label="Upcoming event" data-stopped={stopped || undefined}
    onKeyDown={event => { if (event.key === "Escape") setStopped(true); }}>
    <strong className={styles.label}>Upcoming event</strong>
    <time className={styles.date} dateTime={new Date(event.starts_at).toISOString()}>{eventTime(event.starts_at)}</time>
    <div className={styles.viewport}>
      <div className={styles.track}>
        <div className={styles.copy}>{details}</div>
        <div className={`${styles.copy} ${styles.duplicate}`} aria-hidden="true">{details}</div>
      </div>
    </div>
    <Link className={styles.cta} href={`/events/${event.id}`} aria-describedby="event-ribbon-motion">View event <span aria-hidden="true">↗</span></Link>
    <span className={styles.srOnly} id="event-ribbon-motion">Moving event details pause on hover or focus. Press Escape here to stop the animation.</span>
  </aside>;
}
