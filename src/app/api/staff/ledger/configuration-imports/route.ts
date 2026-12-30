import { createHash } from "node:crypto";
import ExcelJS from "exceljs";
import { hasPermission } from "@/domain/access";
import { boundedBody } from "@/domain/request-body";
import { importCells } from "@/domain/onboarding-import";
import { configurationInput } from "@/domain/ledger-configuration";
import {
  configurationImportRows,
  organisationImportColumns,
  tdsImportColumns,
  type ConfigurationImportRow,
} from "@/domain/ledger-configuration-import";
import { uuid } from "@/domain/operations";
import { ledgerContext, ledgerInput } from "@/lib/ledger-book-api";
import { ledgerTransaction } from "@/lib/finance-database";
import {
  operation,
  jsonBody,
  OperationError,
  audit,
} from "@/lib/operation-api";

function importKind(request: Request) {
  const kind = new URL(request.url).searchParams.get("kind");
  if (kind !== "company" && kind !== "tds")
    throw new OperationError("Choose organisation settings or TDS rules.");
  return kind;
}
export async function GET(request: Request) {
  let download: Response | undefined;
  const response = await operation(async () => {
    const { book } = await ledgerContext(request),
      kind = importKind(request);
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(
      kind === "company" ? "Organisation settings" : "TDS rules",
    );
    sheet.addRow(
      kind === "company" ? organisationImportColumns : tdsImportColumns,
    );
    sheet.columns.forEach((column) => {
      column.width = 26;
    });
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    download = new Response(new Uint8Array(await workbook.xlsx.writeBuffer()), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${book}-${kind}-template.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    });
    return {};
  });
  return download ?? response;
}
export async function POST(request: Request) {
  return operation(async () => {
    const { book, actor } = await ledgerContext(request, true),
      kind = importKind(request);
    if (!hasPermission(actor.roles, "accounting:configure"))
      throw new OperationError("Access denied.", 403);
    if (
      request.headers.get("content-type")?.startsWith("multipart/form-data")
    ) {
      const body = await ledgerInput(() =>
        boundedBody(request, 2 * 1024 * 1024 + 10000),
      );
      const form = await new Response(body as unknown as BodyInit, {
        headers: { "content-type": request.headers.get("content-type")! },
      }).formData();
      const file = form.get("file");
      if (!(file instanceof File) || file.size > 2 * 1024 * 1024)
        throw new OperationError("Choose an XLSX or CSV up to 2 MB.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      let rows: ConfigurationImportRow[];
      try {
        rows = configurationImportRows(
          kind,
          await importCells(bytes, file.name, { rowErrors: true }),
        );
      } catch (cause) {
        throw new OperationError((cause as Error).message);
      }
      const fingerprint = createHash("sha256").update(bytes).digest("hex");
      return ledgerTransaction(book, async (db) => {
        const batch =
          (
            await db.query(
              `INSERT INTO tpa.finance_book_configuration_imports(book_id,created_by,kind,source_name,fingerprint,rows,valid)
          VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING *`,
              [
                book,
                actor.id,
                kind,
                file.name.slice(0, 160),
                fingerprint,
                JSON.stringify(rows),
                rows.every((row) => !row.error),
              ],
            )
          ).rows[0] ??
          (
            await db.query(
              "SELECT * FROM tpa.finance_book_configuration_imports WHERE book_id=$1 AND created_by=$2 AND kind=$3 AND fingerprint=$4",
              [book, actor.id, kind, fingerprint],
            )
          ).rows[0];
        return {
          id: batch.id,
          rows: batch.rows,
          valid: batch.valid,
          status: batch.status,
          configurationIds: batch.configuration_ids,
        };
      });
    }
    const body = (await jsonBody(request)) as Record<string, unknown>;
    if (body.action !== "commit")
      throw new OperationError("Choose preview or commit.");
    return ledgerTransaction(book, async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        "finance-ledger:" + book,
      ]);
      const batch = (
        await db.query(
          "SELECT * FROM tpa.finance_book_configuration_imports WHERE book_id=$1 AND id=$2 AND kind=$3 FOR UPDATE",
          [book, ledgerInput(() => uuid(body.id)), kind],
        )
      ).rows[0];
      if (!batch || batch.created_by !== actor.id)
        throw new OperationError(
          "Import not found for this preparer and book.",
          404,
        );
      if (batch.status === "committed")
        return {
          id: batch.id,
          configurationIds: batch.configuration_ids,
          status: "committed",
        };
      if (!batch.valid)
        throw new OperationError(
          "Correct all import errors and preview again.",
        );
      const rows = batch.rows as ConfigurationImportRow[],
        ids: string[] = [];
      for (const effectiveFrom of new Set(
        rows.map((row) => row.effectiveFrom),
      )) {
        const matching = rows.filter(
          (row) => row.effectiveFrom === effectiveFrom,
        );
        const payload =
          kind === "company"
            ? matching[0].payload
            : {
                enabled: false,
                gstApplicable: false,
                sections: matching.flatMap(
                  (row) => row.payload.sections as unknown[],
                ),
              };
        ledgerInput(() => configurationInput(kind, payload, effectiveFrom));
        const id = (
          await db.query(
            `INSERT INTO tpa.finance_book_configuration(book_id,kind,effective_from,payload,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$5) RETURNING id`,
            [book, kind, effectiveFrom, payload, actor.id],
          )
        ).rows[0].id;
        await db.query(
          `INSERT INTO tpa.finance_book_configuration_history(book_id,configuration_id,version,action,actor_id,reason,payload) VALUES($1,$2,1,'created',$3,$4,$5)`,
          [book, id, actor.id, "Imported draft: " + batch.source_name, payload],
        );
        ids.push(id);
      }
      await db.query(
        "UPDATE tpa.finance_book_configuration_imports SET status='committed',configuration_ids=$3 WHERE book_id=$1 AND id=$2",
        [book, batch.id, ids],
      );
      await audit(
        db,
        actor.id,
        "finance_book.configuration_import",
        `${book}:${batch.id}`,
      );
      return { id: batch.id, configurationIds: ids, status: "committed" };
    });
  });
}
