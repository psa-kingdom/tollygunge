import { createHash } from "node:crypto";
import ExcelJS from "exceljs";
import { hasPermission } from "@/domain/access";
import { boundedBody } from "@/domain/request-body";
import { importCells } from "@/domain/onboarding-import";
import { ledgerDate } from "@/domain/ledger-system";
import { uuid, text } from "@/domain/operations";
import {
  tdsHistoryColumns,
  parseTdsHistory,
  validateTdsHistoryFacts,
  type TdsHistoryFact,
} from "@/domain/ledger-tds-history";
import {
  ledgerContext,
  ledgerInput,
  approvedBookConfiguration,
} from "@/lib/ledger-book-api";
import { ledgerTransaction } from "@/lib/finance-database";
import { operation, jsonBody, OperationError } from "@/lib/operation-api";
export async function GET(request: Request) {
  let download: Response | undefined;
  const response = await operation(async () => {
    const { book, actor } = await ledgerContext(request);
    if (new URL(request.url).searchParams.get("export") === "retained") {
      const rows = await ledgerTransaction(book, async (db) => {
        const baseline = (
            await db.query(
              "SELECT *,coverage_through::text AS cutoff FROM tpa.finance_book_tds_history_batches WHERE book_id=$1 AND status='approved' ORDER BY approved_at DESC LIMIT 1",
              [book],
            )
          ).rows[0],
          facts: TdsHistoryFact[] = [...(baseline?.rows ?? [])];
        const posted = (
          await db.query(
            "SELECT id,payload->'automaticTds' AS tax FROM tpa.finance_book_vouchers WHERE book_id=$1 AND status='posted' AND payload->'automaticTds'->>'schemaVersion'='1' AND payload->'automaticTds'->>'reuseAdjustmentEventId' IS NULL AND (payload->'automaticTds'->'event'->>'date')::date>coalesce($2::date,'0001-01-01'::date)",
            [book, baseline?.cutoff ?? null],
          )
        ).rows;
        for (const row of posted)
          facts.push({
            ...row.tax.event,
            payeeKey: row.tax.payeeKey,
            ruleId: row.tax.ruleId,
            deductorTan: row.tax.payer.tan,
            source: "Retained posted voucher " + row.id,
          });
        const reversed = (
          await db.query(
            "SELECT r.id,r.entry_date::text AS date,o.payload->'automaticTds' AS tax FROM tpa.finance_book_vouchers r JOIN tpa.finance_book_vouchers o ON o.book_id=r.book_id AND o.id=r.reversal_of WHERE r.book_id=$1 AND r.status='posted' AND o.payload->'automaticTds'->>'schemaVersion'='1' AND o.payload->'automaticTds'->>'reuseAdjustmentEventId' IS NULL",
            [book],
          )
        ).rows;
        for (const row of reversed) {
          const eventKey = "REVERSAL:" + row.id.toUpperCase();
          if (!facts.some((f) => f.eventKey === eventKey))
            facts.push({
              ...row.tax.event,
              eventKey,
              date: row.date,
              kind:
                row.tax.event.kind === "credit"
                  ? "credit-reversal"
                  : "payment-reversal",
              basePaise: -row.tax.event.basePaise,
              taxTargetNumerator: String(
                -BigInt(row.tax.event.taxTargetNumerator),
              ),
              deductedPaise: 0,
              payeeKey: row.tax.payeeKey,
              ruleId: row.tax.ruleId,
              deductorTan: row.tax.payer.tan,
              source:
                "Proposed reversal reconciliation; CA review required: " +
                row.id,
            });
        }
        return facts;
      });
      const wb = new ExcelJS.Workbook(),
        sheet = wb.addWorksheet("Reviewed TDS history");
      sheet.addRow(tdsHistoryColumns);
      const money = (n: number) => (n / 100).toFixed(2);
      for (const fact of rows)
        sheet.addRow([
          fact.date,
          fact.deductorTan,
          fact.payeeKey.startsWith("PAN:") ? fact.payeeKey.slice(4) : "",
          fact.payeeKey.startsWith("NO-PAN:") ? fact.payeeKey.slice(7) : "",
          fact.ruleId,
          fact.eventKey,
          fact.economicKey,
          fact.kind,
          money(fact.basePaise),
          "0",
          "0",
          money(fact.deductedPaise),
          fact.source,
          fact.taxTargetNumerator,
        ]);
      sheet.columns.forEach((c) => {
        c.width = 28;
        c.numFmt = "@";
      });
      download = new Response(new Uint8Array(await wb.xlsx.writeBuffer()), {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${book}-retained-tds-history-for-review.xlsx"`,
          "Cache-Control": "private, no-store",
        },
      });
      return {};
    }
    if (new URL(request.url).searchParams.get("template") === "true") {
      const workbook = new ExcelJS.Workbook(),
        sheet = workbook.addWorksheet("Reviewed TDS history");
      sheet.addRow(tdsHistoryColumns);
      sheet.columns.forEach((column) => {
        column.width = 28;
      });
      sheet.views = [{ state: "frozen", ySplit: 1 }];
      download = new Response(
        new Uint8Array(await workbook.xlsx.writeBuffer()),
        {
          headers: {
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "Content-Disposition": `attachment; filename="${book}-tds-history-template.xlsx"`,
            "Cache-Control": "private, no-store",
          },
        },
      );
      return {};
    }
    return ledgerTransaction(book, async (db) => ({
      book,
      actorId: actor.id,
      permissions: {
        prepare: hasPermission(actor.roles, "accounting:configure"),
        review: hasPermission(actor.roles, "accounting:review"),
      },
      batches: (
        await db.query(
          "SELECT *,coverage_through::text FROM tpa.finance_book_tds_history_batches WHERE book_id=$1 ORDER BY created_at DESC LIMIT 100",
          [book],
        )
      ).rows,
    }));
  });
  return download ?? response;
}
export async function POST(request: Request) {
  return operation(async () => {
    const { book, actor } = await ledgerContext(request, true);
    if (
      request.headers.get("content-type")?.startsWith("multipart/form-data")
    ) {
      if (!hasPermission(actor.roles, "accounting:configure"))
        throw new OperationError("Access denied.", 403);
      let form: FormData;
      try {
        const bytes = await boundedBody(request, 2 * 1024 * 1024 + 10000);
        form = await new Response(bytes as unknown as BodyInit, {
          headers: { "content-type": request.headers.get("content-type")! },
        }).formData();
      } catch {
        throw new OperationError(
          "Choose a TDS history workbook or CSV up to 2 MB.",
        );
      }
      const file = form.get("file");
      if (!(file instanceof File) || file.size > 2 * 1024 * 1024)
        throw new OperationError("Choose an XLSX or CSV up to 2 MB.");
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const preview = parseTdsHistory(
          await importCells(bytes, file.name, { rowErrors: true }),
        );
        const saved = await ledgerTransaction(
          book,
          async (db) =>
            (
              await db.query(
                "INSERT INTO tpa.finance_book_tds_imports(book_id,created_by,source_name,fingerprint,rows,errors,valid) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",
                [
                  book,
                  actor.id,
                  file.name.slice(0, 160),
                  createHash("sha256").update(bytes).digest("hex"),
                  JSON.stringify(preview.rows),
                  JSON.stringify(preview.errors),
                  preview.valid,
                ],
              )
            ).rows[0],
        );
        return {
          ...preview,
          id: saved.id,
          sourceName: file.name.slice(0, 160),
        };
      } catch (cause) {
        throw new OperationError((cause as Error).message);
      }
    }
    const body = (await jsonBody(request, 512 * 1024)) as Record<
        string,
        unknown
      >,
      action = String(body.action);
    if (!["save", "submit", "approve", "return", "reject"].includes(action))
      throw new OperationError("Choose a historical tax review action.");
    if (
      !hasPermission(
        actor.roles,
        ["save", "submit"].includes(action)
          ? "accounting:configure"
          : "accounting:review",
      )
    )
      throw new OperationError("Access denied.", 403);
    return ledgerTransaction(book, async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        "finance-ledger:" + book,
      ]);
      const previous = body.id
        ? (
            await db.query(
              "SELECT *,coverage_through::text AS coverage_date FROM tpa.finance_book_tds_history_batches WHERE book_id=$1 AND id=$2 FOR UPDATE",
              [book, ledgerInput(() => uuid(body.id))],
            )
          ).rows[0]
        : undefined;
      if (body.id && !previous)
        throw new OperationError(
          "Historical tax batch not found in these books.",
          404,
        );
      if (previous ? previous.version !== body.version : body.version !== 0)
        throw new OperationError(
          "The historical batch changed. Reload before continuing.",
          409,
        );
      const reason = text(body.reason ?? "", "History review reason", 2000);
      let row;
      if (action === "save") {
        if (
          previous &&
          (previous.created_by !== actor.id ||
            !["draft", "returned"].includes(previous.status))
        )
          throw new OperationError(
            "Only the preparer edits an unreviewed historical batch.",
            403,
          );
        const coverage = ledgerInput(() => ledgerDate(body.coverageThrough)),
          tan = text(body.deductorTan, "Deductor TAN", 10).toUpperCase(),
          source = text(
            body.sourceReference,
            "Historical source and reconciliation reference",
            2000,
            10,
          ),
          sourceName = text(
            body.sourceName ?? "Reviewed history declaration",
            "Source file",
            160,
          );
        const importId = body.importId
          ? ledgerInput(() => uuid(body.importId))
          : null;
        const imported = importId
          ? (
              await db.query(
                "SELECT * FROM tpa.finance_book_tds_imports WHERE book_id=$1 AND id=$2 AND created_by=$3",
                [book, importId, actor.id],
              )
            ).rows[0]
          : null;
        if (importId && (!imported || !imported.valid))
          throw new OperationError(
            "Choose an error-free historical import preview owned by this preparer and book.",
            409,
          );
        if (!importId && Array.isArray(body.rows) && body.rows.length)
          throw new OperationError(
            "Nonzero historical facts must come from a retained workbook preview.",
          );
        const rows = ledgerInput(() =>
          validateTdsHistoryFacts(imported?.rows ?? [], coverage, tan),
        );
        const finalSourceName = imported?.source_name ?? sourceName;
        if (rows.length && body.zeroDeclaration === true)
          throw new OperationError(
            "A populated historical import cannot also declare zero history.",
          );
        if (
          body.completeDeclaration !== true ||
          (!rows.length && body.zeroDeclaration !== true)
        )
          throw new OperationError(
            "Declare complete history and explicitly confirm a zero baseline when no historical rows exist. Missing history is not zero.",
          );
        row = (
          await db.query(
            previous
              ? "UPDATE tpa.finance_book_tds_history_batches SET coverage_through=$3,deductor_tan=$4,source_name=$5,source_reference=$6,complete_declaration=true,zero_declaration=$7,rows=$8,source_import_id=$9,status='draft',version=version+1,reviewed_by=NULL WHERE book_id=$1 AND id=$2 RETURNING *"
              : "INSERT INTO tpa.finance_book_tds_history_batches(book_id,id,coverage_through,deductor_tan,source_name,source_reference,complete_declaration,zero_declaration,rows,created_by,source_import_id) VALUES($1,coalesce($2::uuid,gen_random_uuid()),$3,$4,$5,$6,true,$7,$8,$9,$10) RETURNING *",
            previous
              ? [
                  book,
                  previous.id,
                  coverage,
                  tan,
                  finalSourceName,
                  source,
                  body.zeroDeclaration === true,
                  JSON.stringify(rows),
                  importId,
                ]
              : [
                  book,
                  null,
                  coverage,
                  tan,
                  finalSourceName,
                  source,
                  body.zeroDeclaration === true,
                  JSON.stringify(rows),
                  actor.id,
                  importId,
                ],
          )
        ).rows[0];
      } else {
        if (!previous)
          throw new OperationError("Save the historical batch first.");
        if (
          action === "submit"
            ? previous.created_by !== actor.id ||
              !["draft", "returned"].includes(previous.status)
            : previous.status !== "submitted" ||
              previous.created_by === actor.id
        )
          throw new OperationError(
            "Use an independent reviewer for submitted historical facts.",
            403,
          );
        if (["return", "reject"].includes(action) && reason.trim().length < 3)
          throw new OperationError(
            "Record why the historical batch is being returned or rejected.",
          );
        if (action === "approve") {
          const effective =
            previous.coverage_date < "2026-04-01"
              ? "2026-04-01"
              : previous.coverage_date;
          const company = await approvedBookConfiguration(
            db,
            book,
            "company",
            effective,
          );
          if (
            !company ||
            String(company.payload.tan ?? "")
              .trim()
              .toUpperCase() !== previous.deductor_tan
          )
            throw new OperationError(
              "Historical TAN must match the reviewed organisation settings for this book.",
              409,
            );
          const rows = ledgerInput(() =>
            validateTdsHistoryFacts(
              previous.rows,
              previous.coverage_date,
              previous.deductor_tan,
            ),
          );
          const posted = (
            await db.query(
              `SELECT payload->'automaticTds' AS tax FROM tpa.finance_book_vouchers WHERE book_id=$1 AND status='posted' AND payload->'automaticTds'->>'schemaVersion'='1' AND payload->'automaticTds'->>'reuseAdjustmentEventId' IS NULL AND (payload->'automaticTds'->'event'->>'date')::date<=$2::date`,
              [book, previous.coverage_date],
            )
          ).rows;
          const factKey = (row: TdsHistoryFact) =>
            [row.payeeKey, row.ruleId, row.eventKey].join("|");
          const imported = new Map(rows.map((row) => [factKey(row), row]));
          for (const entry of posted) {
            const tax = entry.tax,
              match = imported.get(
                factKey({
                  ...tax.event,
                  payeeKey: tax.payeeKey,
                  ruleId: tax.ruleId,
                }),
              );
            if (
              !match ||
              [
                "economicKey",
                "date",
                "kind",
                "basePaise",
                "taxTargetNumerator",
                "deductedPaise",
              ].some(
                (key) =>
                  String(match[key as keyof TdsHistoryFact]) !==
                  String(tax.event[key]),
              )
            )
              throw new OperationError(
                "The replacement coverage must retain every already-posted automatic tax fact unchanged. Import their exact retained history before approval.",
                409,
              );
          }
        }
        const status = {
          submit: "submitted",
          approve: "approved",
          return: "returned",
          reject: "rejected",
        }[action];
        row = (
          await db.query(
            "UPDATE tpa.finance_book_tds_history_batches SET status=$3,version=version+1,reviewed_by=CASE WHEN $3='submitted' THEN NULL ELSE $4 END,approved_at=CASE WHEN $3='approved' THEN now() ELSE NULL END WHERE book_id=$1 AND id=$2 RETURNING *",
            [book, previous.id, status, actor.id],
          )
        ).rows[0];
      }
      await db.query(
        "INSERT INTO tpa.finance_book_tds_history_audit(book_id,batch_id,version,actor_id,reason,snapshot) VALUES($1,$2,$3,$4,$5,$6)",
        [book, row.id, row.version, actor.id, reason, row],
      );
      return { id: row.id, version: row.version, status: row.status };
    });
  });
}
