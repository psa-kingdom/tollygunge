import {
  calculateBookVoucher as calculation,
  voucherDocumentLinks,
} from "@/lib/book-voucher";
import { ledgerTransaction as transaction } from "@/lib/finance-database";
import { hasPermission } from "@/domain/access";
import {
  ledgerDate,
  voucherNumber,
  type NumberSeries,
} from "@/domain/ledger-system";
import { text, uuid } from "@/domain/operations";
import {
  ledgerContext,
  ledgerInput,
  ledgerHistory,
  approvedBookConfiguration,
} from "@/lib/ledger-book-api";
import { operation, jsonBody, OperationError } from "@/lib/operation-api";
type VoucherRow = {
  id: string;
  kind: string;
  entry_date_text: string;
  created_by: string;
  status: string;
  version: number;
  payload: Record<string, unknown>;
  policy_snapshot: { id?: string; version?: number };
  number: string | null;
  numbering_snapshot: Record<string, unknown>;
  reversal_of: string | null;
  source_receipt_id: string | null;
};

export async function GET(request: Request) {
  return operation(async () => {
    const { actor, book } = await ledgerContext(request);
    const q = new URL(request.url).searchParams,
      from = q.get("from") || "",
      to = q.get("to") || "",
      search = (q.get("q") || "").trim(),
      status = q.get("status") || "all";
    if (from) ledgerInput(() => ledgerDate(from));
    if (to) ledgerInput(() => ledgerDate(to));
    if (
      (from && to && from > to) ||
      search.length > 160 ||
      ![
        "all",
        "pending",
        "draft",
        "submitted",
        "returned",
        "approved",
        "posted",
        "rejected",
        "cancelled",
      ].includes(status)
    )
      throw new OperationError("Choose a valid queue filter.");
    return transaction(book, async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      const vouchers = (
        await db.query(
          "SELECT id,kind,entry_date::text,narration,payload,calculation,policy_snapshot,number,numbering_snapshot,status,version,created_by,reviewed_by,reversal_of,source_receipt_id,period_id,(SELECT id FROM tpa.finance_book_vouchers rev WHERE rev.reversal_of=tpa.finance_book_vouchers.id LIMIT 1) AS reversal_id FROM tpa.finance_book_vouchers WHERE book_id=$1 AND ($2='' OR entry_date>=nullif($2,'')::date) AND ($3='' OR entry_date<=nullif($3,'')::date) AND ($4='' OR concat_ws(' ',id::text,number,narration,kind) ILIKE '%'||$4||'%') AND ($5='all' OR ($5='pending' AND status IN ('draft','submitted','returned')) OR status=$5) ORDER BY created_at DESC LIMIT 501",
          [book, from, to, search, status],
        )
      ).rows;
      const history = (
        await db.query(
          "SELECT entity_id,action,reason,version,recorded_at FROM tpa.finance_book_history WHERE book_id=$1 AND entity_kind='voucher' ORDER BY recorded_at DESC LIMIT 1000",
          [book],
        )
      ).rows;
      const origins = vouchers.length
        ? (
            await db.query(
              `SELECT v.id,r.source_id,r.source_kind,r.snapshot->>'eventId' AS event_id,r.snapshot->>'label' AS label,
          coalesce((SELECT json_agg(json_build_object('id',d.id,'status',d.status)) FROM tpa.finance_book_documents d WHERE d.source_receipt_id=r.id),'[]') AS documents
        FROM tpa.finance_book_vouchers v
        LEFT JOIN tpa.finance_book_vouchers original ON original.id=v.reversal_of
        JOIN tpa.finance_book_source_receipts r ON r.id=coalesce(v.source_receipt_id,original.source_receipt_id)
        WHERE v.book_id=$1 AND v.id=ANY($2::uuid[])`,
              [book, vouchers.slice(0, 500).map((v) => v.id)],
            )
          ).rows
        : [];
      const documents = vouchers.length
        ? (
            await db.query(
              `SELECT v.id,coalesce(json_agg(json_build_object('id',d.id,'status',d.status)) FILTER(WHERE d.id IS NOT NULL),'[]') AS documents
             FROM tpa.finance_book_vouchers v LEFT JOIN tpa.finance_book_voucher_documents links ON links.voucher_id=v.id AND links.book_id=v.book_id LEFT JOIN tpa.finance_book_documents d ON d.id=links.document_id AND d.book_id=links.book_id
             WHERE v.book_id=$1 AND v.id=ANY($2::uuid[]) GROUP BY v.id`,
              [book, vouchers.slice(0, 500).map((v) => v.id)],
            )
          ).rows
        : [];
      return {
        vouchers: vouchers.slice(0, 500).map((v) => ({
          ...v,
          origin: origins.find((o) => o.id === v.id) ?? null,
          supporting_documents:
            documents.find((d) => d.id === v.id)?.documents ?? [],
        })),
        hasMore: vouchers.length > 500,
        history,
        actorId: actor.id,
        permissions: {
          prepare: hasPermission(actor.roles, "accounting:prepare"),
          review: hasPermission(actor.roles, "accounting:review"),
          post: hasPermission(actor.roles, "accounting:post"),
        },
      };
    });
  });
}
export async function POST(request: Request) {
  return operation(async () => {
    const { actor, book } = await ledgerContext(request, true),
      body = (await jsonBody(request)) as Record<string, unknown>,
      action = String(body.action);
    const permission = [
      "preview",
      "save",
      "submit",
      "reverse",
      "withdraw",
    ].includes(action)
      ? "accounting:prepare"
      : action === "post"
        ? "accounting:post"
        : "accounting:review";
    if (
      ![
        "preview",
        "save",
        "submit",
        "approve",
        "return",
        "reject",
        "post",
        "reverse",
        "withdraw",
      ].includes(action)
    )
      throw new OperationError("Choose a voucher action.");
    if (!hasPermission(actor.roles, permission))
      throw new OperationError("Access denied.", 403);
    return transaction(book, async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        "finance-ledger:" + book,
      ]);
      if (action === "preview") return calculation(db, book, body);
      let row: VoucherRow | undefined;
      if (body.id) {
        row = (
          await db.query(
            "SELECT *,entry_date::text AS entry_date_text FROM tpa.finance_book_vouchers WHERE book_id=$1 AND id=$2 FOR UPDATE",
            [book, uuid(body.id)],
          )
        ).rows[0];
        if (!row)
          throw new OperationError("Voucher not found in these books.", 404);
        if (row.version !== body.version)
          throw new OperationError(
            "Voucher changed. Reload before continuing.",
            409,
          );
      } else if (action !== "save" || body.version !== 0)
        throw new OperationError("New vouchers start as unnumbered drafts.");
      const reason = text(body.reason ?? "", "Review reason", 1000);
      if (action === "withdraw") {
        if (
          !row ||
          row.created_by !== actor.id ||
          !["draft", "returned"].includes(row.status)
        )
          throw new OperationError(
            "Only the preparer can withdraw an unreviewed or returned voucher.",
            403,
          );
        if (reason.trim().length < 3)
          throw new OperationError("Record the withdrawal reason.");
        const withdrawn = (
          await db.query(
            "UPDATE tpa.finance_book_vouchers SET status='cancelled',version=version+1 WHERE book_id=$1 AND id=$2 RETURNING *",
            [book, row.id],
          )
        ).rows[0];
        await ledgerHistory(
          db,
          book,
          "voucher",
          row.id,
          "withdrawn",
          actor.id,
          withdrawn.version,
          reason,
          withdrawn,
        );
        return {
          id: row.id,
          status: withdrawn.status,
          version: withdrawn.version,
        };
      }
      if (action === "reverse") {
        if (!row || row.status !== "posted" || row.reversal_of)
          throw new OperationError(
            "Choose an original posted voucher for reversal.",
            409,
          );
        if (reason.trim().length < 3)
          throw new OperationError("Record the reversal reason.");
        const original = (
          await db.query(
            "SELECT account_id,debit_paise::text,credit_paise::text,memo FROM tpa.finance_book_voucher_lines WHERE book_id=$1 AND voucher_id=$2 ORDER BY line_number",
            [book, row.id],
          )
        ).rows;
        const voucher = {
          kind: "journal",
          lines: original.map((line) => ({
            accountId: line.account_id,
            debitPaise: Number(line.credit_paise),
            creditPaise: Number(line.debit_paise),
            memo: line.memo,
          })),
        };
        const { result, date } = await calculation(
          db,
          book,
          {
            voucher,
            entryDate: body.entryDate,
          },
          true,
        );
        const created = (
          await db.query(
            `INSERT INTO tpa.finance_book_vouchers(book_id,kind,entry_date,narration,payload,calculation,created_by,reversal_of) VALUES($1,'journal',$2,$3,$4,$5,$6,$7) RETURNING id,version,status`,
            [
              book,
              date,
              `Reversal of ${row.number}: ${reason}`.slice(0, 1000),
              result.input,
              result,
              actor.id,
              row.id,
            ],
          )
        ).rows[0];
        for (const [index, line] of result.lines.entries())
          await db.query(
            `INSERT INTO tpa.finance_book_voucher_lines(book_id,voucher_id,line_number,account_id,debit_paise,credit_paise,memo) VALUES($1,$2,$3,$4,$5,$6,$7)`,
            [
              book,
              created.id,
              index + 1,
              line.accountId,
              line.debitPaise,
              line.creditPaise,
              line.memo,
            ],
          );
        await ledgerHistory(
          db,
          book,
          "voucher",
          created.id,
          "reversal_created",
          actor.id,
          1,
          reason,
          { originalId: row.id, ...created },
        );
        return created;
      }
      if (["return", "reject"].includes(action) && reason.trim().length < 3)
        throw new OperationError("Record the review reason.");
      if (action === "save") {
        if (
          row?.payload.gstWorkpaper &&
          JSON.stringify(
            (body.voucher as Record<string, unknown>)?.gstWorkpaper,
          ) !== JSON.stringify(row.payload.gstWorkpaper)
        )
          throw new OperationError(
            "A GST stage journal retains its workpaper and reviewed treatment. Open the linked GST workpaper to review it.",
            409,
          );
        if (
          row?.payload.automaticTds &&
          (
            (body.voucher as Record<string, unknown>)?.automaticTds as
              Record<string, unknown> | undefined
          )?.enabled !== true
        )
          throw new OperationError(
            "An automatic TDS voucher retains its reviewed calculation trail. Use a reviewed tax exception workpaper before changing to confirmed amounts.",
            409,
            "tds_workpaper_required",
          );
        if (
          row?.payload.openingWorkpaperId &&
          (body.voucher as Record<string, unknown>)?.openingWorkpaperId !==
            row.payload.openingWorkpaperId
        )
          throw new OperationError(
            "An opening journal retains its original workpaper. Withdraw it before preparing a different opening proposal.",
            409,
          );
        if (
          row &&
          (row.created_by !== actor.id ||
            !["draft", "returned"].includes(row.status))
        )
          throw new OperationError(
            "Only the preparer edits a draft or returned voucher.",
            403,
          );
        const { result, date, policy } = await calculation(
            db,
            book,
            {
              ...body,
              sourceReceiptId: row?.source_receipt_id ?? body.sourceReceiptId,
            },
            !!row?.reversal_of,
          ),
          narration = text(body.narration, "Narration", 1000, 3);
        if (row && row.kind !== result.input.kind)
          throw new OperationError("A saved voucher retains its type.");
        if (row) {
          await db.query(
            "DELETE FROM tpa.finance_book_voucher_lines WHERE book_id=$1 AND voucher_id=$2",
            [book, row.id],
          );
          row = (
            await db.query(
              `UPDATE tpa.finance_book_vouchers SET entry_date=$3,narration=$4,payload=$5,calculation=$6,policy_snapshot=$7,status='draft',version=version+1,reviewed_by=NULL WHERE book_id=$1 AND id=$2 RETURNING *`,
              [
                book,
                row.id,
                date,
                narration,
                result.input,
                result,
                policy ?? {},
              ],
            )
          ).rows[0];
        } else
          row = (
            await db.query(
              `INSERT INTO tpa.finance_book_vouchers(book_id,kind,entry_date,narration,payload,calculation,policy_snapshot,created_by,source_receipt_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
              [
                book,
                result.input.kind,
                date,
                narration,
                result.input,
                result,
                policy ?? {},
                actor.id,
                body.sourceReceiptId
                  ? ledgerInput(() => uuid(body.sourceReceiptId))
                  : null,
              ],
            )
          ).rows[0];
        if (!row) throw new OperationError("Voucher draft was not saved.");
        for (const [index, line] of result.lines.entries())
          await db.query(
            `INSERT INTO tpa.finance_book_voucher_lines(book_id,voucher_id,line_number,account_id,debit_paise,credit_paise,memo) VALUES($1,$2,$3,$4,$5,$6,$7)`,
            [
              book,
              row.id,
              index + 1,
              line.accountId,
              line.debitPaise,
              line.creditPaise,
              line.memo,
            ],
          );
        await voucherDocumentLinks(db, book, row.id, result.input.documentIds);
      } else {
        if (!row) throw new OperationError("Choose a saved voucher.");
        const existing = row;
        if (
          action === "submit"
            ? row.created_by !== actor.id ||
              !["draft", "returned"].includes(row.status)
            : action === "post"
              ? row.status !== "approved"
              : (row.status !== "submitted" &&
                  !(action === "return" && row.status === "approved")) ||
                row.created_by === actor.id
        )
          throw new OperationError(
            "Use the voucher's independent review workflow.",
            403,
          );
        if (["submit", "approve", "post"].includes(action)) {
          if (row.policy_snapshot.id) {
            const currentPolicy = await approvedBookConfiguration(
              db,
              book,
              "tds",
              row.entry_date_text,
            );
            if (
              currentPolicy?.id !== row.policy_snapshot.id ||
              currentPolicy?.version !== row.policy_snapshot.version
            )
              throw new OperationError(
                "The dated tax policy changed. Return and re-save this voucher for a new review.",
                409,
              );
          }
          const checked = await calculation(
            db,
            book,
            {
              voucher: row.payload,
              requireTdsRevision: true,
              id: row.id,
              entryDate: row.entry_date_text,
              sourceReceiptId: row.source_receipt_id,
            },
            !!row.reversal_of,
          );
          if (
            JSON.stringify(checked.policy ?? {}) !==
            JSON.stringify(row.policy_snapshot)
          ) {
            // jsonb key order is not guaranteed; compare the immutable policy identity instead.
            if (
              (checked.policy?.id ?? null) !==
                (row.policy_snapshot.id ?? null) ||
              (checked.policy?.version ?? null) !==
                (row.policy_snapshot.version ?? null)
            )
              throw new OperationError(
                "The dated tax policy changed. Return and re-save this voucher for a new review.",
                409,
              );
          }
        }
        let number = row.number;
        let numberingSnapshot = row.numbering_snapshot;
        if (action === "submit" && !number) {
          const numbering = await approvedBookConfiguration(
            db,
            book,
            "numbering",
            row.entry_date_text,
          );
          if (!numbering)
            throw new OperationError(
              "Approve voucher numbering for this date before submission.",
            );
          const configured = numbering.payload[row.kind] as NumberSeries;
          if (
            row.payload.category &&
            !configured.pattern.includes("{category}")
          )
            throw new OperationError(
              "The reviewed pattern does not include a category field. Review a pattern with {category} before using a category code.",
            );
          const series = {
            ...configured,
            category: String(row.payload.category || configured.category),
          };
          const preview = ledgerInput(() =>
            voucherNumber(series, existing.entry_date_text, series.start),
          );
          const counter = (
            await db.query(
              `INSERT INTO tpa.finance_book_sequences(book_id,series,bucket,last_number) VALUES($1,$2,$3,$4)
     ON CONFLICT(book_id,series,bucket) DO UPDATE SET last_number=tpa.finance_book_sequences.last_number+1 RETURNING last_number::text`,
              [
                book,
                `${row.kind}:${series.prefix}:${series.category}`,
                preview.bucket,
                series.start,
              ],
            )
          ).rows[0];
          number = ledgerInput(() =>
            voucherNumber(
              series,
              existing.entry_date_text,
              Number(counter.last_number),
            ),
          ).number;
          const company = await approvedBookConfiguration(
            db,
            book,
            "company",
            existing.entry_date_text,
          );
          if (!company)
            throw new OperationError(
              "Approve the company details effective on this date before issuing numbers.",
            );
          numberingSnapshot = {
            company: company.payload,
            companyVersion: company.version,
            id: numbering.id,
            version: numbering.version,
            effectiveFrom: numbering.effective_from,
            approvedAt: numbering.approved_at,
            series,
            bucket: preview.bucket,
            sequence: counter.last_number,
          };
        }
        const status = {
          submit: "submitted",
          approve: "approved",
          return: "returned",
          reject: "rejected",
          post: "posted",
        }[action]!;
        row = (
          await db.query(
            `UPDATE tpa.finance_book_vouchers SET status=$3,number=$4,numbering_snapshot=$6,version=version+1,
    reviewed_by=CASE WHEN $3 IN ('approved','returned','rejected') THEN $5 ELSE reviewed_by END,
    posted_by=CASE WHEN $3='posted' THEN $5 ELSE NULL END,posted_at=CASE WHEN $3='posted' THEN now() ELSE NULL END WHERE book_id=$1 AND id=$2 RETURNING *`,
            [book, row.id, status, number, actor.id, numberingSnapshot],
          )
        ).rows[0];
      }
      if (!row) throw new OperationError("Voucher could not be loaded.");
      await ledgerHistory(
        db,
        book,
        "voucher",
        row.id,
        action,
        actor.id,
        row.version,
        reason,
        row,
      );
      return {
        id: row.id,
        number: row.number,
        status: row.status,
        version: row.version,
      };
    });
  });
}
