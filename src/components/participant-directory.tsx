"use client";

import { BackLink } from "@/components/back-link";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "./operations-client";
import { CampaignComposer } from "./campaign-composer";

type Participant = {
  id: string;
  name: string;
  email: string;
  mobile: string;
  organization: string;
  job_title: string;
  registrations: number;
  subscribed: boolean;
};
type Directory = { rows: Participant[]; total: number; pageSize: number };

export function ParticipantDirectory({ canEmail }: { canEmail: boolean }) {
  const [directory, setDirectory] = useState<Directory>();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [composing, setComposing] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ view: "register", kind: "participant", q: query, offset: String(offset) });
    void api<Directory>("/api/staff/members?" + params)
      .then((value) => { if (active) setDirectory(value); })
      .catch((error: Error) => { if (active) setMessage(error.message); });
    return () => { active = false; };
  }, [query, offset]);

  const eligible = directory?.rows.filter(row => row.subscribed).map(row => row.id) ?? [];
  const allSelected = eligible.length > 0 && eligible.every(id => selected.includes(id));

  if (composing)
    return <CampaignComposer
      initialAudience={{ city: "", profession: "", source: "participants", participantIds: selected }}
      onClose={() => setComposing(false)}
      onSaved={async () => {}}
      onQueued={() => {
        setComposing(false);
        setSelected([]);
        setMessage("Announcement queued. Follow its progress in Delivery activity.");
      }}
    />;

  return (
    <section className="member-register-workspace" data-portal-primary aria-labelledby="participant-directory">
      <BackLink href="/admin/workspaces/members">Back to members and accounts</BackLink>
      <h2 id="participant-directory">Participants</h2>
      <form className="action-row member-register-filters" onSubmit={(event) => {
        event.preventDefault();
        if (query !== search.trim() || offset !== 0) setDirectory(undefined);
        setQuery(search.trim());
        setOffset(0);
        setMessage("");
      }}>
        <label>Search participants
          <input value={search} maxLength={120} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <button className="button">Search</button>
      </form>
      {message && <p role="status">{message}</p>}
      {canEmail && <div className="action-row">
        <button className="button secondary" disabled={!selected.length} onClick={() => setComposing(true)}>
          Email selected participants{selected.length > 0 && ` (${selected.length})`}
        </button>
        <button className="button secondary" disabled={selecting || !directory?.total} onClick={async () => {
          setSelecting(true);
          try {
            const params = new URLSearchParams({ view: "register", kind: "participant", selection: "subscribed", q: query });
            const result = await api<{ids: string[]}>("/api/staff/members?" + params);
            setSelected(result.ids);
            setMessage(result.ids.length ? `Selected ${result.ids.length} subscribed participants.` : "No matching participants are subscribed.");
          } catch (error) {
            setMessage((error as Error).message);
          } finally {
            setSelecting(false);
          }
        }}>Select all matching participants</button>
        <Link href="/admin/workspaces/events">Send updates for a specific event →</Link>
      </div>}
      {!directory ? <p role="status">Loading participants…</p> : directory.rows.length === 0 ? (
        <p>No participants found.</p>
      ) : (
        <div className="table-scroll">
          <table className="operations-table" aria-label="Event participants">
            <thead><tr>
              {canEmail && <th scope="col">
                <input type="checkbox" aria-label="Select all subscribed participants on this page"
                  checked={allSelected} disabled={!eligible.length}
                  onChange={() => setSelected(ids => allSelected
                    ? ids.filter(id => !eligible.includes(id))
                    : Array.from(new Set([...ids, ...eligible])).slice(0, 250))} />
              </th>}
              <th scope="col">Name</th><th scope="col">Email</th><th scope="col">Mobile</th>
              <th scope="col">Organization</th><th scope="col">Job title</th>
              <th scope="col">Bookings</th><th scope="col">Announcements</th>
            </tr></thead>
            <tbody>{directory.rows.map((participant) => (
              <tr key={participant.id}>
                {canEmail && <td><input type="checkbox" aria-label={`Select ${participant.name} (${participant.email})`}
                  checked={selected.includes(participant.id)}
                  disabled={!participant.subscribed || (selected.length >= 250 && !selected.includes(participant.id))}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setSelected((ids) => checked ? [...ids, participant.id] : ids.filter((id) => id !== participant.id));
                  }} /></td>}
                <td>{participant.name}</td><td>{participant.email}</td><td>{participant.mobile || "—"}</td>
                <td>{participant.organization || "—"}</td><td>{participant.job_title || "—"}</td>
                <td>{participant.registrations}</td><td>{participant.subscribed ? "Subscribed" : "Unsubscribed"}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {directory && directory.total > directory.pageSize && (
        <div className="action-row">
          <button className="button secondary" disabled={offset === 0} onClick={() => setOffset(offset - directory.pageSize)}>Previous</button>
          <span>{offset + 1}–{offset + directory.rows.length} of {directory.total}</span>
          <button className="button secondary" disabled={offset + directory.pageSize >= directory.total}
            onClick={() => setOffset(offset + directory.pageSize)}>Next</button>
        </div>
      )}
    </section>
  );
}
