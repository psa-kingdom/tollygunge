"use client";
import { useState, useEffect } from "react";
import type { LedgerBook } from "@/domain/ledger-system";
import { api } from "./operations-client";
import styles from "./unified-ledger-workspace.module.css";
type Preview = {
  id?: string;
  valid: boolean;
  balances: unknown[];
  bills: unknown[];
  errors: { row: number; message: string }[];
};
export function LedgerCutoverImport({
  book,
  onDirty,
  onSaved,
}: {
  book: LedgerBook;
  onDirty: (dirty: boolean) => void;
  onSaved: () => void;
}) {
  const [file, setFile] = useState<File>(),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [date, setDate] = useState(""),
    [note, setNote] = useState(""),
    [preview, setPreview] = useState<Preview>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    onDirty(Boolean(file || from || to || date || note));
    return () => onDirty(false);
  }, [file, from, to, date, note, onDirty]);
  async function run(action: string) {
    setBusy(true);
    setError("");
    try {
      if (!file) throw Error("Choose the prior-year workbook.");
      const form = new FormData();
      form.set("file", file);
      for (const [key, value] of Object.entries({
        action,
        from,
        to,
        entryDate: date,
        coverageNote: note,
      }))
        form.set(key, value);
      const result = await api<Preview>(
        `/api/staff/ledger/cutovers?book=${book}`,
        form,
      );
      setPreview(result);
      if (result.id) {
        setFile(undefined);
        onSaved();
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details>
      <summary>Import prior-year closing balances & outstanding bills</summary>
      <p className={styles.note}>
        Original Closing Balances and Outstanding Bills worksheets are
        supported. Approve the matching masters first. Bill totals must
        reconcile exactly to the closing party balance; opening targets remain
        outside the books until independently reviewed and posted.
      </p>
      <a
        className={styles.download}
        href={`/api/staff/ledger/cutovers?book=${book}&template=true`}
      >
        Download closing balances / outstanding bills template
      </a>
      <div className={styles.fields}>
        <label>
          Prior financial period from
          <input
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setPreview(undefined);
            }}
          />
        </label>
        <label>
          Prior financial period to
          <input
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setPreview(undefined);
            }}
          />
        </label>
        <label>
          Opening date immediately after prior year
          <input
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setPreview(undefined);
            }}
          />
        </label>
        <label>
          Closing balances / bills workbook
          <input
            type="file"
            accept=".xlsx,.csv"
            onChange={(e) => {
              setFile(e.target.files?.[0]);
              setPreview(undefined);
            }}
          />
        </label>
        <label>
          Reconciliation and coverage note
          <textarea value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      </div>
      <div className={styles.actions}>
        <button disabled={busy || !file} onClick={() => void run("preview")}>
          Preview prior-year cutover
        </button>
        <button
          disabled={busy || !preview?.valid || !file}
          onClick={() => void run("save")}
        >
          Save imported opening proposal
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {preview && (
        <div aria-label="Prior-year cutover preview">
          <p>
            {preview.balances.length} closing masters · {preview.bills.length}{" "}
            outstanding bills ·{" "}
            {preview.valid ? "Reconciled proposal" : "Corrections required"}
          </p>
          {preview.errors.map((e, i) => (
            <p role="alert" key={i}>
              Row {e.row}: {e.message}
            </p>
          ))}
        </div>
      )}
    </details>
  );
}
