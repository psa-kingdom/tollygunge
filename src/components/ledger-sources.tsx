"use client";
import { useEffect, useState } from "react";
import type { LedgerDestination } from "@/domain/ledger-overview";
import { api } from "./operations-client";
import { MasterSearch, type Account } from "./ledger-master-search";
import { ledgerAmount, type LedgerBook } from "@/domain/ledger-system";
import styles from "./unified-ledger-workspace.module.css";
type Snapshot = {
  eventId?: string;
  kind: string;
  date: string;
  label: string;
  amountPaise: string;
  lines?: { account_id: string; code: string; name: string; class: string }[];
  evidence?: { id: string; name?: string; content_type: string }[];
};
type RequestRow = {
  id: string;
  source_kind: string;
  source_id: string;
  source_snapshot: Snapshot;
  status: string;
  version: number;
  created_by: string;
  reason: string;
  posting_required: boolean;
};
type Data = {
  actorId: string;
  permissions: { prepare: boolean; review: boolean };
  candidates: {
    id: string;
    source_kind: string;
    label: string;
    source_date: string;
    amount_paise: string;
    status: string;
    version: number;
    organiser?: string;
    event_id?: string;
    event_title?: string;
    canReview: boolean;
  }[];
  requests: RequestRow[];
  transfers: {
    id: string;
    ownership_id: string;
    received_at: string | null;
    cancelled_at: string | null;
  }[];
  vouchers: {
    id: string;
    source_receipt_id: string;
    number: string | null;
    status: string;
  }[];
  documents: { id: string; source_receipt_id: string; status: string }[];
  history: {
    request_id: string;
    action: string;
    reason: string;
    recorded_at: string;
  }[];
};
export function LedgerSources({
  book,
  onDirty,
  initialEventId = "",
  initialSourceId = "",
  onOpen,
}: {
  book: LedgerBook;
  onDirty: (dirty: boolean) => void;
  initialEventId?: string;
  initialSourceId?: string;
  onOpen?: (destination: LedgerDestination) => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [sourceId, setSourceId] = useState(initialSourceId);
  const [eventId, setEventId] = useState(initialEventId);
  const path =
    "/api/staff/ledger/sources?book=" +
    book +
    (eventId ? "&event=" + encodeURIComponent(eventId) : "") +
    (sourceId ? "&source=" + encodeURIComponent(sourceId) : "");
  const [data, setData] = useState<Data>(),
    [accounts, setAccounts] = useState<Account[]>([]),
    [reason, setReason] = useState(""),
    [postingRequired, setPosting] = useState(true),
    [selection, setSelection] = useState(""),
    [search, setSearch] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [settlement, setSettlement] = useState(""),
    [classification, setClassification] = useState(""),
    [party, setParty] = useState(""),
    [mapping, setMapping] = useState<Record<string, string>>({});
  useEffect(() => {
    onDirty(
      !!reason ||
        !!settlement ||
        !!classification ||
        !!party ||
        Object.keys(mapping).length > 0,
    );
    return () => onDirty(false);
  }, [reason, settlement, classification, party, mapping, onDirty]);
  useEffect(() => {
    let active = true;
    Promise.all([
      api<Data>(path),
      api<{ accounts: Account[] }>(
        "/api/staff/ledger/accounts?book=" + book + "&approved=true",
      ),
    ])
      .then(([d, a]) => {
        if (active) {
          setData(d);
          setError("");
          setAccounts(a.accounts);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [path, book, attempt]);
  async function run(
    action: string,
    row?: RequestRow,
    source?: Data["candidates"][number],
    transferId?: string,
  ) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const selected =
        source ??
        data?.candidates.find((s) => s.source_kind + ":" + s.id === selection);
      const result = await api<{
        needsDocumentReview?: boolean;
        referenceOnly?: boolean;
        alreadyPrepared?: boolean;
      }>(path, {
        action,
        id: row?.id,
        version: row?.version ?? selected?.version,
        sourceKind: selected?.source_kind,
        sourceId: selected?.id,
        reason,
        postingRequired,
        settlementAccountId: settlement,
        classificationAccountId: classification,
        partyAccountId: party,
        accountMap: mapping,
        transferId,
      });
      setData(await api<Data>(path));
      setReason("");
      setSettlement("");
      setClassification("");
      setParty("");
      setMapping({});
      setNotice(
        result.needsDocumentReview
          ? "Document and evidence imported as a draft. Complete its review in Documents, then prepare its ledger voucher here."
          : result.referenceOnly
            ? "Source imported as reference-only. It does not enter balances."
            : action === "prepare"
              ? "Source voucher saved to Pending. Review and post it through the normal workflow."
              : "Ownership / operational review saved. No ledger balance changed.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!data)
    return (
      <p role={error ? "alert" : "status"}>
        {error || "Loading sources and ownership…"}
        {error && (
          <button
            type="button"
            onClick={() => setAttempt((value) => value + 1)}
          >
            Retry sources
          </button>
        )}
      </p>
    );
  const needsPreparation = data.requests.some((request) => {
    if (request.status !== "approved") return false;
    const transfer = data.transfers.find(
      (ticket) => ticket.ownership_id === request.id && !ticket.cancelled_at,
    );
    if (!request.posting_required) return !transfer?.received_at;
    return (
      !transfer ||
      !data.vouchers.some(
        (voucher) =>
          voucher.source_receipt_id === transfer.id &&
          !["rejected", "cancelled"].includes(voucher.status),
      )
    );
  });
  const candidates = data.candidates.filter(
    (s) =>
      (!sourceId || s.id === sourceId) &&
      (!eventId ||
        s.event_id === eventId ||
        data.requests.some(
          (r) => r.source_id === s.id && r.source_snapshot.eventId === eventId,
        )) &&
      (s.label + " " + s.source_kind + " " + s.source_date)
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  return (
    <section className={styles.panel} aria-label="Sources and ownership">
      <header className={styles.sectionHeading}>
        <div>
          <p className={styles.eyebrow}>Source to ledger</p>
          <h3>Sources & ownership</h3>
        </div>
        {sourceId &&
          data.candidates.find((source) => source.id === sourceId) && (
            <p className={styles.amount}>
              {data.candidates.find((source) => source.id === sourceId)?.label}
              <br />
              INR{" "}
              {ledgerAmount(
                data.candidates.find((source) => source.id === sourceId)!
                  .amount_paise,
              )}
            </p>
          )}
      </header>
      {sourceId && (
        <p className={styles.note}>
          Showing one source record.{" "}
          <button
            type="button"
            onClick={() =>
              onOpen
                ? onOpen({
                    module: "Vouchers",
                    area: "Sources & ownership",
                    search: eventId,
                  })
                : setSourceId("")
            }
          >
            Show all records
          </button>
        </p>
      )}
      {eventId && (
        <p className={styles.note}>
          Showing the retained source trail for this event.{" "}
          <button
            type="button"
            onClick={() =>
              onOpen
                ? onOpen({ module: "Vouchers", area: "Sources & ownership" })
                : setEventId("")
            }
          >
            Show all sources
          </button>
        </p>
      )}
      <p className={styles.note}>
        Website receipts, membership payments, documents and historical journals
        enter this database only after an independent ownership decision.
        Imports retain original IDs, evidence and amounts. They create drafts
        for review; retries reuse the same transfer. Use reference-only when an
        accountant confirms the amount is already included in opening balances.
      </p>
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
      <div className={styles.fields}>
        <label>
          Find a source
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <label>
          Ownership / operational review reason
          <input
            value={reason}
            maxLength={1000}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
      </div>
      {data.permissions.prepare && (
        <div className={styles.fields}>
          <label>
            Source to assign
            <select
              aria-label="Source to assign"
              value={selection}
              onChange={(e) => setSelection(e.target.value)}
            >
              <option value="">Choose an approved source</option>
              {candidates
                .filter(
                  (s) =>
                    ["approved", "posted"].includes(s.status) &&
                    !data.requests.some(
                      (r) =>
                        r.source_kind === s.source_kind &&
                        r.source_id === s.id &&
                        ["approved", "submitted"].includes(r.status),
                    ),
                )
                .map((s) => (
                  <option
                    key={s.source_kind + ":" + s.id}
                    value={s.source_kind + ":" + s.id}
                  >
                    {s.source_date} · {s.label} · INR{" "}
                    {ledgerAmount(s.amount_paise)}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Accounting treatment
            <select
              value={String(postingRequired)}
              onChange={(e) => setPosting(e.target.value === "true")}
            >
              <option value="true">Requires a reviewed ledger voucher</option>
              <option value="false">
                Reference only / included in reviewed opening balances
              </option>
            </select>
          </label>
          <button
            disabled={busy || !selection || reason.trim().length < 3}
            onClick={() => void run("propose")}
          >
            Propose ownership in these books
          </button>
        </div>
      )}
      {candidates.some((s) => s.canReview) && (
        <details>
          <summary>Operational submissions awaiting approval</summary>
          {candidates
            .filter((s) => s.canReview)
            .map((s) => (
              <article key={s.id} className={styles.queueItem}>
                <h4>{s.label}</h4>
                <p>
                  {s.source_date} · INR {ledgerAmount(s.amount_paise)} ·{" "}
                  {s.status}
                  {s.organiser ? " · Event organiser: " + s.organiser : ""}
                </p>
                <div className={styles.actions}>
                  <button
                    disabled={busy || reason.trim().length < 3}
                    onClick={() => void run("source.approve", undefined, s)}
                  >
                    Approve operational source
                  </button>
                  <button
                    disabled={busy || reason.trim().length < 3}
                    onClick={() => void run("source.return", undefined, s)}
                  >
                    Return operational source
                  </button>
                </div>
              </article>
            ))}
        </details>
      )}
      {data.permissions.prepare && needsPreparation && (
        <>
          <h4>Import mappings</h4>
          <p className={styles.note}>
            These choices are recorded in the resulting draft journal. Review
            its debit/credit classification before posting. They do not transfer
            money.
          </p>
          <div className={styles.fields}>
            <MasterSearch
              book={book}
              label="Source settlement / counterparty account"
              classes={["asset", "liability"]}
              accounts={accounts}
              value={settlement}
              onChange={setSettlement}
            />
            <MasterSearch
              book={book}
              label="Source classification account"
              accounts={accounts}
              value={classification}
              onChange={setClassification}
            />
            <MasterSearch
              book={book}
              label="Imported document counterparty account"
              classes={["asset", "liability"]}
              accounts={accounts}
              value={party}
              onChange={setParty}
            />
          </div>
        </>
      )}
      <div className={styles.queue}>
        {data.requests
          .filter(
            (row) =>
              (!sourceId || row.source_id === sourceId) &&
              (!eventId || row.source_snapshot.eventId === eventId),
          )
          .map((row) => {
            const transfer = data.transfers.find(
                (t) => t.ownership_id === row.id && !t.cancelled_at,
              ),
              voucher = transfer
                ? data.vouchers.find(
                    (v) =>
                      v.source_receipt_id === transfer.id &&
                      !["rejected", "cancelled"].includes(v.status),
                  )
                : undefined,
              document = transfer
                ? data.documents.find(
                    (d) => d.source_receipt_id === transfer.id,
                  )
                : undefined;
            return (
              <article key={row.id} className={styles.sourceRecord}>
                <ol
                  className={styles.workflowTrail}
                  aria-label="Source progress"
                >
                  <li data-complete>Source retained</li>
                  <li data-complete={row.status === "approved"}>
                    Ownership · {row.status}
                  </li>
                  <li data-complete={!!transfer?.received_at}>
                    Transfer ·{" "}
                    {transfer?.received_at ? "received" : "not received"}
                  </li>
                  <li data-complete={voucher?.status === "posted"}>
                    {voucher
                      ? "Voucher · " + voucher.status
                      : document
                        ? "Document · " + document.status
                        : "Not prepared"}
                  </li>
                </ol>
                <h4>{row.source_snapshot.label}</h4>
                <p>
                  {row.source_snapshot.date} · INR{" "}
                  {ledgerAmount(row.source_snapshot.amountPaise)} · {row.status}{" "}
                  ·{" "}
                  {row.posting_required ? "Posting required" : "Reference only"}
                </p>
                <p className={styles.note}>Ownership reason: {row.reason}</p>
                {voucher && (
                  <p>
                    Ledger voucher: {voucher.number || "Unnumbered draft"} ·{" "}
                    {voucher.status}.
                    {onOpen && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpen({
                            module: "Daybook",
                            filter: "all",
                            search: voucher.id,
                            allDates: true,
                          })
                        }
                      >
                        Open linked voucher
                      </button>
                    )}
                  </p>
                )}
                {document && (
                  <p>
                    Imported document: {document.status}.
                    {onOpen && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpen({
                            module: "Vouchers",
                            area: "Documents",
                            recordId: document.id,
                          })
                        }
                      >
                        Open linked document
                      </button>
                    )}
                  </p>
                )}
                {data.permissions.prepare &&
                  row.source_snapshot.lines &&
                  row.status === "approved" &&
                  !voucher && (
                    <div className={styles.fields}>
                      {row.source_snapshot.lines
                        .filter(
                          (line, i, all) =>
                            all.findIndex(
                              (a) => a.account_id === line.account_id,
                            ) === i,
                        )
                        .map((line) => (
                          <MasterSearch
                            key={line.account_id}
                            book={book}
                            label={
                              "Map historical " + line.code + " " + line.name
                            }
                            classes={[line.class]}
                            accounts={accounts}
                            value={mapping[line.account_id] || ""}
                            onChange={(id) =>
                              setMapping({ ...mapping, [line.account_id]: id })
                            }
                          />
                        ))}
                    </div>
                  )}
                <div className={styles.actions}>
                  {data.permissions.prepare &&
                    row.status === "returned" &&
                    row.created_by === data.actorId && (
                      <button
                        disabled={busy}
                        onClick={() => void run("submit", row)}
                      >
                        Resubmit unchanged ownership
                      </button>
                    )}
                  {data.permissions.review &&
                    row.created_by !== data.actorId &&
                    row.status === "submitted" && (
                      <>
                        <button
                          disabled={busy}
                          onClick={() => void run("approve", row)}
                        >
                          Approve ownership
                        </button>
                        <button
                          disabled={busy || reason.trim().length < 3}
                          onClick={() => void run("return", row)}
                        >
                          Return ownership
                        </button>
                        <button
                          disabled={busy || reason.trim().length < 3}
                          onClick={() => void run("reject", row)}
                        >
                          Reject ownership
                        </button>
                      </>
                    )}
                  {data.permissions.review &&
                    row.created_by !== data.actorId &&
                    row.status === "approved" &&
                    !transfer && (
                      <button
                        disabled={busy || reason.trim().length < 3}
                        onClick={() => void run("revoke", row)}
                      >
                        Revoke unused ownership
                      </button>
                    )}
                  {data.permissions.prepare &&
                    row.status === "approved" &&
                    !voucher && (
                      <button
                        disabled={busy}
                        onClick={() => void run("prepare", row)}
                      >
                        {row.source_kind === "finance_document" && !document
                          ? "Import document and evidence"
                          : row.posting_required
                            ? "Prepare source voucher"
                            : "Import reference only"}
                      </button>
                    )}
                  {data.permissions.review &&
                    transfer &&
                    !transfer.received_at &&
                    !voucher &&
                    !document && (
                      <button
                        disabled={busy || reason.trim().length < 3}
                        onClick={() =>
                          void run(
                            "transfer.cancel",
                            row,
                            undefined,
                            transfer.id,
                          )
                        }
                      >
                        Cancel unreceived transfer
                      </button>
                    )}
                </div>
                <details>
                  <summary>Ownership history and source evidence</summary>
                  <ol>
                    {data.history
                      .filter((h) => h.request_id === row.id)
                      .map((h, i) => (
                        <li key={i}>
                          {h.action} ·{" "}
                          {new Date(h.recorded_at).toLocaleString("en-IN")}{" "}
                          {h.reason}
                        </li>
                      ))}
                  </ol>
                  {transfer &&
                    row.source_snapshot.evidence?.map((file) => (
                      <p key={file.id}>
                        <a
                          href={`/api/staff/ledger/sources/evidence?book=${book}&receipt=${transfer.id}&file=${file.id}`}
                        >
                          {file.name ||
                            "Original " + file.content_type + " proof"}
                        </a>
                      </p>
                    ))}
                </details>
              </article>
            );
          })}
      </div>
      {!data.requests.length && (
        <p>
          No ownership decisions for these books yet. Existing records remain
          unassigned until reviewed.
        </p>
      )}
    </section>
  );
}
