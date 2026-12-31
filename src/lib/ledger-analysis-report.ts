import { periodMovementSql } from "./ledger-reporting-sql";
import "server-only";
import type { PoolClient } from "pg";
import ExcelJS from "exceljs";
import {
  fifoAgeing,
  previousYearDate,
  ratioAnalysis,
  type AnalyticalScope,
  type LedgerAnalysis,
  type AgeingEntry,
} from "@/domain/ledger-analysis";
import {
  ledgerAmount,
  type LedgerBook,
  type LedgerUnit,
} from "@/domain/ledger-system";
import type { LedgerBalance } from "@/domain/ledger-overview";
import { ledgerStatementDetails } from "@/domain/ledger-statement-details";
import { escapeLedgerHtml as escape } from "@/domain/ledger-output";
import { ledgerReportBalances } from "./ledger-report-balances";
import { OperationError } from "./operation-api";

export async function buildLedgerAnalysis(
  db: PoolClient,
  book: LedgerBook,
  scope: AnalyticalScope,
  from: string,
  to: string,
  balances: LedgerBalance[],
  policies: Record<string, unknown> | null,
  unit: LedgerUnit,
  decimals: number,
  options: {
    notes: boolean;
    parties: boolean;
    auditor: boolean;
    company: boolean;
  },
): Promise<LedgerAnalysis> {
  const amount = (value: string | bigint) =>
    ledgerAmount(String(value), unit, decimals);
  if (scope === "ratios") {
    const principal = (
      await db.query(
        "SELECT sum(l.debit_paise-l.credit_paise)::text AS amount FROM tpa.finance_book_vouchers v LEFT JOIN tpa.finance_book_vouchers o ON o.book_id=v.book_id AND o.id=v.reversal_of JOIN tpa.finance_book_voucher_lines l ON l.book_id=v.book_id AND l.voucher_id=v.id JOIN tpa.finance_book_accounts a ON a.book_id=l.book_id AND a.id=l.account_id WHERE v.book_id=$1 AND v.status='posted' AND v.entry_date BETWEEN $2::date AND $3::date AND coalesce(o.payload->>'principalRepaymentReviewed',v.payload->>'principalRepaymentReviewed')='true' AND a.class='liability' AND concat_ws(' ',a.group_name,a.details->>'ledgerPurpose') ~* 'borrow|loan|overdraft'",
        [book, from, to],
      )
    ).rows[0]?.amount;
    return ratioAnalysis(balances, unit, decimals, principal ?? undefined);
  }
  if (scope === "ageing") {
    let entries = (
      await db.query<AgeingEntry>(
        `SELECT a.id AS account_id,v.id AS voucher_id,v.entry_date::text,v.number,coalesce(v.payload->>'purpose','normal') AS purpose,l.debit_paise::text,l.credit_paise::text
      FROM tpa.finance_book_accounts a JOIN tpa.finance_book_voucher_lines l ON l.book_id=a.book_id AND l.account_id=a.id
      JOIN tpa.finance_book_vouchers v ON v.book_id=l.book_id AND v.id=l.voucher_id
      WHERE a.book_id=$1 AND a.status='approved' AND v.status='posted' AND v.entry_date<=$2::date
      ORDER BY v.entry_date,v.created_at,v.id,l.line_number LIMIT 20001`,
        [book, to],
      )
    ).rows;
    const cutovers = (
      await db.query(
        "SELECT c.bills,w.entry_date::text AS cutover_date,w.voucher_id FROM tpa.finance_book_reference_cutovers c JOIN tpa.finance_book_opening_workpapers w ON w.book_id=c.book_id AND w.id=c.workpaper_id JOIN tpa.finance_book_vouchers v ON v.book_id=w.book_id AND v.id=w.voucher_id WHERE c.book_id=$1 AND v.status='posted' AND w.entry_date<=$2::date AND NOT EXISTS(SELECT 1 FROM tpa.finance_book_vouchers r WHERE r.book_id=v.book_id AND r.reversal_of=v.id AND r.status='posted' AND r.entry_date<=$2::date) ORDER BY w.entry_date DESC",
        [book, to],
      )
    ).rows;
    const covered = new Set<string>();
    for (const cutover of cutovers)
      for (const id of new Set<string>(
        cutover.bills.map((b: { accountId: string }) => b.accountId),
      )) {
        if (covered.has(id)) continue;
        covered.add(id);
        const account = balances.find((a) => a.id === id);
        if (!account) continue;
        entries = entries.filter(
          (e) =>
            e.account_id !== id ||
            (e.entry_date >= cutover.cutover_date &&
              e.voucher_id !== cutover.voucher_id),
        );
        for (const bill of cutover.bills.filter(
          (b: { accountId: string }) => b.accountId === id,
        ))
          entries.push({
            account_id: id,
            entry_date: bill.date,
            due_date: bill.due,
            number: bill.reference,
            purpose: "opening",
            debit_paise:
              account.class === "asset" ? String(bill.amountPaise) : "0",
            credit_paise:
              account.class === "liability" ? String(bill.amountPaise) : "0",
          });
      }
    entries.sort((a, b) => a.entry_date.localeCompare(b.entry_date));
    if (entries.length > 20000)
      throw new OperationError(
        "This ageing report exceeds 20,000 ledger lines. Request an accountant-reviewed opening cutover before generating a complete FIFO report.",
        409,
      );
    try {
      return fifoAgeing(balances, entries, to, unit, decimals);
    } catch (cause) {
      throw new OperationError((cause as Error).message, 409);
    }
  }
  if (scope === "notes") {
    const disclosures = ledgerStatementDetails
      .filter(([key]) =>
        key.startsWith("auditor") ? options.auditor : options.notes,
      )
      .filter(([key]) => policies?.[key])
      .map(([key, label]) => [label, String(policies?.[key])]);
    if (options.notes && policies?.policies)
      disclosures.unshift(["Accounting policies", String(policies.policies)]);
    const references = options.parties
      ? balances
          .filter((row) => Object.keys(row.details || {}).length)
          .map((row) => [
            row.code + " · " + row.name,
            row.group_name,
            Object.entries(row.details)
              .map(([key, value]) => `${key}: ${value}`)
              .join("; "),
          ])
      : [];
    return {
      title: "Notes and disclosures",
      tables: [
        {
          title: "Reviewed statement disclosures",
          columns: ["Disclosure", "Reviewed text"],
          rows: disclosures,
        },
        {
          title: "Reviewed account references",
          columns: ["Account", "Group", "References"],
          rows: references,
        },
      ],
      notes: [
        "Only effective reviewed statement settings and approved account references are included. Blank disclosures are not invented.",
        "Account-reference details describe reviewed classifications; payroll, depreciation and statutory filing are not implied by applicability flags.",
      ],
    };
  }
  if (scope === "comparatives") {
    if (from === "0001-01-01")
      throw new OperationError(
        "Choose a financial period or custom start date before requesting previous-year comparatives.",
      );
    const priorFrom = previousYearDate(from),
      priorTo = previousYearDate(to);
    const previous = (await ledgerReportBalances(db, book, priorFrom, priorTo))
      .balances;
    const previousById = new Map(previous.map((row) => [row.id, row]));
    return {
      title: "Prior-year comparatives",
      tables: [
        {
          title: `${from}–${to} compared with ${priorFrom}–${priorTo}`,
          columns: [
            "Account",
            "Class",
            "Current movement",
            "Prior movement",
            "Movement change",
            "Current closing",
            "Prior closing",
          ],
          rows: balances.map((row) => {
            const was = previousById.get(row.id),
              nowMovement = BigInt(row.debit_paise) - BigInt(row.credit_paise),
              priorMovement =
                BigInt(was?.debit_paise || 0) - BigInt(was?.credit_paise || 0);
            return [
              row.code + " · " + row.name,
              row.class,
              amount(nowMovement),
              amount(priorMovement),
              amount(nowMovement - priorMovement),
              amount(row.closing_paise),
              amount(was?.closing_paise || "0"),
            ];
          }),
          accountIds: balances.map((row) => row.id),
        },
      ],
      notes: [
        "Comparable calendar dates one year earlier; 29 February is clamped to 28 February. All figures use posted entries or retained closed-period snapshots.",
        "A zero previous value means no posted value in the available ledger. It is not evidence that historical migration is complete; reconcile the reviewed prior-year import coverage.",
      ],
    };
  }
  const monthly = (
    await db.query(
      `SELECT to_char(v.entry_date,'YYYY-MM') AS month,
    coalesce(sum(l.credit_paise-l.debit_paise) FILTER(WHERE a.class='income'),0)::text AS income,
    coalesce(sum(l.debit_paise-l.credit_paise) FILTER(WHERE a.class='expense'),0)::text AS expenditure
    FROM tpa.finance_book_vouchers v JOIN tpa.finance_book_voucher_lines l ON l.book_id=v.book_id AND l.voucher_id=v.id
    JOIN tpa.finance_book_accounts a ON a.book_id=l.book_id AND a.id=l.account_id
    LEFT JOIN tpa.finance_book_vouchers opening_source ON opening_source.book_id=v.book_id AND opening_source.id=v.reversal_of
    WHERE v.book_id=$1 AND v.status='posted' AND ${periodMovementSql} AND v.entry_date BETWEEN $2::date AND $3::date
    GROUP BY to_char(v.entry_date,'YYYY-MM') ORDER BY month`,
      [book, from, to],
    )
  ).rows;
  return {
    title: "Management information statement",
    tables: [
      {
        title: "Monthly income and expenditure",
        columns: ["Month", "Income", "Expenditure", "Surplus / deficit"],
        rows: monthly.map((row) => [
          row.month,
          amount(row.income),
          amount(row.expenditure),
          amount(BigInt(row.income) - BigInt(row.expenditure)),
        ]),
      },
    ],
    notes: [
      "Posted income and expenditure movements in the selected period, including posted reversals. Months with no posted movements are omitted.",
      "This management statement does not infer a budget, bank cash flow or unposted commitments.",
    ],
  };
}

