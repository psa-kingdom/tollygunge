import { periodMovementSql } from "@/lib/ledger-reporting-sql";
import {
  analyticalScopes,
  type AnalyticalScope,
} from "@/domain/ledger-analysis";
import {
  buildLedgerAnalysis,
  analyticalDownload,
} from "@/lib/ledger-analysis-report";
import {
  ledgerReportTotals,
  type LedgerBalance as Balance,
} from "@/domain/ledger-overview";
import { ledgerReportBalances } from "@/lib/ledger-report-balances";
import { ledgerStatementDetails } from "@/domain/ledger-statement-details";

import { ledgerTransaction as transaction } from "@/lib/finance-database";

import ExcelJS from "exceljs";

import {
  ledgerAmount,
  ledgerDate,
  ledgerUnits,
  ledgerBooks,
  type LedgerUnit,
} from "@/domain/ledger-system";

import {
  ledgerContext,
  ledgerInput,
  approvedBookConfiguration,
} from "@/lib/ledger-book-api";

import { operation, OperationError } from "@/lib/operation-api";

const escape = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>"']/g,

    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ]!,
  );

export async function GET(request: Request) {
  let download: Response | undefined;

  const response = await operation(async () => {
    const { book } = await ledgerContext(request),
      query = new URL(request.url).searchParams;

    const from = query.get("from") || "0001-01-01",
      to =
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

    const requestedUnit = query.get("unit");

    if (requestedUnit && !ledgerUnits.some((item) => item.id === requestedUnit))
      throw new OperationError("Choose report units.");

    const account = query.get("account") || "";

    if (account && !/^[a-f\d-]{36}$/i.test(account))
      throw new OperationError("Choose a report account.");

    const scope = query.get("scope") || "complete";

    if (
      ![
        "complete",
        "balance",
        "profit",
        "trial",
        "account",
        ...analyticalScopes,
      ].includes(scope)
    )
      throw new OperationError("Choose a report scope.");

    const notes = query.get("notes") !== "false",
      parties = query.get("parties") !== "false",
      auditor = query.get("auditor") !== "false",
      companyDetails = query.get("company") !== "false";

    const format = query.get("format") || "json";

    if (!["json", "xlsx", "html"].includes(format))
      throw new OperationError("Choose a report format.");

    const report = await transaction(book, async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );

      if (
        account &&
        !(
          await db.query(
            "SELECT 1 FROM tpa.finance_book_accounts WHERE book_id=$1 AND id=$2",

            [book, account],
          )
        ).rowCount
      )
        throw new OperationError("Account not found in these books.", 404);

      const { balances: originalBalances, closed } = await ledgerReportBalances(
        db,
        book,
        from,
        to,
        account,
      );

      let regroup: Record<string, string> = {};
      if (query.get("regroup")) {
        try {
          const raw = query.get("regroup")!;
          if (raw.length > 8000) throw Error();
          const value = JSON.parse(raw);
          if (
            !value ||
            Array.isArray(value) ||
            typeof value !== "object" ||
            Object.entries(value).some(
              ([id, group]) =>
                !originalBalances.some((a) => a.id === id) ||
                typeof group !== "string" ||
                !group.trim() ||
                group.length > 120,
            )
          )
            throw Error();
          regroup = value;
        } catch {
          throw new OperationError(
            "Choose valid temporary reporting groups for accounts in this book.",
          );
        }
      }
      const balances = originalBalances.map((row) =>
        regroup[row.id]
          ? {
              ...row,
              group_name: regroup[row.id],
              details: {
                ...row.details,
                temporaryReportingGroup: regroup[row.id],
                statementHead: regroup[row.id],
              },
            }
          : row,
      );
      const entries = (
        await db.query(
          `SELECT v.id,v.number,v.kind,v.entry_date::text,v.narration,a.code,a.name,l.debit_paise::text,l.credit_paise::text,l.memo

    FROM tpa.finance_book_vouchers v JOIN tpa.finance_book_voucher_lines l ON l.book_id=v.book_id AND l.voucher_id=v.id

    JOIN tpa.finance_book_accounts a ON a.book_id=l.book_id AND a.id=l.account_id
    LEFT JOIN tpa.finance_book_vouchers opening_source ON opening_source.book_id=v.book_id AND opening_source.id=v.reversal_of

    WHERE v.book_id=$1 AND v.status='posted' AND ${periodMovementSql} AND v.entry_date BETWEEN $2::date AND $3::date AND ($4='' OR a.id=nullif($4,'')::uuid)

    ORDER BY v.entry_date,v.created_at,l.line_number LIMIT 2001`,

          [book, from, to, account],
        )
      ).rows;

      const company = await approvedBookConfiguration(
          db,

          book,

          "company",

          to,

          false,
        ),
        statements = await approvedBookConfiguration(
          db,

          book,

          "statements",

          to,

          false,
        );

      const analysis = analyticalScopes.includes(scope as AnalyticalScope)
        ? await buildLedgerAnalysis(
            db,
            book,
            scope as AnalyticalScope,
            from,
            to,
            originalBalances as Balance[],
            closed?.close_snapshot?.policies ?? statements?.payload ?? null,
            (requestedUnit ||
              closed?.close_snapshot?.policies?.unit ||
              statements?.payload?.unit ||
              "rupees") as LedgerUnit,
            Number(
              closed?.close_snapshot?.policies?.decimals ??
                statements?.payload?.decimals ??
                2,
            ),
            { notes, parties, auditor, company: companyDetails },
          )
        : null;
      return {
        analysis,
        closedPeriod: closed?.code ?? null,

        balances: balances as Balance[],

        entries: entries.slice(0, 2000),

        hasMore: entries.length > 2000,

        company: closed?.close_snapshot?.company ?? company?.payload ?? null,

        policies:
          closed?.close_snapshot?.policies ?? statements?.payload ?? null,
      };
    });

    const unit = (requestedUnit ||
      report.policies?.unit ||
      "rupees") as LedgerUnit;

    const decimals = Number(report.policies?.decimals ?? 2);

    const amount = (value: string) => ledgerAmount(value, unit, decimals);

    const labels: Record<string, string> = {
      incomePaise: "Income",

      expensePaise: "Expenditure",

      surplusPaise: "Surplus / deficit for period",

      assetsPaise: "Assets",

      liabilitiesPaise: "Liabilities",

      fundsPaise: "Funds / capital",

      accumulatedSurplusPaise: "Accumulated surplus / deficit",
    };

    const totals = ledgerReportTotals(report.balances);

    const grouped = new Map<
      string,
      {
        class: string;
        head: string;
        closingPaise: string;
        movementPaise: string;
        accounts: number;
      }
    >();
    for (const row of report.balances) {
      const head = row.details?.statementHead || row.group_name || row.class,
        key = row.class + ":" + head,
        old = grouped.get(key);
      grouped.set(key, {
        class: row.class,
        head,
        closingPaise: String(
          BigInt(old?.closingPaise || "0") + BigInt(row.closing_paise),
        ),
        movementPaise: String(
          BigInt(old?.movementPaise || "0") +
            BigInt(row.debit_paise) -
            BigInt(row.credit_paise),
        ),
        accounts: (old?.accounts || 0) + 1,
      });
    }
    const schedules = [...grouped.values()];
    const entity =
      report.company?.name || ledgerBooks.find((row) => row.id === book)!.name;

    const basis =
      "Posted vouchers only. Proposed settings, masters and pending vouchers are excluded. Signed balances are debit positive. Analytical statements for accountant review; not statutory certification.";

    if (report.analysis) {
      if (format === "html" || format === "xlsx")
        download = await analyticalDownload(report.analysis, format, {
          book,
          entity,
          from,
          to,
          unit,
        });
      return {
        book,
        entity,
        from,
        to,
        unit,
        decimals,
        basis,
        ...report,
        totals,
        schedules,
      };
    }
    if (format !== "json") {
      const exportBalances = report.balances.filter((row) =>
        scope === "profit"
          ? ["income", "expense"].includes(row.class)
          : scope === "balance"
            ? ["asset", "liability", "fund"].includes(row.class)
            : true,
      );

      const exportTotals = Object.fromEntries(
        Object.entries(totals).filter(([key]) =>
          scope === "profit"
            ? ["incomePaise", "expensePaise", "surplusPaise"].includes(key)
            : scope === "balance"
              ? !["incomePaise", "expensePaise", "surplusPaise"].includes(key)
              : true,
        ),
      );

      const exportSchedules = schedules.filter((row) =>
        scope === "profit"
          ? ["income", "expense"].includes(row.class)
          : scope === "balance"
            ? ["asset", "liability", "fund"].includes(row.class)
            : true,
      );
      const disclosures = ledgerStatementDetails
        .filter(([key]) => (key.startsWith("auditor") ? auditor : notes))
        .map(([key, label]) => [label, String(report.policies?.[key] || "")])
        .filter(([, value]) => value);

      if (notes && report.policies?.policies)
        disclosures.unshift(["Accounting policies", report.policies.policies]);

      const heading = [
        entity,

        companyDetails ? report.company?.registrationType : null,

        companyDetails ? report.company?.registrationNumber : null,
      ]

        .filter(Boolean)

        .join(" · ");

      const label = ledgerUnits.find((item) => item.id === unit)!.label;

      const fromLabel = from === "0001-01-01" ? "Beginning of records" : from;

      let running = BigInt(report.balances[0]?.opening_paise || 0);

      const statement = account
        ? report.entries.map((row) => {
            running += BigInt(row.debit_paise) - BigInt(row.credit_paise);

            return [
              row.entry_date,

              row.number,

              row.name,

              row.memo,

              amount(row.debit_paise),

              amount(row.credit_paise),

              amount(String(running)),
            ];
          })
        : [];

      if (format === "xlsx") {
        const workbook = new ExcelJS.Workbook(),
          sheet = workbook.addWorksheet("Financial statements");

        sheet.addRow([heading]);

        sheet.addRow(["From", fromLabel, "To", to]);

        sheet.addRow([basis]);

        sheet.addRow([label]);

        sheet.addRow([
          "Account",

          "Name",

          "Class",

          "Opening",

          "Debit",

          "Credit",

          "Closing",
        ]);

        exportBalances.forEach((row) =>
          sheet.addRow([
            row.code,

            row.name,

            row.class,

            ...[
              "opening_paise",

              "debit_paise",

              "credit_paise",

              "closing_paise",
            ].map((key) => amount(String(row[key]))),
          ]),
        );

        sheet.addRow([]);
        sheet.addRow([
          "Reviewed reporting head",
          "Class",
          "Accounts",
          "Signed closing",
          "Signed movement",
        ]);
        for (const row of exportSchedules)
          sheet.addRow([
            row.head,
            row.class,
            row.accounts,
            amount(row.closingPaise),
            amount(row.movementPaise),
          ]);
        sheet.addRow([]);

        Object.entries(exportTotals).forEach(([key, value]) =>
          sheet.addRow([labels[key], amount(value)]),
        );

        for (const disclosure of disclosures) sheet.addRow(disclosure);

        if (parties) {
          const notesSheet = workbook.addWorksheet("Account notes");
          notesSheet.addRow([heading]);
          notesSheet.addRow([
            "Code",
            "Account",
            "Group",
            "Reviewed note",
            "Closing " + label,
          ]);
          for (const row of exportBalances)
            notesSheet.addRow([
              row.code,
              row.name,
              row.group_name,
              row.details?.note || "",
              amount(row.closing_paise),
            ]);
          notesSheet.columns.forEach((c) => {
            c.width = 28;
          });
        }

        sheet.columns.forEach((column) => {
          column.width = 28;
        });

        if (account) {
          const ledger = workbook.addWorksheet("Account statement");

          ledger.addRow([heading]);

          ledger.addRow([label, fromLabel, to]);

          ledger.addRow([
            "Date",

            "Voucher",

            "Account",

            "Memo",

            "Debit",

            "Credit",

            "Running balance",
          ]);

          statement.forEach((row) => ledger.addRow(row));

          if (report.hasMore)
            ledger.addRow([
              "Only the first 2,000 lines are included. Narrow the report dates for a complete statement.",
            ]);

          ledger.columns.forEach((column) => {
            column.width = 28;
          });
        }

        const bytes = await workbook.xlsx.writeBuffer();

        download = new Response(new Uint8Array(bytes), {
          headers: {
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",

            "Content-Disposition": `attachment; filename="${book}-statements.xlsx"`,

            "Cache-Control": "private, no-store",
          },
        });
      } else {
        const rows = exportBalances

          .map(
            (row) =>
              `<tr><td>${escape(row.code)}</td><td>${escape(row.name)}</td><td>${escape(row.class)}</td>${["opening_paise", "debit_paise", "credit_paise", "closing_paise"].map((key) => `<td>${amount(String(row[key]))}</td>`).join("")}</tr>`,
          )

          .join("");

        download = new Response(
          `<!doctype html><html lang="en"><meta charset="utf-8"><title>${escape(entity)} financial statements</title><style>body{font:14px/1.5 system-ui;margin:32px;color:#142e40}table{width:100%;border-collapse:collapse}th,td{padding:8px;border:1px solid #ccd4da;text-align:left}td:nth-child(n+4){text-align:right}tr{break-inside:avoid}h2{break-after:avoid}.policies{white-space:pre-wrap}</style><h1>${escape(heading)}</h1><p>${escape(fromLabel)} to ${escape(to)} · ${escape(label)}</p><p>${escape(basis)}</p><h2>Balance sheet and income/expenditure review</h2>${Object.entries(
            exportTotals,
          )

            .map(
              ([key, value]) =>
                `<p>${escape(labels[key])}: ${amount(value)}</p>`,
            )

            .join(
              "",
            )}<h2>Reviewed reporting heads</h2><table><thead><tr><th>Head</th><th>Class</th><th>Accounts</th><th>Signed closing</th><th>Signed movement</th></tr></thead><tbody>${exportSchedules.map((row) => `<tr><td>${escape(row.head)}</td><td>${escape(row.class)}</td><td>${row.accounts}</td><td>${amount(row.closingPaise)}</td><td>${amount(row.movementPaise)}</td></tr>`).join("")}</tbody></table><h2>Trial balance and account movements</h2><table><thead><tr><th>Code</th><th>Account</th><th>Class</th><th>Opening</th><th>Debit</th><th>Credit</th><th>Closing</th></tr></thead><tbody>${rows}</tbody></table>${account ? `<h2>Account statement</h2><table><thead><tr><th>Date</th><th>Voucher</th><th>Account</th><th>Memo</th><th>Debit</th><th>Credit</th><th>Running balance</th></tr></thead><tbody>${statement.map((row) => `<tr>${row.map((value) => `<td>${escape(value)}</td>`).join("")}</tr>`).join("")}</tbody></table>${report.hasMore ? "<p>Only the first 2,000 lines are included. Narrow the report dates for a complete statement.</p>" : ""}` : ""}${parties ? `<h2>Account notes and breakdown</h2>${exportBalances.map((row) => `<p><b>${escape(row.group_name)} · ${escape(row.code)} ${escape(row.name)}</b>: ${amount(row.closing_paise)}<br>${escape(row.details?.note || "No reviewed note.")}</p>`).join("")}` : ""}${disclosures.map(([label, value]) => `<h2>${escape(label)}</h2><p class="policies">${escape(value)}</p>`).join("")}</html>`,

          {
            headers: {
              "Content-Type": "text/html; charset=utf-8",

              "Content-Disposition": `attachment; filename="${book}-statements.html"`,

              "Cache-Control": "private, no-store",
            },
          },
        );
      }
    }

    return {
      book,
      entity,
      from,
      to,
      unit,
      decimals,
      basis,
      ...report,
      totals,
      schedules,
    };
  });

  return download ?? response;
}
