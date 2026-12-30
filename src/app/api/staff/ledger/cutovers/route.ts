import ExcelJS from "exceljs";
import { createHash } from "node:crypto";
import { hasPermission } from "@/domain/access";
import { boundedBody } from "@/domain/request-body";
import { referenceCutover } from "@/domain/ledger-reference-cutover";
import { legacyTransactionTemplates } from "@/domain/ledger-legacy-transactions";
import { ledgerDate } from "@/domain/ledger-system";
import { text } from "@/domain/operations";
import { ledgerContext, ledgerInput } from "@/lib/ledger-book-api";
import { ledgerTransaction } from "@/lib/finance-database";
import { ledgerWorkbookSheets } from "@/lib/ledger-workbook-sheets";
import { operation, OperationError } from "@/lib/operation-api";
export async function GET(request: Request) {
  let download: Response | undefined;
  const result = await operation(async () => {
    const { book } = await ledgerContext(request);
    if (new URL(request.url).searchParams.get("template") === "true") {
      const wb = new ExcelJS.Workbook();
      for (const name of ["Closing Balances", "Outstanding Bills"] as const)
        wb.addWorksheet(name).addRow(legacyTransactionTemplates[name]);
      download = new Response(new Uint8Array(await wb.xlsx.writeBuffer()), {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${book}-prior-year-cutover.xlsx"`,
          "Cache-Control": "private, no-store",
        },
      });
      return null;
    }
    return ledgerTransaction(book, async (db) => ({
      cutovers: (
        await db.query(
          "SELECT c.*,w.status,v.status AS voucher_status FROM tpa.finance_book_reference_cutovers c JOIN tpa.finance_book_opening_workpapers w ON w.book_id=c.book_id AND w.id=c.workpaper_id LEFT JOIN tpa.finance_book_vouchers v ON v.book_id=w.book_id AND v.id=w.voucher_id WHERE c.book_id=$1 ORDER BY c.created_at DESC LIMIT 100",
          [book],
        )
      ).rows,
    }));
  });
  return download ?? result;
}
export async function POST(request: Request) {
  return operation(async () => {
    const { book, actor } = await ledgerContext(request, true);
    if (!hasPermission(actor.roles, "accounting:prepare"))
      throw new OperationError("Access denied.", 403);
    const bytes = await boundedBody(request, 2 * 1024 * 1024 + 10000),
      form = await new Response(bytes as unknown as BodyInit, {
        headers: { "content-type": request.headers.get("content-type")! },
      }).formData(),
      file = form.get("file");
    if (!(file instanceof File) || file.size > 2 * 1024 * 1024)
      throw new OperationError(
        "Choose the Closing Balances / Outstanding Bills workbook up to 2 MB.",
      );
    const from = ledgerInput(() => ledgerDate(form.get("from"))),
      to = ledgerInput(() => ledgerDate(form.get("to"))),
      date = ledgerInput(() => ledgerDate(form.get("entryDate"))),
      note = text(
        form.get("coverageNote"),
        "Cutover reconciliation note",
        2000,
        20,
      ),
      source = new Uint8Array(await file.arrayBuffer()),
      sheets = await ledgerWorkbookSheets(source, file.name);
    if (
      date !==
      new Date(Date.parse(to + "T00:00:00Z") + 86400000)
        .toISOString()
        .slice(0, 10)
    )
      throw new OperationError(
        "The cutover must immediately follow the imported prior-year end.",
      );
    return ledgerTransaction(book, async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        "finance-ledger:" + book,
      ]);
      const accounts = (
          await db.query(
            "SELECT id,code,name,class,details FROM tpa.finance_book_accounts WHERE book_id=$1 AND status='approved' AND active",
            [book],
          )
        ).rows,
        parsed = ledgerInput(() =>
          referenceCutover(sheets, accounts, from, to),
        );
      if (!parsed.valid || form.get("action") !== "save") return parsed;
      const fingerprint = createHash("sha256")
          .update(source)
          .update(from + to)
          .digest("hex"),
        existing = (
          await db.query(
            "SELECT workpaper_id FROM tpa.finance_book_reference_cutovers WHERE book_id=$1 AND fingerprint=$2",
            [book, fingerprint],
          )
        ).rows[0];
      if (existing)
        return { ...parsed, id: existing.workpaper_id, alreadySaved: true };
      if (
        (
          await db.query(
            "SELECT 1 FROM tpa.finance_book_reference_cutovers c JOIN tpa.finance_book_opening_workpapers w ON w.book_id=c.book_id AND w.id=c.workpaper_id LEFT JOIN tpa.finance_book_vouchers v ON v.book_id=w.book_id AND v.id=w.voucher_id WHERE c.book_id=$1 AND c.year_to=$2::date AND (w.status='draft' OR v.status NOT IN ('cancelled','rejected'))",
            [book, to],
          )
        ).rowCount
      )
        throw new OperationError(
          "A retained cutover already covers this year. Review its linked workpaper before importing another.",
          409,
        );
      const targets = parsed.balances.map((b) => ({
          accountId: b.accountId,
          debitPaise: BigInt(b.closingPaise) > 0 ? Number(b.closingPaise) : 0,
          creditPaise: BigInt(b.closingPaise) < 0 ? -Number(b.closingPaise) : 0,
        })),
        paper = (
          await db.query(
            "INSERT INTO tpa.finance_book_opening_workpapers(book_id,entry_date,target_lines,coverage_note,created_by) VALUES($1,$2,$3,$4,$5) RETURNING *",
            [book, date, JSON.stringify(targets), note, actor.id],
          )
        ).rows[0];
      await db.query(
        "INSERT INTO tpa.finance_book_opening_history(book_id,workpaper_id,version,actor_id,snapshot) VALUES($1,$2,1,$3,$4)",
        [book, paper.id, actor.id, paper],
      );
      await db.query(
        "INSERT INTO tpa.finance_book_reference_cutovers(book_id,workpaper_id,created_by,source_name,fingerprint,year_from,year_to,balances,bills,source_rows,coverage_note) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
        [
          book,
          paper.id,
          actor.id,
          file.name.slice(0, 160),
          fingerprint,
          from,
          to,
          JSON.stringify(parsed.balances),
          JSON.stringify(parsed.bills),
          JSON.stringify(parsed.sourceRows),
          note,
        ],
      );
      return { ...parsed, id: paper.id };
    });
  });
}
