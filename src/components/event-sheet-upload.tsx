"use client";

import { PreviewSpreadsheetButton } from "./export-preview";
import { useState } from "react";
import { api } from "./operations-client";
import type { RosterRow } from "@/domain/event-roster";
import styles from "./event-sheet-upload.module.css";

type Preview = {
  id: string;
  rows: { row: number; record: RosterRow; error?: string; action: string }[];
};

export function EventSheetUpload({
  eventKey,
  mode,
  saved,
}: {
  eventKey: string;
  mode: "registrations" | "attendance";
  saved: () => Promise<void>;
}) {
  const [preview, setPreview] = useState<Preview>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const url =
    "/api/staff/event-sheets?" + new URLSearchParams({ eventKey, mode });
  return (
    <section className={styles.panel} aria-label={`Upload ${mode} sheet`}>
      <div className={styles.heading}>
        <div>
          <h3>Update {mode}</h3>
          <p>
            Download the current records, edit the sheet, then upload it to
            review changes. {mode === "registrations" && "Name and Email are required."}
          </p>
        </div>
        <PreviewSpreadsheetButton href={url} filename={`event-${mode}.xlsx`}>Preview Excel sheet</PreviewSpreadsheetButton>
      </div>
      <form
        className={styles.upload}
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          setBusy(true);
          setError("");
          setMessage("");
          setPreview(undefined);
          try {
            const response = await fetch(url, {
              method: "POST",
              body: new FormData(event.currentTarget),
            });
            const data = await response.json();
            if (!response.ok) throw Error(data.error ?? "Upload failed.");
            setPreview(data);
          } catch (failure) {
            setError((failure as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Excel or CSV file
          <input
            name="file"
            type="file"
            accept=".xlsx,.csv"
            required
            disabled={busy}
          />
        </label>
        <button className="button" disabled={busy}>
          {busy ? "Processing…" : "Preview changes"}
        </button>
      </form>
      {preview && (
        <div>
          <p>
            {preview.rows.length} rows ·{" "}
            {preview.rows.filter((row) => row.error).length} invalid
          </p>
          <div className={styles.table}>
            <table>
              <thead>
                <tr>
                  <th>Row</th>
                  <th>Name</th>
                  <th>Membership</th>
                  <th>
                    {mode === "attendance" ? "Attendance" : "Registration"}
                  </th>
                  <th>Change</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((row) => (
                  <tr key={row.row}>
                    <td>{row.row}</td>
                    <td>{row.record.name}</td>
                    <td>{row.record.plan || "Not recorded"}</td>
                    <td>
                      {mode === "attendance"
                        ? row.record.attendance
                        : row.record.registrationStatus}
                    </td>
                    <td>{row.error ?? row.action}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={styles.actions}>
            <button
              className="button"
              disabled={busy || preview.rows.some((row) => row.error)}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  const result = await api<{
                    count?: number;
                    alreadyImported?: boolean;
                  }>("/api/staff/event-sheets", {
                    action: "confirm",
                    id: preview.id,
                  });
                  setMessage(
                    result.alreadyImported
                      ? "This sheet has already been imported."
                      : `${result.count} records updated.`,
                  );
                  setPreview(undefined);
                  await saved();
                } catch (failure) {
                  setError((failure as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Confirm updates
            </button>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => setPreview(undefined)}
            >
              Cancel preview
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
    </section>
  );
}

async function saveRosterRows(eventKey: string, mode: "registrations" | "attendance", rows: string[][], addOnly = false) {
  const csv = rows.map(row => row.map(value => '"' + value.replaceAll('"', '""') + '"').join(",")).join("\r\n");
  const url = "/api/staff/event-sheets?" + new URLSearchParams({ eventKey, mode });
  const form = new FormData();
  form.set("file", new File([csv], "roster.csv", { type: "text/csv" }));
  const response = await fetch(url, { method: "POST", body: form });
  const preview = await response.json() as Preview & { error?: string };
  if (!response.ok) throw Error(preview.error ?? "Could not validate the roster.");
  const invalid = preview.rows.find(row => row.error);
  if (invalid) throw Error(invalid.error);
  if (addOnly && preview.rows.some(row => row.action !== "Add record")) {
    throw Error("This participant already appears in the registration list.");
  }
  await api(url, { action: "confirm", id: preview.id });
}

export function AddEventParticipant({ eventKey, saved }: { eventKey: string; saved: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  return <section className={styles.panel}>
    <button type="button" className="button secondary" aria-expanded={open}
      onClick={() => { setMessage(""); setOpen(value => !value); }}>Add participant</button>
    {open && <form className={styles.upload} onSubmit={async event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      setBusy(true);
      setMessage("");
      try {
        await saveRosterRows(eventKey, "registrations", [
          ["Name", "Email", "Mobile"], ["name", "email", "mobile"].map(key => String(form.get(key) ?? "")),
        ], true);
        setOpen(false);
        setMessage("Participant added to registrations.");
        await saved();
      } catch (error) {
        setMessage((error as Error).message);
      } finally {
        setBusy(false);
      }
    }}>
      <label>Name<input name="name" required maxLength={120} /></label>
      <label>Email<input type="email" name="email" required /></label>
      <label>Mobile (optional)<input type="tel" name="mobile" /></label>
      <button className="button" disabled={busy}>Save participant</button>
    </form>}
    {message && <p role="status">{message}</p>}
  </section>;
}

export function EventRollCall({ eventKey, rows, saved }: {
  eventKey: string; rows: RosterRow[]; saved: () => Promise<void>;
}) {
  const [present, setPresent] = useState<Record<string, boolean> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const eligible = rows.filter(row => row.registrationStatus === "registered" &&
    (!row.live || ["paid", "not_required"].includes(row.live.payment_status)) &&
    (row.email || row.number || row.phone));
  return <section className={styles.panel}>
    <button type="button" className="button secondary" disabled={!eligible.length || busy} onClick={() => {
      setMessage("");
      setPresent(Object.fromEntries(eligible.map(row => [row.id, row.attendance !== "Not attended"])));
    }}>Copy registrations to attendance</button>
    {present && <form onSubmit={async event => {
      event.preventDefault();
      setBusy(true);
      setMessage("");
      try {
        await saveRosterRows(eventKey, "attendance", [
          ["Name", "Email", "Mobile", "Membership number", "Membership plan", "Organisation", "Attendance"],
          ...eligible.filter(row => row.id in present).map(row => [
            row.name, row.email, row.phone, row.number, "", "",
            present[row.id] ? "Attended" : "Not attended",
          ]),
        ]);
        setPresent(null);
        setMessage("Attendance saved.");
        await saved();
      } catch (error) {
        setMessage((error as Error).message);
      } finally {
        setBusy(false);
      }
    }}>
      <fieldset disabled={busy}>
        <legend>Roll call</legend>
        <p>Clear the checkbox for anyone who is absent.</p>
        {eligible.filter(row => row.id in present).map(row => <label key={row.id} style={{ display: "block" }}>
          <input type="checkbox" checked={present[row.id]}
            onChange={event => setPresent({ ...present, [row.id]: event.target.checked })} /> {row.name}
        </label>)}
        <button className="button">Save attendance</button>
      </fieldset>
    </form>}
    {message && <p role="status">{message}</p>}
  </section>;
}
