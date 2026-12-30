"use client";
import { useEffect, useState } from "react";
import type { LedgerBook } from "@/domain/ledger-system";
import type { ConfigurationImportRow } from "@/domain/ledger-configuration-import";
import { api } from "./operations-client";
import styles from "./unified-ledger-workspace.module.css";
type Preview = {
  id: string;
  valid: boolean;
  status: string;
  rows: ConfigurationImportRow[];
};
export function LedgerConfigurationImport({
  book,
  kind,
  onDirty,
  onImported,
}: {
  book: LedgerBook;
  kind: "company" | "tds";
  onDirty: (dirty: boolean) => void;
  onImported: () => void;
}) {
  const [file, setFile] = useState<File>(),
    [preview, setPreview] = useState<Preview>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const path = `/api/staff/ledger/configuration-imports?book=${book}&kind=${kind}`;
  useEffect(() => {
    onDirty(Boolean(file));
    return () => onDirty(false);
  }, [file, onDirty]);
  async function run(commit = false) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (commit) {
        await api(path, { action: "commit", id: preview?.id });
        setFile(undefined);
        setPreview(undefined);
        setNotice(
          "Imported as dated drafts. Open each version, submit it and ask a different finance reviewer to approve it. Existing settings remain effective.",
        );
        onImported();
      } else {
        if (!file) throw Error("Choose a completed template first.");
        const body = new FormData();
        body.set("file", file);
        setPreview(await api<Preview>(path, body));
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className={styles.line}>
      <summary>
        Bulk import{" "}
        {kind === "company" ? "organisation settings" : "TDS configuration"}
      </summary>
      <p className={styles.note}>
        This import belongs only to the active finance book. Preview every row
        before creating drafts. TDS imports remain disabled until explicitly
        reviewed and approved.
      </p>
      <a className={styles.download} href={path} download>
        Download {kind === "company" ? "organisation" : "TDS rules"} template
      </a>
      <div className={styles.fields}>
        <label>
          Configuration workbook
          <input
            type="file"
            accept=".xlsx,.csv"
            disabled={busy}
            onChange={(event) => {
              setFile(event.target.files?.[0]);
              setPreview(undefined);
              setNotice("");
            }}
          />
        </label>
      </div>
      <div className={styles.actions}>
        <button
          type="button"
          disabled={busy || !file}
          onClick={() => void run()}
        >
          Preview configuration import
        </button>
        {preview && (
          <button
            type="button"
            disabled={busy || !preview.valid || preview.status === "committed"}
            onClick={() => void run(true)}
          >
            Create configuration drafts
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className={styles.success}>
          {notice}
        </p>
      )}
      {preview && (
        <div className={styles.table}>
          <table>
            <thead>
              <tr>
                <th>Source row</th>
                <th>Effective from</th>
                <th>Organisation / section</th>
                <th>Validation</th>
              </tr>
            </thead>
            <tbody>
              {preview.rows.map((row) => (
                <tr key={row.row}>
                  <td>{row.row}</td>
                  <td>{row.effectiveFrom}</td>
                  <td>
                    {String(
                      row.payload.name ??
                        (row.payload.sections as { section: string }[])?.[0]
                          ?.section ??
                        "",
                    )}
                  </td>
                  <td>{row.error || "Valid draft"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}
