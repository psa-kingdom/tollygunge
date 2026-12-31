import { approvedBookConfiguration } from "@/lib/ledger-book-api";
import { approvedGstRates } from "@/domain/ledger-gst";
import { ledgerWorkbookSheets } from "@/lib/ledger-workbook-sheets";
import {
  legacyTransactions,
  legacyTransactionTemplates,
} from "@/domain/ledger-legacy-transactions";
import ExcelJS from "exceljs";
import { hasPermission } from "@/domain/access";
import { importCells } from "@/domain/onboarding-import";
import { rupeesToPaise } from "@/domain/accounting-voucher";
import { boundedBody } from "@/domain/request-body";
import { ledgerDate } from "@/domain/ledger-system";
import { uuid, text } from "@/domain/operations";
import { ledgerContext, ledgerHistory } from "@/lib/ledger-book-api";
import { ledgerTransaction } from "@/lib/finance-database";
import { calculateBookVoucher, voucherDocumentLinks } from "@/lib/book-voucher";
import { operation, jsonBody, OperationError } from "@/lib/operation-api";
const headings = [
  "Voucher key",
  "Date",
  "Narration",
  "Purpose",
  "Account code",
  "Debit INR",
  "Credit INR",
  "Line description",
];
type Group = {
  key: string;
  date: string;
  narration: string;
  purpose: "normal" | "opening" | "prior-year";
  voucher?: Record<string, unknown>;
  referenceSource?: Record<string, unknown>;
  lines: {
    accountId: string;
    accountCode: string;
    debitPaise: number;
    creditPaise: number;
    memo: string;
  }[];
};
export async function GET(request: Request) {
  let download: Response | undefined;
  const result = await operation(async () => {
    const { book } = await ledgerContext(request);
    if (new URL(request.url).searchParams.get("template") === "true") {
      const workbook = new ExcelJS.Workbook(),
        sheet = workbook.addWorksheet("Journal import");
      sheet.addRow(headings);
      if (new URL(request.url).searchParams.get("legacy") === "true") {
        workbook.removeWorksheet(sheet.id);
        for (const [name, cols] of Object.entries(
          legacyTransactionTemplates,
        ).filter(
          ([name]) => !["Closing Balances", "Outstanding Bills"].includes(name),
        ))
          workbook.addWorksheet(name).addRow(cols);
      }
      sheet.columns.forEach((c) => {
        c.width = 26;
      });
      download = new Response(
        new Uint8Array(await workbook.xlsx.writeBuffer()),
        {
          headers: {
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "Content-Disposition": `attachment; filename="${book}-journal-import.xlsx"`,
            "Cache-Control": "private, no-store",
          },
        },
      );
      return null;
    }
    return ledgerTransaction(book, async (db) => ({
      batches: (
        await db.query(
          "SELECT id,source_name,valid,status,created_by,created_at,committed_at,jsonb_array_length(groups) AS voucher_count,errors FROM tpa.finance_book_transaction_imports WHERE book_id=$1 ORDER BY created_at DESC LIMIT 100",
          [book],
        )
      ).rows,
    }));
  });
  return download ?? result;
}
export async function POST(request: Request) {
  return operation(async () => {
    const { actor, book } = await ledgerContext(request, true);
    if (!hasPermission(actor.roles, "accounting:prepare"))
      throw new OperationError("Access denied.", 403);
    if (
      (request.headers.get("content-type") || "").startsWith(
        "multipart/form-data",
      )
    ) {
      let form: FormData;
      try {
        const bytes = await boundedBody(request, 2 * 1024 * 1024 + 10000);
        form = await new Response(bytes as unknown as BodyInit, {
          headers: { "content-type": request.headers.get("content-type")! },
        }).formData();
      } catch {
        throw new OperationError("Choose a workbook or CSV up to 2 MB.");
      }
      const file = form.get("file");
      if (
        !(file instanceof File) ||
        file.size > 2 * 1024 * 1024 ||
        !/\.(xlsx|csv)$/i.test(file.name)
      )
        throw new OperationError(
          "Choose an XLSX or CSV journal import up to 2 MB.",
        );
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (form.get("format") === "legacy") {
        const sheets = await ledgerWorkbookSheets(bytes, file.name);
        return ledgerTransaction(book, async (db) => {
          const accounts = (
            await db.query(
              "SELECT id,code,name,class,details FROM tpa.finance_book_accounts WHERE book_id=$1 AND status='approved' AND active",
              [book],
            )
          ).rows;
          const options = Object.fromEntries(
            [
              "cgst",
              "sgst",
              "igst",
              "rounding",
              "supplierState",
              "placeOfSupply",
              "taxMode",
            ].map((key) => [key, String(form.get(key) ?? "")]),
          );
          const parsed = legacyTransactions(sheets, accounts, options);
          for (const group of parsed.groups)
            try {
              if (
                (
                  await db.query(
                    "SELECT 1 FROM tpa.finance_book_import_vouchers WHERE book_id=$1 AND source_key=$2 AND active",
                    [book, group.key],
                  )
                ).rowCount
              )
                throw Error("Voucher key already imported.");
              if (group.voucher.importGstRates) {
                const policy = await approvedBookConfiguration(
                  db,
                  book,
                  "tds",
                  group.date,
                );
                if (
                  !policy?.payload.gstApplicable ||
                  (group.voucher.importGstRates as number[]).some(
                    (rate) => !approvedGstRates(policy.payload).includes(rate),
                  )
                )
                  throw Error(
                    "Approve the imported journal GST rates for this date.",
                  );
              }
              const { result } = await calculateBookVoucher(db, book, {
                entryDate: group.date,
                voucher: group.voucher,
              });
              group.lines = result.lines;
            } catch (cause) {
              parsed.errors.push({
                row: 0,
                message: group.key + ": " + (cause as Error).message,
              });
            }
          const saved = (
            await db.query(
              "INSERT INTO tpa.finance_book_transaction_imports(book_id,created_by,source_name,groups,errors,valid) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",
              [
                book,
                actor.id,
                file.name.slice(0, 160),
                JSON.stringify(parsed.groups),
                JSON.stringify(parsed.errors),
                parsed.errors.length === 0 && parsed.groups.length > 0,
              ],
            )
          ).rows[0];
          return {
            id: saved.id,
            ...parsed,
            valid: parsed.errors.length === 0 && parsed.groups.length > 0,
          };
        });
      }
      let rows: Awaited<ReturnType<typeof importCells>>;
      try {
        rows = await importCells(
          new Uint8Array(await file.arrayBuffer()),
          file.name,
          { rowErrors: true },
        );
      } catch (e) {
        throw new OperationError((e as Error).message);
      }
      if (
        rows.length < 2 ||
        rows.length > 501 ||
        headings.some((h, i) => rows[0][i]?.trim() !== h) ||
        rows[0].length !== headings.length
      )
        throw new OperationError(
          "Use the journal template with unchanged headings and 1–500 data rows.",
        );
      return ledgerTransaction(book, async (db) => {
        const errors: { row: number; message: string }[] = [],
          groups = new Map<string, Group>();
        const accounts = (
          await db.query(
            "SELECT id,code FROM tpa.finance_book_accounts WHERE book_id=$1 AND status='approved' AND active",
            [book],
          )
        ).rows;
        const used = new Set(
          (
            await db.query(
              "SELECT source_key FROM tpa.finance_book_import_vouchers WHERE book_id=$1 AND active",
              [book],
            )
          ).rows.map((r) => r.source_key),
        );
        for (const [index, cells] of rows.slice(1).entries()) {
          try {
            const rowNumber = rows.sourceRows?.[index + 1] ?? index + 2;
            if (rows.cellErrors?.[rowNumber])
              throw Error(rows.cellErrors[rowNumber]);
            const [key, date, narration, purpose, code, debit, credit, memo] =
              cells.map((v) => v?.trim() || "");
            ledgerDate(date);
            if (!key || key.length > 120 || used.has(key))
              throw Error(
                "Enter a new voucher key; imported keys cannot be reused.",
              );
            if (!["normal", "opening", "prior-year"].includes(purpose))
              throw Error("Purpose must be normal, opening or prior-year.");
            const account = accounts.find((a) => a.code === code);
            if (!account)
              throw Error(
                "Use a reviewed, available account code from these books.",
              );
            const line = {
              accountId: account.id,
              accountCode: code,
              debitPaise: rupeesToPaise(debit || "0", true),
              creditPaise: rupeesToPaise(credit || "0", true),
              memo: text(memo || narration, "Line description", 300),
            };
            if (line.debitPaise > 0 === line.creditPaise > 0)
              throw Error("Each row needs exactly one debit or credit.");
            const current = groups.get(key);
            if (
              current &&
              (current.date !== date ||
                current.narration !== narration ||
                current.purpose !== purpose)
            )
              throw Error(
                "Rows for a voucher must share its date, narration and purpose.",
              );
            if (current) current.lines.push(line);
            else
              groups.set(key, {
                key,
                date,
                narration,
                purpose: purpose as Group["purpose"],
                lines: [line],
              });
          } catch (e) {
            errors.push({ row: index + 2, message: (e as Error).message });
          }
        }
        for (const group of groups.values())
          try {
            if (group.purpose === "opening") {
              const p = (
                await db.query(
                  "SELECT starts_on::text FROM tpa.finance_book_periods WHERE book_id=$1 AND status='open' AND starts_on=$2::date",
                  [book, group.date],
                )
              ).rows[0];
              if (!p)
                throw Error(
                  "Opening journals must use the first day of an open period.",
                );
            }
            text(group.narration, "Narration", 1000, 3);
            await calculateBookVoucher(db, book, {
              entryDate: group.date,
              voucher: group.voucher ?? {
                kind: "journal",
                lines: group.lines,
                documentIds: [],
              },
            });
          } catch (e) {
            errors.push({
              row: 0,
              message: group.key + ": " + (e as Error).message,
            });
          }
        const saved = (
          await db.query(
            "INSERT INTO tpa.finance_book_transaction_imports(book_id,created_by,source_name,groups,errors,valid) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",
            [
              book,
              actor.id,
              file.name.slice(0, 160),
              JSON.stringify([...groups.values()]),
              JSON.stringify(errors),
              errors.length === 0,
            ],
          )
        ).rows[0];
        return {
          id: saved.id,
          groups: [...groups.values()],
          errors,
          valid: errors.length === 0,
        };
      });
    }
    const body = (await jsonBody(request)) as Record<string, unknown>,
      action = String(body.action);
    if (!["commit", "cancel"].includes(action))
      throw new OperationError(
        "Choose import preview, commit or cancellation.",
      );
    return ledgerTransaction(book, async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        "finance-ledger:" + book,
      ]);
      const batch = (
        await db.query(
          "SELECT * FROM tpa.finance_book_transaction_imports WHERE book_id=$1 AND id=$2 FOR UPDATE",
          [book, uuid(body.id)],
        )
      ).rows[0];
      if (!batch)
        throw new OperationError(
          "Import preview not found in these books.",
          404,
        );
      if (batch.created_by !== actor.id)
        throw new OperationError("Only the importer controls this batch.", 403);
      if (action === "cancel") {
        const reason = text(body.reason, "Cancellation reason", 1000, 3);
        if (batch.status === "cancelled")
          return { id: batch.id, alreadyCancelled: true };
        if (batch.status !== "committed")
          throw new OperationError(
            "Only committed unposted batches can be withdrawn.",
            409,
          );
        const vouchers = (
          await db.query(
            "SELECT v.* FROM tpa.finance_book_vouchers v JOIN tpa.finance_book_import_vouchers i ON i.book_id=v.book_id AND i.voucher_id=v.id WHERE i.book_id=$1 AND i.batch_id=$2 ORDER BY v.id FOR UPDATE OF v",
            [book, batch.id],
          )
        ).rows;
        if (
          vouchers.some(
            (v) =>
              !["draft", "returned", "cancelled", "rejected"].includes(
                v.status,
              ),
          )
        )
          throw new OperationError(
            "Return reviewed vouchers first. Posted batches require reviewed linked reversals.",
            409,
          );
        for (const v of vouchers) {
          if (["cancelled", "rejected"].includes(v.status)) continue;
          await db.query(
            "UPDATE tpa.finance_book_vouchers SET status='cancelled',version=version+1 WHERE book_id=$1 AND id=$2",
            [book, v.id],
          );
          await ledgerHistory(
            db,
            book,
            "voucher",
            v.id,
            "import_withdrawn",
            actor.id,
            v.version + 1,
            reason,
            v,
          );
        }
        await db.query(
          "UPDATE tpa.finance_book_transaction_imports SET status='cancelled' WHERE book_id=$1 AND id=$2",
          [book, batch.id],
        );
        return { id: batch.id, cancelled: vouchers.length };
      }
      if (batch.status === "committed")
        return { id: batch.id, alreadyCommitted: true };
      if (batch.status !== "previewed" || !batch.valid)
        throw new OperationError(
          "Correct the import errors and preview a new file.",
          409,
        );
      for (const group of batch.groups as Group[]) {
        if (
          (
            await db.query(
              "SELECT 1 FROM tpa.finance_book_import_vouchers WHERE book_id=$1 AND source_key=$2 AND active",
              [book, group.key],
            )
          ).rowCount
        )
          throw new OperationError(
            "A voucher key was imported after this preview. Preview again.",
            409,
          );
        if (
          group.purpose === "opening" &&
          !(
            await db.query(
              "SELECT 1 FROM tpa.finance_book_periods WHERE book_id=$1 AND starts_on=$2::date AND status='open'",
              [book, group.date],
            )
          ).rowCount
        )
          throw new OperationError(
            "Opening date is no longer the start of an open period.",
            409,
          );
        const { result, date } = await calculateBookVoucher(db, book, {
          entryDate: group.date,
          voucher: group.voucher ?? {
            kind: "journal",
            lines: group.lines,
            documentIds: [],
          },
        });
        const v = (
          await db.query(
            "INSERT INTO tpa.finance_book_vouchers(book_id,kind,entry_date,narration,payload,calculation,created_by) VALUES($1,$7,$2,$3,$4,$5,$6) RETURNING *",
            [
              book,
              date,
              group.narration,
              {
                ...result.input,
                purpose: group.purpose,
                importKey: group.key,
                referenceSource: group.referenceSource,
              },
              result,
              actor.id,
              result.input.kind,
            ],
          )
        ).rows[0];
        for (const [index, line] of result.lines.entries())
          await db.query(
            "INSERT INTO tpa.finance_book_voucher_lines(book_id,voucher_id,line_number,account_id,debit_paise,credit_paise,memo) VALUES($1,$2,$3,$4,$5,$6,$7)",
            [
              book,
              v.id,
              index + 1,
              line.accountId,
              line.debitPaise,
              line.creditPaise,
              line.memo,
            ],
          );
        await voucherDocumentLinks(db, book, v.id, []);
        await db.query(
          "INSERT INTO tpa.finance_book_import_vouchers(book_id,batch_id,source_key,voucher_id) VALUES($1,$2,$3,$4)",
          [book, batch.id, group.key, v.id],
        );
        await ledgerHistory(
          db,
          book,
          "voucher",
          v.id,
          "imported",
          actor.id,
          1,
          "Reviewed import preview " + batch.id,
          v,
        );
      }
      await db.query(
        "UPDATE tpa.finance_book_transaction_imports SET status='committed',committed_at=now() WHERE book_id=$1 AND id=$2",
        [book, batch.id],
      );
      return { id: batch.id, created: batch.groups.length };
    });
  });
}
