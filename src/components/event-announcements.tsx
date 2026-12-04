"use client";
import { useEffect, useState } from "react";
import { api } from "./operations-client";

type Announcement = { id: string; subject: string; body: string; version: number; sent_at: string | null };

type EventAnnouncementsData = { event: { version: number }; announcements: Announcement[] };

export function EventAnnouncements({ eventId, version, status, title, organiser }: { eventId: string; version: number; status: string; title: string; organiser?: string | null }) {
  const endpoint = "/api/staff/events/operations";
  const [drafts, setDrafts] = useState<Announcement[]>();
  const [eventVersion, setEventVersion] = useState(version);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    void api<EventAnnouncementsData>(endpoint + "?eventId=" + eventId)
      .then(result => { if (active) { setDrafts(result.announcements); setEventVersion(result.event.version); } })
      .catch((error: Error) => { if (active) setMessage(error.message); });
    return () => { active = false; };
  }, [eventId]);
  async function submit(input: Record<string, unknown>, success: string) {
    if (busy) return false;
    setBusy(true);
    setMessage("");
    try {
      await api(endpoint, { ...input, eventId, version: eventVersion });
      setMessage(success);
      const result = await api<EventAnnouncementsData>(endpoint + "?eventId=" + eventId);
      setDrafts(result.announcements);
      setEventVersion(result.event.version);
      return true;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save the announcement.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Event announcements">
      <h3>Event announcements</h3>
      <form onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        if (await submit({ action: "announcement.save", subject: fields.get("subject"), body: fields.get("body") }, "Announcement draft saved."))
          form.reset();
      }}>
        <fieldset disabled={busy || status !== "published"}>
          <legend>Draft an update to registered participants</legend>
          <label>Subject<input name="subject" required minLength={3} maxLength={160} /></label>
          <label>Message<textarea name="body" required minLength={3} maxLength={4000} /></label>
          <button className="button">Save announcement draft</button>
          <button type="button" className="button secondary" onClick={event => {
            const form = event.currentTarget.form;
            const subject = form?.elements.namedItem("subject") as HTMLInputElement | null;
            const body = form?.elements.namedItem("body") as HTMLTextAreaElement | null;
            if (subject && body) {
              subject.value = "Event photos and session resources are available";
              body.value = `The ${organiser === "CA CP Study Circle" ? "Study Circle" : "TPA"} team has published the photos and session resources for ${title}. Visit the website’s Events page to view them: ${window.location.origin}/events/${eventId}`;
              subject.focus();
            }
          }}>Use photos and resources message</button>
        </fieldset>
      </form>
      {drafts?.map(draft => (
        <details key={draft.id}>
          <summary>{draft.subject} · {draft.sent_at ? "Queued" : "Draft"}</summary>
          <p className="prose-text">{draft.body}</p>
          {!draft.sent_at && <button type="button" className="button secondary" disabled={busy || status !== "published"} onClick={() => {
            if (window.confirm("Queue this update to current registrants?"))
              void submit({ action: "announcement.send", id: draft.id, announcementVersion: draft.version }, "Update queued for current registrants.");
          }}>Send saved update to registrants</button>}
        </details>
      ))}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
