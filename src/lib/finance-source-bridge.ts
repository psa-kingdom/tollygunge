import "server-only";
import { isDeepStrictEqual } from "node:util";
import type { PoolClient } from "pg";
import type { LedgerBook } from "@/domain/ledger-system";
import { ledgerDate } from "@/domain/ledger-system";
import { transaction, OperationError } from "./operation-api";
export const sourceKinds = [
  "finance_entry",
  "membership_payment",
  "finance_document",
  "legacy_journal",
] as const;
export type SourceKind = (typeof sourceKinds)[number];
export type SourceSnapshot = {
  id: string;
  kind: string;
  date: string;
  amountPaise: string;
  label: string;
  status: string;
  version: number;
  economicKey: string;
  eventId?: string | null;
  organiser?: string | null;
  data: Record<string, unknown>;
  lines?: Record<string, unknown>[];
  evidence?: Record<string, unknown>[];
};
export async function bridgeLock(db: PoolClient, book: LedgerBook) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
    "finance-bridge:" + book,
  ]);
}
export function withFinanceBridge<T>(
  book: LedgerBook,
  work: (db: PoolClient) => Promise<T>,
) {
  return transaction(async (db) => {
    await bridgeLock(db, book);
    return work(db);
  });
}
export async function sourceSnapshot(
  db: PoolClient,
  kind: SourceKind,
  id: string,
): Promise<SourceSnapshot> {
  let row: Record<string, unknown> | undefined;
  let evidence: Record<string, unknown>[] = [];
  let lines: Record<string, unknown>[] | undefined;
  if (kind === "finance_entry") {
    row = (
      await db.query(
        `SELECT f.id,f.kind,f.entry_date::text AS date,f.amount_paise::text AS amount,f.label,f.status,f.version,f.event_id,e.organiser,to_jsonb(f)-'created_at'-'reviewed_at' AS data FROM tpa.finance_entries f LEFT JOIN tpa.events e ON e.id=f.event_id WHERE f.id=$1 FOR SHARE OF f`,
        [id],
      )
    ).rows[0];
    evidence = (
      await db.query(
        "SELECT id,content_type,byte_size FROM tpa.finance_proofs WHERE entry_id=$1 ORDER BY id",
        [id],
      )
    ).rows;
  } else if (kind === "membership_payment") {
    row = (
      await db.query(
        `SELECT id,'receipt' AS kind,paid_on::text AS date,amount_paise::text AS amount,membership_number AS label,'approved' AS status,1 AS version,to_jsonb(m) AS data FROM tpa.membership_payments m WHERE id=$1 FOR SHARE`,
        [id],
      )
    ).rows[0];
  } else if (kind === "finance_document") {
    row = (
      await db.query(
        `SELECT d.id,d.kind,d.document_date::text AS date,d.amount_paise::text AS amount,d.narration AS label,d.status,d.version,to_jsonb(d)||jsonb_build_object('partyName',p.name) AS data FROM tpa.finance_documents d LEFT JOIN tpa.finance_parties p ON p.id=d.party_id WHERE d.id=$1 FOR SHARE OF d`,
        [id],
      )
    ).rows[0];
    evidence = (
      await db.query(
        "SELECT id,name,content_type,byte_size FROM tpa.finance_document_evidence WHERE document_id=$1 ORDER BY id",
        [id],
      )
    ).rows;
  } else {
    row = (
      await db.query(
        `SELECT id,'journal' AS kind,entry_date::text AS date,coalesce((SELECT sum(debit_paise) FROM tpa.journal_lines WHERE journal_id=j.id),0)::text AS amount,narration AS label,status,version,to_jsonb(j) AS data FROM tpa.journal_entries j WHERE id=$1 FOR SHARE`,
        [id],
      )
    ).rows[0];
    lines = (
      await db.query(
        "SELECT l.account_id,a.code,a.name,a.class,l.debit_paise::text,l.credit_paise::text,l.memo FROM tpa.journal_lines l JOIN tpa.ledger_accounts a ON a.id=l.account_id WHERE l.journal_id=$1 ORDER BY l.line_number",
        [id],
      )
    ).rows;
  }
  if (!row) throw new OperationError("Source not found.", 404);
  const data = row.data as Record<string, unknown>;
  const economicKey =
    kind === "legacy_journal" &&
    ["finance_entry", "membership_payment"].includes(String(data.source_kind))
      ? `${data.source_kind}:${data.source_id}`
      : `${kind}:${id}`;
  return {
    id,
    kind: String(row.kind),
    date: ledgerDate(row.date),
    amountPaise: String(row.amount),
    label: String(row.label),
    status: String(row.status),
    version: Number(row.version),
    eventId: row.event_id as string | null,
    organiser: row.organiser as string | null,
    data,
    lines,
    evidence,
    economicKey,
  };
}
export function sameSource(left: unknown, right: unknown) {
  return isDeepStrictEqual(
    JSON.parse(JSON.stringify(left)),
    JSON.parse(JSON.stringify(right)),
  );
}
export async function sourceCandidates(
  db: PoolClient,
  scope: { book?: string; eventId?: string; sourceId?: string } = {},
) {
  return (
    await db.query(
      `SELECT * FROM (
  SELECT f.id,'finance_entry' AS source_kind,f.kind,f.entry_date::text AS source_date,f.amount_paise::text AS amount_paise,f.label,f.status,f.version,e.organiser,f.event_id,e.title AS event_title FROM tpa.finance_entries f LEFT JOIN tpa.events e ON e.id=f.event_id WHERE f.status<>'superseded'
  UNION ALL SELECT m.id,'membership_payment','receipt',m.paid_on::text,m.amount_paise::text,m.membership_number,'approved',1,NULL,NULL::uuid,NULL::text FROM tpa.membership_payments m
  UNION ALL SELECT d.id,'finance_document',d.kind,d.document_date::text,d.amount_paise::text,d.narration,d.status,d.version,NULL,NULL::uuid,NULL::text FROM tpa.finance_documents d
  UNION ALL SELECT j.id,'legacy_journal','journal',j.entry_date::text,coalesce((SELECT sum(debit_paise) FROM tpa.journal_lines WHERE journal_id=j.id),0)::text,j.narration,j.status,j.version,NULL,NULL::uuid,NULL::text FROM tpa.journal_entries j WHERE j.status='posted'
 ) sources WHERE ($1='' OR event_id=nullif($1,'')::uuid) AND ($2='' OR id=nullif($2,'')::uuid)
 AND ($3='' OR NOT EXISTS(SELECT 1 FROM tpa.finance_ownership_requests r WHERE r.source_kind=sources.source_kind AND r.source_id=sources.id AND r.status IN ('submitted','approved') AND r.book_id<>$3))
 ORDER BY source_date DESC,id LIMIT 500`,
      [scope.eventId || "", scope.sourceId || "", scope.book || ""],
    )
  ).rows;
}
export async function requiredSources(
  db: PoolClient,
  book: LedgerBook,
  from: string,
  to: string,
) {
  return (
    await db.query(
      "SELECT id,source_kind,source_id,source_snapshot FROM tpa.finance_ownership_requests WHERE book_id=$1 AND status='approved' AND posting_required AND (source_snapshot->>'date')::date BETWEEN $2::date AND $3::date ORDER BY id",
      [book, from, to],
    )
  ).rows;
}
