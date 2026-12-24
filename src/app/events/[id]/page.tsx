import { EventOverview } from "@/components/event-overview";
import { eventOrganiserName } from "@/domain/event-organiser";
import { PublicEventResources } from "@/components/public-event-resources";
import { eventOrganiserUpis } from "@/lib/organiser-upi";
import { Header } from "@/components/site-shell";
import styles from "./registration.module.css";
import { currentActor } from "@/lib/actor";
import { EventRegistrationForm } from "./registration-form";
import { bookingLabel } from "@/domain/event-flow";
import { notFound } from "next/navigation";
import Link from "next/link";


import { getDatabase } from "@/lib/database";
import { uuid } from "@/domain/operations";
import { publicMetadata } from "@/domain/public-metadata";

export const dynamic = "force-dynamic";
export async function generateMetadata({params}:{params:Promise<{id:string}>}) {
  const {id}=await params;
  try { uuid(id); } catch { return { title: "Event not found", robots: {index:false,follow:false} }; }
  const row=(await getDatabase().query("SELECT title,description FROM tpa.events WHERE id=$1 AND status='published' AND visibility='public' AND deleted_at IS NULL",[id])).rows[0];
  return row ? publicMetadata(`/events/${id}`,row.title,row.description) : {title:"Event not found",robots:{index:false,follow:false}};
}
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  try {
    uuid(id);
  } catch {
    notFound();
  }
  const event = (
    await getDatabase().query(
      "SELECT status,booking_closed,completed_at,archived_at,id,title,description,speakers,location,organiser,registration_note,cpe_hours,starts_at,ends_at,fee_paise,payment_account_ids,payment_revision,registration_starts_at,registration_ends_at,EXISTS(SELECT 1 FROM tpa.event_banners b WHERE b.event_id=events.id) AS has_banner FROM tpa.events WHERE id=$1 AND status='published' AND visibility='public' AND deleted_at IS NULL",
      [id],
    )
  ).rows[0];
  if (!event) notFound();
  const open = bookingLabel(event) === "Registration open";
  const actor = open ? await currentActor() : null;
  const { rows: [attendee] } = actor ? await getDatabase().query(
    `SELECT p.accepted,p.mobile_normalized,mp.phone,r.status AS booking_status
      FROM public."user" u LEFT JOIN tpa.people p ON p.user_id=u.id AND p.archived_at IS NULL
      LEFT JOIN tpa.member_profiles mp ON mp.user_id=u.id
      LEFT JOIN tpa.event_registrations r ON r.user_id=u.id AND r.event_id=$2 WHERE u.id=$1`,
    [actor.id, id],
  ) : { rows: [] };
  const saved = attendee?.accepted ?? {};
  const [given = "", ...family] = (actor?.name ?? "").trim().split(/\s+/);
  const profile = {
    prefix: saved.prefix ?? "",
    firstName: saved.firstName ?? given,
    lastName: saved.lastName ?? family.join(" "),
    mobile: attendee?.mobile_normalized ?? (saved.phone || attendee?.phone || ""),
    organization: saved.organization ?? "",
    jobTitle: saved.jobTitle ?? "",
    city: saved.city ?? "",
    country: "India",
  };
  const studyCircle = event.organiser === "CA CP Study Circle";
  const organiser = eventOrganiserName(event.organiser);
  return (
    <>
      <div className="public-shell"><Header /></div>
      <main id="main" className={styles.reference}>
      <div className={styles.wrap}>
        <header className={styles.letterhead}>
          <div className={styles["header-row"]}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className={styles.seal} src={studyCircle ? "/design/event-registration-icai.jpg" : "/design/tpa-logo.png"} alt={studyCircle ? "ICAI Logo" : "TPA Logo"} width={108} height={108} />
            <div className={styles["header-center"]}>
              <h1 className={styles.title}>{organiser}</h1>
              <p className={styles.motto} lang="sa">तमसो मा ज्योतिर्गमय</p>
              <p className={styles["motto-sub"]}>Knowledge &nbsp;·&nbsp; Integrity &nbsp;·&nbsp; Service</p>
            </div>
            {studyCircle && (
              // eslint-disable-next-line @next/next/no-img-element
              <img className={styles.seal} src="/design/event-registration-ca.jpg" alt="CA Logo" width={108} height={108} />
            )}
          </div>
          <div className={styles.rule} />
        </header>

        <section className={styles["event-card"]}><EventOverview event={event} /></section>

        {open && event.registration_note && <p className={styles.note}>{event.registration_note}</p>}
        {open && attendee?.booking_status !== "registered" ? (
          <EventRegistrationForm id={id} email={actor?.email} verified={actor?.emailVerified ?? false}
            profile={profile} upiAccounts={await eventOrganiserUpis(event)} fee={event.fee_paise} studyCircle={studyCircle} />
        ) : (
          <section className={styles.card}><div className={styles["card-inner"]}>
            {open ? <Link href={`/member/events?eventId=${id}`}>View your booking</Link> : <p>{bookingLabel(event)}</p>}
          </div></section>
        )}
        <PublicEventResources eventId={id} />
        <p className={styles["footer-note"]}>{organiser} · KOLKATA</p>
      </div>
      </main>
    </>
  );
}
