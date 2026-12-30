import { hasPermission } from "@/domain/access";
import { ledgerDate } from "@/domain/ledger-system";
import { uuid, text } from "@/domain/operations";
import {
  ledgerContext,
  ledgerInput,
  approvedBookConfiguration,
} from "@/lib/ledger-book-api";
import { ledgerTransaction } from "@/lib/finance-database";
import {
  withFinanceBridge,
  requiredSources,
} from "@/lib/finance-source-bridge";
import { operation, jsonBody, OperationError } from "@/lib/operation-api";
import type { PoolClient } from "pg";
async function closingSnapshot(
  db: PoolClient,
  book: string,
  period: { id: string; starts_on: string; ends_on: string },
  required: { id: string }[],
) {
  const missing = (
    await db.query(
      `SELECT id FROM unnest($2::uuid[]) x(id) WHERE NOT EXISTS(SELECT 1 FROM tpa.finance_book_source_receipts r JOIN tpa.finance_book_vouchers v ON v.book_id=r.book_id AND v.source_receipt_id=r.id AND v.status='posted' WHERE r.book_id=$1 AND r.ownership_id=x.id)`,
      [book, required.map((r) => r.id)],
    )
  ).rowCount;
  const pending = (
    await db.query(
      "SELECT count(*)::int n FROM tpa.finance_book_vouchers WHERE book_id=$1 AND entry_date BETWEEN $2::date AND $3::date AND status NOT IN ('posted','rejected','cancelled')",
      [book, period.starts_on, period.ends_on],
    )
  ).rows[0].n;
  const documents = (
    await db.query(
      `SELECT count(*)::int n FROM tpa.finance_book_documents d WHERE d.book_id=$1 AND d.document_date BETWEEN $2::date AND $3::date AND d.status<>'rejected' AND d.posting_required AND NOT EXISTS(SELECT 1 FROM tpa.finance_book_voucher_documents l JOIN tpa.finance_book_vouchers v ON v.book_id=l.book_id AND v.id=l.voucher_id AND v.status='posted' WHERE l.book_id=d.book_id AND l.document_id=d.id)`,
      [book, period.starts_on, period.ends_on],
    )
  ).rows[0].n;
  if (pending || missing || documents)
    throw new OperationError(
      `Resolve ${pending} pending vouchers, ${missing} required sources and ${documents} unposted documents before closing.`,
      409,
    );
  const balances = (
    await db.query(
      `SELECT a.id,a.code,a.name,a.class,a.group_name,a.details,
    coalesce(sum(l.debit_paise-l.credit_paise) FILTER(WHERE v.entry_date<$2::date),0)::text AS opening_paise,
    coalesce(sum(l.debit_paise) FILTER(WHERE v.entry_date BETWEEN $2::date AND $3::date),0)::text AS debit_paise,
    coalesce(sum(l.credit_paise) FILTER(WHERE v.entry_date BETWEEN $2::date AND $3::date),0)::text AS credit_paise,
    coalesce(sum(l.debit_paise-l.credit_paise),0)::text AS closing_paise,
    coalesce(sum(l.debit_paise-l.credit_paise),0)::text AS balance_paise
    FROM tpa.finance_book_accounts a LEFT JOIN(tpa.finance_book_voucher_lines l JOIN tpa.finance_book_vouchers v ON v.book_id=l.book_id AND v.id=l.voucher_id AND v.status='posted' AND v.entry_date<=$3::date) ON l.book_id=a.book_id AND l.account_id=a.id WHERE a.book_id=$1 GROUP BY a.id ORDER BY a.code`,
      [book, period.starts_on, period.ends_on],
    )
  ).rows;
  if (
    balances.reduce(
      (sum, row) => sum + BigInt(row.balance_paise),
      BigInt(0),
    ) !== BigInt(0)
  )
    throw new OperationError(
      "The closing trial balance does not balance.",
      409,
    );
  const totals = (
    await db.query(
      `SELECT count(DISTINCT v.id)::int AS vouchers,coalesce(sum(l.debit_paise),0)::text AS debit_paise,coalesce(sum(l.credit_paise),0)::text AS credit_paise FROM tpa.finance_book_vouchers v JOIN tpa.finance_book_voucher_lines l ON l.book_id=v.book_id AND l.voucher_id=v.id WHERE v.book_id=$1 AND v.status='posted' AND v.entry_date BETWEEN $2::date AND $3::date`,
      [book, period.starts_on, period.ends_on],
    )
  ).rows[0];
  if (totals.debit_paise !== totals.credit_paise)
    throw new OperationError("Period movements do not balance.", 409);
  const company = await approvedBookConfiguration(
      db,
      book,
      "company",
      period.ends_on,
    ),
    statements = await approvedBookConfiguration(
      db,
      book,
      "statements",
      period.ends_on,
    );
  return {
    company: company?.payload ?? null,
    policies: statements?.payload ?? null,
    balances,
    totals,
    requiredSourceIds: required.map((r) => r.id),
    basis:
      "Posted vouchers only; all required owned sources and documents resolved",
    recordedAt: new Date().toISOString(),
  };
}
export async function GET(request: Request) {
  return operation(async () => {
    const { book, actor } = await ledgerContext(request);
    return ledgerTransaction(book, async (db) => ({
      periods: (
        await db.query(
          "SELECT *,starts_on::text,ends_on::text FROM tpa.finance_book_periods WHERE book_id=$1 ORDER BY tpa.finance_book_periods.starts_on DESC",
          [book],
        )
      ).rows,
      history: (
        await db.query(
          "SELECT * FROM tpa.finance_book_period_history WHERE book_id=$1 ORDER BY recorded_at DESC LIMIT 500",
          [book],
        )
      ).rows,
      actorId: actor.id,
      permissions: {
        configure: hasPermission(actor.roles, "accounting:configure"),
        review: hasPermission(actor.roles, "accounting:review"),
      },
    }));
  });
}
export async function POST(request: Request) {
  return operation(async () => {
    const { book, actor } = await ledgerContext(request, true),
      body = (await jsonBody(request)) as Record<string, unknown>,
      action = String(body.action);
    const prepare = [
        "create",
        "submit",
        "close.request",
        "reopen.request",
      ].includes(action),
      review = [
        "approve",
        "return",
        "reject",
        "close.approve",
        "close.return",
        "reopen.approve",
        "reopen.return",
      ].includes(action);
    if (!prepare && !review)
      throw new OperationError("Choose a period action.");
    if (
      !hasPermission(
        actor.roles,
        prepare ? "accounting:configure" : "accounting:review",
      )
    )
      throw new OperationError("Access denied.", 403);
    const reason = text(body.reason ?? "", "Period reason", 1000);
    if (
      [
        "return",
        "reject",
        "close.request",
        "close.return",
        "reopen.request",
        "reopen.return",
        "reopen.approve",
      ].includes(action) &&
      reason.trim().length < 3
    )
      throw new OperationError("Record the reason for this period decision.");
    return withFinanceBridge(book, (core) =>
      ledgerTransaction(book, async (db) => {
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          "finance-ledger:" + book,
        ]);
        let row;
        if (action === "create") {
          const start = ledgerInput(() => ledgerDate(body.startsOn)),
            end = ledgerInput(() => ledgerDate(body.endsOn));
          if (start > end)
            throw new OperationError("The period end must follow its start.");
          if (
            (
              await db.query(
                "SELECT 1 FROM tpa.finance_book_periods WHERE book_id=$1 AND status<>'rejected' AND starts_on<=$3::date AND ends_on>=$2::date",
                [book, start, end],
              )
            ).rowCount
          )
            throw new OperationError(
              "This period overlaps an existing financial period.",
              409,
            );
          row = (
            await db.query(
              "INSERT INTO tpa.finance_book_periods(book_id,code,starts_on,ends_on,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$5) RETURNING *,starts_on::text,ends_on::text",
              [
                book,
                text(body.code, "Period code", 60, 1),
                start,
                end,
                actor.id,
              ],
            )
          ).rows[0];
        } else {
          row = (
            await db.query(
              "SELECT *,starts_on::text,ends_on::text FROM tpa.finance_book_periods WHERE book_id=$1 AND id=$2 FOR UPDATE",
              [book, uuid(body.id)],
            )
          ).rows[0];
          if (!row)
            throw new OperationError("Period not found in these books.", 404);
          if (row.version !== body.version)
            throw new OperationError(
              "Period changed. Reload before continuing.",
              409,
            );
          const transitions: Record<string, [string[], string]> = {
            submit: [["draft", "returned"], "submitted"],
            approve: [["submitted"], "open"],
            return: [["submitted"], "returned"],
            reject: [["submitted"], "rejected"],
            "close.request": [["open"], "close_requested"],
            "close.approve": [["close_requested"], "closed"],
            "close.return": [["close_requested"], "open"],
            "reopen.request": [["closed"], "reopen_requested"],
            "reopen.approve": [["reopen_requested"], "open"],
            "reopen.return": [["reopen_requested"], "closed"],
          };
          const [states, status] = transitions[action];
          if (!states.includes(row.status))
            throw new OperationError("Use the current period workflow.", 409);
          if (action === "submit" && row.created_by !== actor.id)
            throw new OperationError(
              "Only the period preparer submits it.",
              403,
            );
          if (review && row.requested_by === actor.id)
            throw new OperationError(
              "A different person must review this period request.",
              403,
            );
          let snapshot = row.close_snapshot;
          if (["close.request", "close.approve"].includes(action))
            snapshot = await closingSnapshot(
              db,
              book,
              row,
              await requiredSources(core, book, row.starts_on, row.ends_on),
            );
          row = (
            await db.query(
              `UPDATE tpa.finance_book_periods SET status=$3,version=version+1,updated_by=$4,requested_by=CASE WHEN $5 THEN $4 ELSE requested_by END,reviewed_by=CASE WHEN $6 THEN $4 ELSE reviewed_by END,close_snapshot=$7,closed_at=CASE WHEN $3='closed' AND status='close_requested' THEN now() ELSE closed_at END WHERE book_id=$1 AND id=$2 RETURNING *,starts_on::text,ends_on::text`,
              [book, row.id, status, actor.id, prepare, review, snapshot],
            )
          ).rows[0];
        }
        await db.query(
          "INSERT INTO tpa.finance_book_period_history(book_id,period_id,version,action,actor_id,reason,snapshot) VALUES($1,$2,$3,$4,$5,$6,$7)",
          [book, row.id, row.version, action, actor.id, reason, row],
        );
        return { id: row.id, status: row.status, version: row.version };
      }),
    );
  });
}
