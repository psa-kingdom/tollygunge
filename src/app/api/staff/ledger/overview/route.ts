import { periodMovementSql } from "@/lib/ledger-reporting-sql";
import { hasPermission } from "@/domain/access";
import { ledgerDate } from "@/domain/ledger-system";
import {
  ledgerReportTotals,
  type LedgerOverviewData,
} from "@/domain/ledger-overview";
import { ledgerContext, ledgerInput } from "@/lib/ledger-book-api";
import { ledgerTransaction } from "@/lib/finance-database";
import { ledgerReportBalances } from "@/lib/ledger-report-balances";
import { operation, OperationError, transaction } from "@/lib/operation-api";

export async function GET(request: Request) {
  return operation(async () => {
    const { actor, book } = await ledgerContext(request);
    const query = new URL(request.url).searchParams;
    const from = query.get("from") || "0001-01-01";
    const to =
      query.get("to") ||
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());
    ledgerInput(() => {
      ledgerDate(from);
      ledgerDate(to);
    });
    if (from > to)
      throw new OperationError("Report end must follow its start.");
    const permissions = {
      prepare: hasPermission(actor.roles, "accounting:prepare"),
      review: hasPermission(actor.roles, "accounting:review"),
      post: hasPermission(actor.roles, "accounting:post"),
      configure: hasPermission(actor.roles, "accounting:configure"),
    };
    const local = await ledgerTransaction(book, async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      const { balances, closed } = await ledgerReportBalances(
        db,
        book,
        from,
        to,
      );
      const queue = (
        await db.query(
          `SELECT
        count(*) FILTER(WHERE status='draft' AND created_by=$2)::int AS drafts,
        count(*) FILTER(WHERE status='returned' AND created_by=$2)::int AS returned,
        count(*) FILTER(WHERE status='submitted' AND created_by<>$2)::int AS review,
        count(*) FILTER(WHERE status='approved')::int AS approved
        FROM tpa.finance_book_vouchers WHERE book_id=$1`,
          [book, actor.id],
        )
      ).rows[0];
      const configurations = (
        await db.query(
          `SELECT DISTINCT kind FROM tpa.finance_book_configuration
        WHERE book_id=$1 AND status='approved' AND effective_from<=$2::date`,
          [book, to],
        )
      ).rows.map((r) => r.kind);
      const period = (
        await db.query(
          `SELECT status FROM tpa.finance_book_periods
        WHERE book_id=$1 AND starts_on<=$2::date AND ends_on>=$2::date AND status IN ('open','close_requested','closed','reopen_requested')`,
          [book, to],
        )
      ).rows[0];
      const accountClasses = (
        await db.query(
          `SELECT DISTINCT class FROM tpa.finance_book_accounts
          WHERE book_id=$1 AND status='approved' AND active`,
          [book],
        )
      ).rows.map((r) => r.class);
      const readiness: LedgerOverviewData["readiness"] = [
        {
          id: "company",
          label: "Company identity",
          complete: configurations.includes("company"),
          destination: { module: "Settings", area: "company" },
        },
        {
          id: "periods",
          label: "Financial period",
          complete: !!period,
          destination: { module: "Settings", area: "periods" },
        },
        {
          id: "accounts",
          label: "Working accounts",
          complete: ["asset", "income", "expense"].every((c) =>
            accountClasses.includes(c),
          ),
          destination: { module: "Chart of accounts" },
        },
        {
          id: "tds",
          label: "Tax policy",
          complete: configurations.includes("tds"),
          destination: { module: "Settings", area: "tds" },
        },
        {
          id: "numbering",
          label: "Voucher numbering",
          complete: configurations.includes("numbering"),
          destination: { module: "Settings", area: "numbering" },
        },
        {
          id: "statements",
          label: "Statement preferences",
          complete: configurations.includes("statements"),
          destination: { module: "Settings", area: "statements" },
        },
      ];
      const trendFrom = (
        await db.query(
          "SELECT greatest($1::date,(date_trunc('month',$2::date)-interval '11 months')::date)::text AS date",
          [from, to],
        )
      ).rows[0].date as string;
      const trend = (
        await db.query(
          `WITH months AS (
        SELECT generate_series(date_trunc('month',$2::date),date_trunc('month',$3::date),interval '1 month') AS month
      ), movements AS (
        SELECT date_trunc('month',v.entry_date) AS month,
          sum(CASE WHEN a.class='income' THEN l.credit_paise-l.debit_paise ELSE 0 END) AS income,
          sum(CASE WHEN a.class='expense' THEN l.debit_paise-l.credit_paise ELSE 0 END) AS expense
        FROM tpa.finance_book_vouchers v JOIN tpa.finance_book_voucher_lines l ON l.book_id=v.book_id AND l.voucher_id=v.id
        JOIN tpa.finance_book_accounts a ON a.book_id=l.book_id AND a.id=l.account_id AND a.status='approved'
        LEFT JOIN tpa.finance_book_vouchers opening_source ON opening_source.book_id=v.book_id AND opening_source.id=v.reversal_of
        WHERE v.book_id=$1 AND v.status='posted' AND ${periodMovementSql} AND v.entry_date BETWEEN $2::date AND $3::date GROUP BY 1
      ) SELECT to_char(m.month,'YYYY-MM') AS month,coalesce(t.income,0)::text AS income_paise,
        coalesce(t.expense,0)::text AS expense_paise FROM months m LEFT JOIN movements t ON t.month=m.month ORDER BY m.month`,
          [book, trendFrom, to],
        )
      ).rows;
      const recent = (
        await db.query(
          `SELECT id,number,kind,entry_date::text,narration,calculation->>'totalPaise' AS total_paise
        FROM tpa.finance_book_vouchers WHERE book_id=$1 AND status='posted' AND entry_date BETWEEN $2::date AND $3::date
        ORDER BY entry_date DESC,posted_at DESC,id LIMIT 6`,
          [book, from, to],
        )
      ).rows;
      // Event accounting uses immutable receipt snapshots, never organiser guesses or website totals.
      const events = (
        await db.query(
          `SELECT s.snapshot->>'eventId' AS id,
        coalesce(sum(CASE WHEN a.class='income' THEN l.credit_paise-l.debit_paise ELSE 0 END),0)::text AS income_paise,
        coalesce(sum(CASE WHEN a.class='expense' THEN l.debit_paise-l.credit_paise ELSE 0 END),0)::text AS expense_paise,
        count(DISTINCT v.id)::int AS vouchers
        FROM tpa.finance_book_vouchers v LEFT JOIN tpa.finance_book_vouchers original ON original.book_id=v.book_id AND original.id=v.reversal_of JOIN tpa.finance_book_source_receipts s ON s.book_id=v.book_id AND s.id=coalesce(v.source_receipt_id,original.source_receipt_id)
        JOIN tpa.finance_book_voucher_lines l ON l.book_id=v.book_id AND l.voucher_id=v.id
        JOIN tpa.finance_book_accounts a ON a.book_id=l.book_id AND a.id=l.account_id AND a.status='approved'
        WHERE v.book_id=$1 AND v.status='posted' AND v.entry_date BETWEEN $2::date AND $3::date
          AND nullif(s.snapshot->>'eventId','') IS NOT NULL
        GROUP BY s.snapshot->>'eventId' ORDER BY count(DISTINCT v.id) DESC,s.snapshot->>'eventId' LIMIT 6`,
          [book, from, to],
        )
      ).rows;
      const coverage = (
        await db.query(
          `SELECT
        count(*) FILTER(WHERE nullif(s.snapshot->>'eventId','') IS NOT NULL)::int AS linked,
        count(*) FILTER(WHERE nullif(s.snapshot->>'eventId','') IS NULL)::int AS unlinked,
        count(DISTINCT nullif(s.snapshot->>'eventId',''))::int AS "eventCount"
        FROM tpa.finance_book_vouchers v LEFT JOIN tpa.finance_book_vouchers original ON original.book_id=v.book_id AND original.id=v.reversal_of LEFT JOIN tpa.finance_book_source_receipts s ON s.book_id=v.book_id AND s.id=coalesce(v.source_receipt_id,original.source_receipt_id)
        WHERE v.book_id=$1 AND v.status='posted' AND v.entry_date BETWEEN $2::date AND $3::date`,
          [book, from, to],
        )
      ).rows[0];
      return {
        totals: ledgerReportTotals(balances),
        closedPeriod: closed?.code ?? null,
        readiness,
        queue,
        trend,
        trendFrom,
        recent,
        events,
        coverage,
      };
    });
    // Separate read scope: bridge freshness must not masquerade as an atomic three-DB snapshot.
    const core = await transaction(async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      const sources = (
        await db.query(
          `SELECT
        (SELECT count(*)::int FROM tpa.finance_ownership_requests WHERE book_id=$1 AND status='submitted' AND created_by<>$2) AS "pendingOwnership",
        (SELECT count(*)::int FROM tpa.finance_ownership_requests r WHERE r.book_id=$1 AND r.status='approved'
          AND NOT EXISTS(SELECT 1 FROM tpa.finance_source_transfers t WHERE t.ownership_id=r.id AND t.cancelled_at IS NULL)) AS "awaitingTransfer",
        (SELECT count(*)::int FROM tpa.finance_source_transfers WHERE book_id=$1 AND received_at IS NULL AND cancelled_at IS NULL) AS "inTransit"`,
          [book, actor.id],
        )
      ).rows[0];
      const ids = local.events
        .map((e) => e.id)
        .filter((id) => /^[a-f\d-]{36}$/i.test(id));
      const names = ids.length
        ? (
            await db.query(
              "SELECT id,title FROM tpa.events WHERE id=ANY($1::uuid[])",
              [ids],
            )
          ).rows
        : [];
      return { sources, names };
    }).catch(() => null);
    return {
      book,
      from,
      to,
      asOf: new Date().toISOString(),
      ...local,
      permissions,
      queue: {
        drafts: permissions.prepare ? local.queue.drafts : 0,
        returned: permissions.prepare ? local.queue.returned : 0,
        review: permissions.review ? local.queue.review : 0,
        approved: permissions.post ? local.queue.approved : 0,
      },
      events: local.events.map((e) => ({
        ...e,
        name: core?.names.find((n) => n.id === e.id)?.title || "Linked event",
      })),
      sources: core
        ? {
            pendingOwnership: permissions.review
              ? core.sources.pendingOwnership
              : 0,
            awaitingTransfer:
              permissions.prepare || permissions.configure
                ? core.sources.awaitingTransfer
                : 0,
            inTransit: core.sources.inTransit,
          }
        : null,
    } satisfies LedgerOverviewData;
  });
}
