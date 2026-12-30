"use client";
import { useEffect, useState } from "react";
import { ledgerAmount, type LedgerBook } from "@/domain/ledger-system";
import type { TdsHistoryFact } from "@/domain/ledger-tds-history";
import { api } from "./operations-client";
import { useUnsavedProfile } from "./use-unsaved-profile";
import styles from "./unified-ledger-workspace.module.css";
type Batch = {
  id: string;
  coverage_through: string;
  deductor_tan: string;
  source_name: string;
  source_import_id?: string | null;
  source_reference: string;
  zero_declaration: boolean;
  rows: TdsHistoryFact[];
  status: string;
  version: number;
  created_by: string;
};
type Data = {
  actorId: string;
  permissions: { prepare: boolean; review: boolean };
  batches: Batch[];
};
export function LedgerTdsHistory({
  book,
  onDirty,
}: {
  book: LedgerBook;
  onDirty: (dirty: boolean) => void;
}) {
  const [data, setData] = useState<Data>(),
    [selected, setSelected] = useState<Batch>(),
    [coverage, setCoverage] = useState(""),
    [tan, setTan] = useState(""),
    [source, setSource] = useState(""),
    [sourceName, setSourceName] = useState("Reviewed history declaration"),
    [importId, setImportId] = useState<string | null>(null),
    [rows, setRows] = useState<TdsHistoryFact[]>([]),
    [complete, setComplete] = useState(false),
    [zero, setZero] = useState(false),
    [clean, setClean] = useState(""),
    [file, setFile] = useState<File>(),
    [previewErrors, setPreviewErrors] = useState<
      { row: number; message: string }[]
    >([]),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const path = `/api/staff/ledger/tds-history?book=${book}`;
  const current = JSON.stringify([
      coverage,
      tan,
      source,
      sourceName,
      rows,
      complete,
      zero,
      importId,
    ]),
    dirty =
      Boolean(file) ||
      (clean
        ? current !== clean
        : Boolean(
            coverage || tan || source || rows.length || complete || zero,
          ));
  const { guard, dialog } = useUnsavedProfile(dirty, false);
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);
  useEffect(() => {
    let active = true;
    api<Data>(path)
      .then((value) => {
        if (active) {
          setData(value);
          const batch = value.batches.find((b) => b.status === "approved");
          if (batch) {
            setSelected(batch);
            setCoverage(batch.coverage_through);
            setTan(batch.deductor_tan);
            setSource(batch.source_reference);
            setSourceName(batch.source_name);
            setImportId(batch.source_import_id ?? null);
            setRows(batch.rows);
            setComplete(true);
            setZero(batch.zero_declaration);
            setClean(
              JSON.stringify([
                batch.coverage_through,
                batch.deductor_tan,
                batch.source_reference,
                batch.source_name,
                batch.rows,
                true,
                batch.zero_declaration,
                batch.source_import_id ?? null,
              ]),
            );
          }
        }
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [path]);
  const editable = Boolean(
    data?.permissions.prepare &&
    (!selected ||
      (selected.created_by === data.actorId &&
        ["draft", "returned"].includes(selected.status))),
  );
  function load(batch?: Batch) {
    guard(() => {
      setSelected(batch);
      setCoverage(batch?.coverage_through ?? "");
      setTan(batch?.deductor_tan ?? "");
      setSource(batch?.source_reference ?? "");
      setSourceName(batch?.source_name ?? "Reviewed history declaration");
      setImportId(batch?.source_import_id ?? null);
      setRows(batch?.rows ?? []);
      setComplete(Boolean(batch));
      setZero(batch?.zero_declaration ?? false);
      setFile(undefined);
      setPreviewErrors([]);
      setReason("");
      setError("");
      setNotice("");
      setClean(
        JSON.stringify([
          batch?.coverage_through ?? "",
          batch?.deductor_tan ?? "",
          batch?.source_reference ?? "",
          batch?.source_name ?? "Reviewed history declaration",
          batch?.rows ?? [],
          Boolean(batch),
          batch?.zero_declaration ?? false,
          batch?.source_import_id ?? null,
        ]),
      );
    });
  }
  async function run(action: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (action === "preview") {
        if (!file)
          throw Error("Choose the completed historical tax workbook first.");
        const body = new FormData();
        body.set("file", file);
        const preview = await api<{
          id: string;
          rows: TdsHistoryFact[];
          errors: { row: number; message: string }[];
          sourceName: string;
        }>(path, body);
        setRows(preview.rows);
        setImportId(preview.id);
        if (preview.rows.length) setZero(false);
        setPreviewErrors(preview.errors);
        setSourceName(preview.sourceName);
      } else {
        if (action !== "save" && dirty)
          throw Error(
            "Save the latest history changes before submission or review.",
          );
        const result = await api<{ id: string }>(path, {
          action,
          id: selected?.id,
          version: selected?.version ?? 0,
          coverageThrough: coverage,
          deductorTan: tan,
          sourceReference: source,
          sourceName,
          importId,
          rows,
          completeDeclaration: complete,
          zeroDeclaration: zero,
          reason,
        });
        const next = await api<Data>(path);
        setData(next);
        const batch = next.batches.find((row) => row.id === result.id)!;
        setSelected(batch);
        setClean(current);
        setFile(undefined);
        setReason("");
        setNotice(
          action === "save"
            ? "Historical tax draft saved; no deductions were recalculated."
            : action === "approve"
              ? "Historical coverage independently approved. Retained deductions remain unchanged."
              : `Historical tax batch ${action === "submit" ? "submitted" : action === "return" ? "returned" : "rejected"}.`,
        );
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Reviewed TDS history" className={styles.reportPreview}>
      <header className={styles.heading}>
        <div>
          <h3>Year-to-date tax history</h3>
          <p className={styles.note}>
            FY 2026–27 · this book&apos;s TAN only. Financial opening balances
            do not establish tax history.
          </p>
        </div>
        {data?.permissions.prepare && (
          <button type="button" onClick={() => load()}>
            New historical coverage
          </button>
        )}
      </header>
      <p className={styles.note}>
        Import earlier deductions as reviewed facts. Deferred/liable base and
        reviewed rate support future catch-up; the original deductions are never
        recalculated. If there are no earlier facts, a preparer and a different
        reviewer must explicitly approve the zero declaration.
      </p>
      <div className={styles.fields}>
        <label>
          Historical tax version
          <select
            value={selected?.id ?? ""}
            disabled={busy}
            onChange={(event) =>
              load(data?.batches.find((row) => row.id === event.target.value))
            }
          >
            <option value="">New historical draft</option>
            {data?.batches.map((row) => (
              <option key={row.id} value={row.id}>
                {row.coverage_through} · {row.status} · version {row.version}
              </option>
            ))}
          </select>
        </label>
        <span>{selected?.status ?? "New draft"}</span>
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
      <fieldset disabled={busy || !editable}>
        <div className={styles.fields}>
          <label>
            Historical coverage through
            <input
              type="date"
              min="2026-03-31"
              max="2027-03-31"
              value={coverage}
              onChange={(event) => setCoverage(event.target.value)}
            />
          </label>
          <label>
            Historical deductor TAN
            <input
              maxLength={10}
              value={tan}
              onChange={(event) => setTan(event.target.value.toUpperCase())}
            />
          </label>
          <label>
            Historical source / reconciliation reference
            <textarea
              rows={3}
              value={source}
              maxLength={2000}
              onChange={(event) => setSource(event.target.value)}
            />
          </label>
        </div>
        <a className={styles.download} href={path + "&template=true"} download>
          Download historical tax template
        </a>
        <a
          className={styles.download}
          href={path + "&export=retained"}
          download
        >
          Download retained facts and reversal proposals for CA review
        </a>
        <p className={styles.note}>
          Credit/payment reversals reduce the reviewed base and exact liability
          using signed correction rows. Original deductions remain facts; this
          does not create an automatic tax refund.
        </p>
        <div className={styles.fields}>
          <label>
            Historical tax workbook
            <input
              type="file"
              accept=".xlsx,.csv"
              onChange={(event) => {
                setFile(event.target.files?.[0]);
                setPreviewErrors([]);
              }}
            />
          </label>
        </div>
        <button
          type="button"
          disabled={!file}
          onClick={() => void run("preview")}
        >
          Preview historical tax rows
        </button>
        <div className={styles.fields}>
          <label>
            <input
              type="checkbox"
              checked={complete}
              onChange={(event) => setComplete(event.target.checked)}
            />
            I confirm complete tax history through this date, including payee
            aliases, advances and credit/payment references.
          </label>
          <label>
            <input
              type="checkbox"
              checked={zero}
              onChange={(event) => setZero(event.target.checked)}
            />
            I explicitly declare no historical tax facts when the imported list
            is empty.
          </label>
        </div>
        <button
          type="button"
          disabled={!coverage || !tan || !complete || previewErrors.length > 0}
          onClick={() => void run("save")}
        >
          Save historical tax draft
        </button>
        {selected && (
          <button
            type="button"
            disabled={dirty}
            onClick={() => void run("submit")}
          >
            Submit historical tax coverage
          </button>
        )}
      </fieldset>
      {previewErrors.map((row) => (
        <p className={styles.error} key={row.row}>
          Source row {row.row}: {row.message}
        </p>
      ))}
      {!!rows.length && (
        <div className={styles.table}>
          <table>
            <thead>
              <tr>
                <th>Source row / date</th>
                <th>Canonical payee</th>
                <th>Rule / economic reference</th>
                <th>Recorded base INR</th>
                <th>Retained deduction INR</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index}>
                  <td>
                    {row.sourceRow ?? index + 1} · {row.date}
                  </td>
                  <td>{row.payeeKey}</td>
                  <td>
                    {row.ruleId} · {row.economicKey}
                  </td>
                  <td>{ledgerAmount(String(row.basePaise))}</td>
                  <td>{ledgerAmount(String(row.deductedPaise))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data?.permissions.review &&
        selected?.status === "submitted" &&
        selected.created_by !== data.actorId && (
          <>
            <label>
              Historical tax review reason
              <input
                className={styles.reason}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            <div className={styles.actions}>
              {["approve", "return", "reject"].map((action) => (
                <button
                  type="button"
                  key={action}
                  disabled={
                    busy ||
                    dirty ||
                    (action !== "approve" && reason.trim().length < 3)
                  }
                  onClick={() => void run(action)}
                >
                  {action === "approve"
                    ? "Approve historical coverage"
                    : action === "return"
                      ? "Return historical coverage"
                      : "Reject historical coverage"}
                </button>
              ))}
            </div>
          </>
        )}
      {dialog}
    </section>
  );
}
