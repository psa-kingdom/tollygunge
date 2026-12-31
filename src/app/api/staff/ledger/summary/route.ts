import { ledgerReportBalances } from "@/lib/ledger-report-balances";
import { ledgerContext, ledgerInput } from "@/lib/ledger-book-api";
import { ledgerTransaction } from "@/lib/finance-database";
import { ledgerDate } from "@/domain/ledger-system";
import { operation, OperationError } from "@/lib/operation-api";

/** Read one consistent, book-scoped position; drafts never enter ledger totals. */
export async function GET(request: Request) {
  return operation(async () => {
    const { book } = await ledgerContext(request);
    const query = new URL(request.url).searchParams;
    const from = query.get("from") || "0001-01-01";
    const to =
      query.get("to") ||
      new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
        new Date(),
      );
    ledgerInput(() => {
      ledgerDate(from);
      ledgerDate(to);
    });
    if (from > to)
      throw new OperationError("Report end must follow its start.");
    return ledgerTransaction(book, async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      const masters = (
        await db.query(
          `SELECT count(*)::int AS total,
        count(*) FILTER(WHERE status='approved' AND active)::int AS approved,
        count(*) FILTER(WHERE status IN ('draft','returned','submitted'))::int AS pending
        FROM tpa.finance_book_accounts WHERE book_id=$1`,
          [book],
        )
      ).rows[0];
      const opening = (
        await db.query(
          `SELECT coalesce(sum(l.debit_paise),0)::text AS debit,
        coalesce(sum(l.credit_paise),0)::text AS credit, count(DISTINCT v.id)::int AS vouchers
        FROM tpa.finance_book_vouchers v JOIN tpa.finance_book_voucher_lines l ON l.book_id=v.book_id AND l.voucher_id=v.id
        WHERE v.book_id=$1 AND v.status='posted' AND v.payload->>'purpose'='opening' AND v.entry_date BETWEEN $2::date AND $3::date`,
          [book, from, to],
        )
      ).rows[0];
      const position = (await ledgerReportBalances(db, book, from, to))
        .balances;
      opening.debit = String(
        position.reduce(
          (sum, row) =>
            sum +
            (BigInt(row.opening_paise) > BigInt(0)
              ? BigInt(row.opening_paise)
              : BigInt(0)),
          BigInt(0),
        ),
      );
      opening.credit = String(
        position.reduce(
          (sum, row) =>
            sum +
            (BigInt(row.opening_paise) < BigInt(0)
              ? -BigInt(row.opening_paise)
              : BigInt(0)),
          BigInt(0),
        ),
      );
      const ledger = (
        await db.query(
          `SELECT coalesce(sum(l.debit_paise-l.credit_paise),0)::text AS difference
        FROM tpa.finance_book_vouchers v JOIN tpa.finance_book_voucher_lines l ON l.book_id=v.book_id AND l.voucher_id=v.id
        WHERE v.book_id=$1 AND v.status='posted' AND v.entry_date<=$2::date`,
          [book, to],
        )
      ).rows[0];
      const period =
        (
          await db.query(
            `SELECT code,status FROM tpa.finance_book_periods WHERE book_id=$1 AND starts_on<=$2::date AND ends_on>=$2::date AND status IN ('open','close_requested','closed','reopen_requested')`,
            [book, to],
          )
        ).rows[0] ?? null;
      return {
        book,
        from,
        to,
        masters,
        opening,
        difference: ledger.difference,
        period,
      };
    });
  });
}