/** One document model supplies HTML preview and spreadsheet output. */
export async function analyticalDownload(
  analysis: LedgerAnalysis,
  format: "html" | "xlsx",
  context: {
    book: LedgerBook;
    entity: string;
    from: string;
    to: string;
    unit: LedgerUnit;
  },
) {
  const filename = `${context.book}-${analysis.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  const metadata = `${context.from} to ${context.to} · ${context.unit} · Posted ledger only`;
  if (format === "xlsx") {
    const workbook = new ExcelJS.Workbook();
    for (const [index, table] of analysis.tables.entries()) {
      const sheet = workbook.addWorksheet(
        `${index + 1} ${table.title}`.slice(0, 31).replace(/[\\/*?:[\]]/g, " "),
      );
      sheet.addRow([context.entity]);
      sheet.addRow([analysis.title]);
      sheet.addRow([metadata]);
      sheet.addRow(table.columns);
      table.rows.forEach((row) => sheet.addRow(row));
      sheet.columns.forEach((column) => {
        column.width = 28;
      });
      sheet.views = [{ state: "frozen", ySplit: 4 }];
      sheet.pageSetup = {
        orientation: "landscape",
        paperSize: 9,
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
      };
    }
    const notes = workbook.addWorksheet("Basis and limitations");
    analysis.notes.forEach((note) => notes.addRow([note]));
    notes.getColumn(1).width = 110;
    return new Response(new Uint8Array(await workbook.xlsx.writeBuffer()), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    });
  }
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>${escape(context.entity)} — ${escape(analysis.title)}</title><style>@page{size:A4 landscape;margin:16mm}body{font:13px/1.5 system-ui;color:#142e40;background:white;margin:28px}h1{font-size:22px}h2{font-size:16px;break-after:avoid}table{width:100%;border-collapse:collapse;margin:20px 0}td,th{border-bottom:1px solid #c8d2d7;padding:9px;text-align:left;overflow-wrap:anywhere}th{background:#edf1ee}tr{break-inside:avoid}p{max-width:90ch}.meta{color:#536571}thead{display:table-header-group}@media print{body{margin:0}}</style><h1>${escape(context.entity)}</h1><h2>${escape(analysis.title)}</h2><p class="meta">${escape(metadata)}</p>${analysis.tables.map((table) => `<h2>${escape(table.title)}</h2><table><thead><tr>${table.columns.map((column) => `<th>${escape(column)}</th>`).join("")}</tr></thead><tbody>${table.rows.length ? table.rows.map((row) => `<tr>${row.map((cell) => `<td>${escape(cell)}</td>`).join("")}</tr>`).join("") : `<tr><td colspan="${table.columns.length}">No reviewed records for this selection.</td></tr>`}</tbody></table>`).join("")}<h2>Basis and limitations</h2>${analysis.notes.map((note) => `<p>${escape(note)}</p>`).join("")}</html>`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}.html"`,
      "Cache-Control": "private, no-store",
    },
  });
}
