"use client";
import { useEffect, useState } from "react";
import { MasterSearch, type Account } from "./ledger-master-search";
import { api } from "./operations-client";
import { ledgerAmount, type LedgerBook } from "@/domain/ledger-system";
import styles from "./unified-ledger-workspace.module.css";
type Preview = {
  id: string;
  valid: boolean;
  errors: { row: number; message: string }[];
  groups: {
    key: string;
    date: string;
    narration: string;
    purpose: string;
    lines: {
      accountId: string;
      accountCode?: string;
      debitPaise: number;
      creditPaise: number;
      memo: string;
    }[];
  }[];
};
type Batch = {
  id: string;
  source_name: string;
  status: string;
  valid: boolean;
  voucher_count: number;
  created_at: string;
  errors: Preview["errors"];
};
export function LedgerTransactionImport({
  book,
  onDirty,
}: {
  book: LedgerBook;
  onDirty: (dirty: boolean) => void;
}) {
  const [format, setFormat] = useState("standard"),
    [options, setOptions] = useState({
      cgst: "",
      sgst: "",
      igst: "",
      rounding: "",
      supplierState: "",
      placeOfSupply: "",
      taxMode: "",
    }),
    [accounts, setAccounts] = useState<Account[]>([]);
  useEffect(() => {
    let active = true;
    api<{ accounts: Account[] }>(
      `/api/staff/ledger/accounts?book=${book}&approved=true`,
    )
      .then((value) => {
        if (active) setAccounts(value.accounts);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [book]);
  const path = "/api/staff/ledger/transaction-imports?book=" + book;
  const [file, setFile] = useState<File>(),
    [preview, setPreview] = useState<Preview>(),
    [batches, setBatches] = useState<Batch[]>([]),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  useEffect(() => {
    onDirty((!!file && !preview) || !!reason);
    return () => onDirty(false);
  }, [file, preview, reason, onDirty]);
  useEffect(() => {
    let active = true;
    api<{ batches: Batch[] }>(path)
      .then((d) => {
        if (active) setBatches(d.batches);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [path]);
  async function run(action: string, id?: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (action === "preview") {
        if (!file) throw Error("Choose a workbook or CSV.");
        const body = new FormData();
        body.set("file", file);
        body.set("format", format);
        for (const [key, value] of Object.entries(options))
          body.set(key, value);
        setPreview(await api<Preview>(path, body));
      } else {
        await api(path, { action, id, reason });
        setReason("");
        setNotice(
          action === "commit"
            ? "Journal drafts created. Submit and review them from Pending; they are not posted yet."
            : "Unposted import withdrawn. History and voucher keys remain auditable; corrected files may be previewed again.",
        );
        if (action === "commit") setPreview(undefined);
        setFile(undefined);
      }
      setBatches((await api<{ batches: Batch[] }>(path)).batches);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function download() {
    if (!preview) return;
    const url = URL.createObjectURL(
        new Blob([JSON.stringify(preview, null, 2)], {
          type: "application/json",
        }),
      ),
      a = document.createElement("a");
    a.href = url;
    a.download = "TPA-ledger-import-review.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className={styles.panel} aria-label="Voucher and opening import">
      <h3>Vouchers, opening balances & prior year</h3>
      <p className={styles.note}>
        Use balanced debit/credit rows grouped by a unique voucher key. Purpose
        is normal, opening or prior-year. Opening journals use the first day of
        an open period. Values and ISO dates must be stored as text; formulas
        are rejected. Every import creates drafts for normal independent review
        and posting.
      </p>
      <a className={styles.download} href={path + "&template=true"}>
        Download journal / opening template
      </a>
      <a className={styles.download} href={path + "&template=true&legacy=true"}>
        Download original Expense / Income / Journal templates
      </a>
      <div className={styles.fields}>
        <label>
          Workbook format
          <select
            value={format}
            onChange={(event) => {
              setFormat(event.target.value);
              setPreview(undefined);
            }}
          >
            <option value="standard">Standard balanced journal</option>
            <option value="legacy">Original Expense / Income / Journal</option>
          </select>
        </label>
        <label>
          Journal import file
          <input
            type="file"
            accept=".xlsx,.csv"
            onChange={(e) => {
              setFile(e.target.files?.[0]);
              setPreview(undefined);
            }}
          />
        </label>
        <button disabled={busy || !file} onClick={() => void run("preview")}>
          Validate transaction import
        </button>
      </div>
      {format === "legacy" && (
        <details>
          <summary>Reviewed tax and rounding mappings for this import</summary>
          <div className={styles.fields}>
            {(
              [
                ["cgst", "CGST account"],
                ["sgst", "SGST / UTGST account"],
                ["igst", "IGST account"],
                ["rounding", "Rounding account"],
              ] as const
            ).map(([key, label]) => (
              <MasterSearch
                key={key}
                book={book}
                accounts={accounts}
                label={label}
                value={options[key]}
                onChange={(value) => {
                  setOptions({ ...options, [key]: value });
                  setPreview(undefined);
                }}
              />
            ))}
            <label>
              Supplier GST state code
              <input
                value={options.supplierState}
                onChange={(e) =>
                  setOptions({ ...options, supplierState: e.target.value })
                }
              />
            </label>
            <label>
              Reviewed place-of-supply code
              <input
                value={options.placeOfSupply}
                onChange={(e) =>
                  setOptions({ ...options, placeOfSupply: e.target.value })
                }
              />
            </label>
            <label>
              Explicit GST type
              <select
                value={options.taxMode}
                onChange={(e) =>
                  setOptions({ ...options, taxMode: e.target.value })
                }
              >
                <option value="">Use explicit workbook GST type</option>
                <option value="split">CGST + SGST / UTGST</option>
                <option value="igst">IGST</option>
              </select>
            </label>
          </div>
          <p className={styles.note}>
            Taxable rows require reviewed mappings. Original source rows and
            voucher numbers remain attached; approved numbering controls the
            posted voucher number. Add TDS through each draft&apos;s reviewed tax
            calculation before submission.
          </p>
        </details>
      )}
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
        <section aria-label="Transaction import preview">
          <h4>
            {preview.groups.length} voucher groups ·{" "}
            {preview.valid ? "Ready to create drafts" : "Corrections required"}
          </h4>
          {preview.errors.map((e, i) => (
            <p role="alert" key={i}>
              {e.row ? "Row " + e.row + ": " : ""}
              {e.message}
            </p>
          ))}
          <div className={styles.table}>
            <table>
              <thead>
                <tr>
                  <th>Voucher / purpose</th>
                  <th>Date / narration</th>
                  <th>Ledger</th>
                  <th>Debit INR</th>
                  <th>Credit INR</th>
                </tr>
              </thead>
              <tbody>
                {preview.groups.flatMap((g) =>
                  g.lines.map((line, i) => (
                    <tr key={g.key + ":" + i}>
                      <td>
                        {g.key}
                        <br />
                        {g.purpose}
                      </td>
                      <td>
                        {g.date}
                        <br />
                        {g.narration}
                      </td>
                      <td>
                        {line.accountCode || "Reviewed account"}
                        <br />
                        {line.memo}
                      </td>
                      <td>{ledgerAmount(String(line.debitPaise))}</td>
                      <td>{ledgerAmount(String(line.creditPaise))}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
          <div className={styles.actions}>
            <button
              disabled={busy || !preview.valid}
              onClick={() => void run("commit", preview.id)}
            >
              Create reviewed-import drafts
            </button>
            <button onClick={download}>Download import result</button>
          </div>
        </section>
      )}
      <h4>Import history</h4>
      <label>
        Reason to withdraw an unposted batch
        <input
          value={reason}
          maxLength={1000}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <div className={styles.queue}>
        {batches.map((batch) => (
          <article key={batch.id}>
            <h4>{batch.source_name}</h4>
            <p>
              {batch.status} · {batch.voucher_count} voucher groups ·{" "}
              {new Date(batch.created_at).toLocaleString("en-IN")}
            </p>
            {batch.status === "committed" && (
              <button
                disabled={busy || reason.trim().length < 3}
                onClick={() => void run("cancel", batch.id)}
              >
                Withdraw unposted import
              </button>
            )}
            {batch.errors.length > 0 && (
              <details>
                <summary>Validation issues</summary>
                {batch.errors.map((e, i) => (
                  <p key={i}>
                    {e.row ? `Row ${e.row}: ` : ""}
                    {e.message}
                  </p>
                ))}
              </details>
            )}
          </article>
        ))}
      </div>
      <p className={styles.note}>
        Submitted or approved drafts must be returned before withdrawal. Posted
        entries use reviewed reversals; there is no destructive reset or removal
        of posted prior-year data.
      </p>
    </section>
  );
}
