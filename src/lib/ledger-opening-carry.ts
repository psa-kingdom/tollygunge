import "server-only";
import type { PoolClient } from "pg";
import type { OpeningCarry } from "@/domain/ledger-opening";
/** Stable financial fingerprint: names and unused zero-balance masters do not alter carry. */
export async function openingCarry(db: PoolClient, book: string, date: string) {
  return (
    await db.query<OpeningCarry>(
      `SELECT l.account_id::text,sum(l.debit_paise-l.credit_paise)::text AS balance
    FROM tpa.finance_book_voucher_lines l JOIN tpa.finance_book_vouchers v ON v.book_id=l.book_id AND v.id=l.voucher_id
    WHERE v.book_id=$1 AND v.status='posted' AND v.entry_date<$2::date GROUP BY l.account_id HAVING sum(l.debit_paise-l.credit_paise)<>0 ORDER BY l.account_id`,
      [book, date],
    )
  ).rows;
}
