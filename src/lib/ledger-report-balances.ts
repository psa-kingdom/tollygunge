import { openingPurposeSql, periodMovementSql } from "./ledger-reporting-sql";
import "server-only";
import type { PoolClient } from "pg";
import type { LedgerBook } from "@/domain/ledger-system";
import type { LedgerBalance } from "@/domain/ledger-overview";

/** One accounting inclusion rule for the report and dashboard. Caller owns the read transaction. */
export async function ledgerReportBalances(
  db: PoolClient,
  book: LedgerBook,
  from: string,
  to: string,
  account = "",
) {
  let balances = (
    await db.query<LedgerBalance>(
      `
    SELECT a.id,a.code,a.name,a.class,a.group_name,a.details,
      coalesce(sum(l.debit_paise-l.credit_paise) FILTER(WHERE v.entry_date<$2::date OR (${openingPurposeSql} AND v.entry_date BETWEEN $2::date AND $3::date)),0)::text AS opening_paise,
      coalesce(sum(l.debit_paise) FILTER(WHERE v.entry_date BETWEEN $2::date AND $3::date AND ${periodMovementSql}),0)::text AS debit_paise,
      coalesce(sum(l.credit_paise) FILTER(WHERE v.entry_date BETWEEN $2::date AND $3::date AND ${periodMovementSql}),0)::text AS credit_paise,
      coalesce(sum(l.debit_paise-l.credit_paise),0)::text AS closing_paise
    FROM tpa.finance_book_accounts a
    LEFT JOIN (tpa.finance_book_voucher_lines l JOIN tpa.finance_book_vouchers v
      ON v.book_id=l.book_id AND v.id=l.voucher_id AND v.status='posted' AND v.entry_date<=$3::date LEFT JOIN tpa.finance_book_vouchers opening_source ON opening_source.book_id=v.book_id AND opening_source.id=v.reversal_of)
      ON l.book_id=a.book_id AND l.account_id=a.id
    WHERE a.book_id=$1 AND a.status='approved' AND ($4='' OR a.id=nullif($4,'')::uuid)
    GROUP BY a.id ORDER BY a.code`,
      [book, from, to, account],
    )
  ).rows;
  const reference = (
    await db.query(
      "SELECT c.balances FROM tpa.finance_book_reference_cutovers c JOIN tpa.finance_book_opening_workpapers w ON w.book_id=c.book_id AND w.id=c.workpaper_id JOIN tpa.finance_book_vouchers v ON v.book_id=w.book_id AND v.id=w.voucher_id WHERE c.book_id=$1 AND c.year_from=$2::date AND c.year_to=$3::date AND v.status='posted' AND NOT EXISTS(SELECT 1 FROM tpa.finance_book_vouchers r WHERE r.book_id=v.book_id AND r.reversal_of=v.id AND r.status='posted') AND NOT EXISTS(SELECT 1 FROM tpa.finance_book_vouchers p WHERE p.book_id=$1 AND p.status='posted' AND p.entry_date BETWEEN $2::date AND $3::date) ORDER BY c.created_at DESC LIMIT 1",
      [book, from, to],
    )
  ).rows[0];
  if (reference) {
    const values = new Map<
      string,
      { openingPaise: string; closingPaise: string }
    >(
      reference.balances.map(
        (b: {
          accountId: string;
          openingPaise: string;
          closingPaise: string;
        }) => [b.accountId, b],
      ),
    );
    balances = balances.map((row) => {
      const value = values.get(row.id);
      if (!value) return row;
      const movement = BigInt(value.closingPaise) - BigInt(value.openingPaise);
      return {
        ...row,
        opening_paise: value.openingPaise,
        closing_paise: value.closingPaise,
        debit_paise: movement > BigInt(0) ? String(movement) : "0",
        credit_paise: movement < BigInt(0) ? String(-movement) : "0",
        reference_basis:
          "Reviewed prior-year closing workbook; period movement is net, not gross turnover",
      };
    });
  }
  const closed = (
    await db.query(
      `
    SELECT code,close_snapshot FROM tpa.finance_book_periods
    WHERE book_id=$1 AND starts_on=$2::date AND ends_on=$3::date AND status IN ('closed','reopen_requested')`,
      [book, from, to],
    )
  ).rows[0];
  return {
    balances:
      (closed?.close_snapshot?.balances as LedgerBalance[] | undefined)?.filter(
        (row) => !account || row.id === account,
      ) ?? balances,
    closed,
  };
}
