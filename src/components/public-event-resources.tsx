import Image from "next/image";
import { getDatabase } from "@/lib/database";

export async function publicEventPhotos(eventId?: string) {
  if (!process.env.DATABASE_URL) return [];
  return (await getDatabase().query<{id: string; title: string; event_title: string}>(
    `SELECT a.id,a.title,e.title AS event_title FROM tpa.event_assets a JOIN tpa.events e ON e.id=a.event_id
     WHERE ($1::uuid IS NULL OR e.id=$1) AND a.type='photos' AND a.status='published'
       AND a.eligibility='public' AND a.content_type IN ('image/jpeg','image/png')
       AND e.visibility='public' AND e.status='published' AND e.deleted_at IS NULL
     ORDER BY a.uploaded_at DESC, a.id`, [eventId ?? null],
  )).rows;
}

export async function PublicEventPhotos({ eventId, photos: suppliedPhotos }: {
  eventId?: string;
  photos?: Awaited<ReturnType<typeof publicEventPhotos>>;
}) {
  const photos = suppliedPhotos ?? await publicEventPhotos(eventId);
  if (!photos.length) return null;
  return <section className="content-section">
    <h2>Event photos</h2>
    <div className="public-event-grid">
      {photos.map(photo => <figure key={photo.id} className="public-event-photo">
        <Image unoptimized src={`/api/event-assets/${photo.id}?view=photo`} width={480} height={320} alt={photo.title} />
        <figcaption>{eventId ? photo.title : photo.event_title}</figcaption>
      </figure>)}
    </div>
  </section>;
}

export async function PublicEventResources({ eventId }: { eventId: string }) {
  const resources = (await getDatabase().query(
    `SELECT a.id,a.title,a.description FROM tpa.event_assets a JOIN tpa.events e ON e.id=a.event_id
     WHERE a.event_id=$1 AND a.type<>'photos' AND a.status='published' AND a.eligibility='public'
       AND e.visibility='public' AND e.status='published' AND e.deleted_at IS NULL ORDER BY a.uploaded_at DESC`, [eventId],
  )).rows;
  return <>
    {resources.length > 0 && <section className="content-section">
      <h2>Session resources</h2>
      {resources.map(resource => <p key={resource.id}>
        <a href={`/api/event-assets/${resource.id}`}>{resource.title}</a>
        {resource.description && <> · {resource.description}</>}
      </p>)}
    </section>}
    <PublicEventPhotos eventId={eventId} />
  </>;
}
