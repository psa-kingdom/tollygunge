import { ledgerContext, ledgerInput } from "@/lib/ledger-book-api";
import { ledgerTransaction as transaction } from "@/lib/finance-database";
import { hasPermission, type Permission } from "@/domain/access";
import { validateFinanceDocument } from "@/domain/finance-documents";
import { text, uuid } from "@/domain/operations";
import {
  operation,
  jsonBody,
  OperationError,
  audit,
} from "@/lib/operation-api";
import type { PoolClient } from "pg";

async function party(client: PoolClient, id: string | null) {
  if (!id) return;
  const row = (
    await client.query(
      "SELECT id,code,name,class,details FROM tpa.finance_book_accounts WHERE id=$1 AND status='approved' AND active AND class IN ('asset','liability')",
      [id],
    )
  ).rows[0];
  if (!row)
    throw new OperationError(
      "Choose an approved, available counterparty account.",
    );
  return row;
}

export async function GET(request: Request) {
  return operation(async () => {
    const { actor, book } = await ledgerContext(request);
    const selected = new URL(request.url).searchParams.get("id") || "";
    if (selected) ledgerInput(() => uuid(selected));
    return transaction(book, async (client) => {
      await client.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      const parties = await client.query(
        "SELECT id,code,class,group_name,tags,details,status,version,created_by,'both' AS kind,name,details->>'email' AS email,details->>'gstin' AS tax_identifier,active FROM tpa.finance_book_accounts WHERE status='approved' AND active AND class IN ('asset','liability') ORDER BY lower(name) LIMIT 1000",
      );
      const documents = await client.query(
        `SELECT d.id,d.kind,d.document_date::text,d.due_date::text,d.party_id,coalesce(d.party_snapshot->>'name',p.name) AS party_name,
        d.reference,d.narration,d.amount_paise::text,d.tax_paise::text,d.payment_method,d.cost_centre,d.status,
        d.created_by,d.verified_by,d.approved_by,d.version,d.created_at,d.posting_required,d.source_receipt_id,(SELECT source_id FROM tpa.finance_book_source_receipts WHERE id=d.source_receipt_id) AS source_id
        FROM tpa.finance_book_documents d LEFT JOIN tpa.finance_book_accounts p ON p.id=d.party_id
        WHERE ($1='' OR d.id=nullif($1,'')::uuid) ORDER BY d.created_at DESC LIMIT 200`,
        [selected],
      );
      const history = await client.query(
        `SELECT h.document_id,h.from_status,h.to_status,h.actor_id,h.note,h.recorded_at
        FROM tpa.finance_book_document_history h WHERE h.document_id=ANY($1::uuid[]) ORDER BY h.recorded_at,h.id`,
        [documents.rows.map((row) => row.id)],
      );
      const evidence = await client.query(
        `SELECT id,document_id,name,content_type,byte_size,uploaded_at
        FROM tpa.finance_book_document_evidence WHERE document_id=ANY($1::uuid[]) ORDER BY uploaded_at`,
        [documents.rows.map((row) => row.id)],
      );
      const linkedVouchers = await client.query(
        `SELECT DISTINCT ON(l.document_id) l.document_id,v.id,v.status,v.number
         FROM tpa.finance_book_voucher_documents l JOIN tpa.finance_book_vouchers v ON v.book_id=l.book_id AND v.id=l.voucher_id
         WHERE l.book_id=$2 AND l.document_id=ANY($1::uuid[]) AND v.status NOT IN ('rejected','cancelled')
         ORDER BY l.document_id,CASE v.status WHEN 'posted' THEN 0 WHEN 'approved' THEN 1 WHEN 'submitted' THEN 2 ELSE 3 END,v.created_at DESC`,
        [documents.rows.map((row) => row.id), book],
      );
      return {
        parties: parties.rows,
        documents: documents.rows.map((document) => ({
          ...document,
          linked_voucher:
            linkedVouchers.rows.find(
              (voucher) => voucher.document_id === document.id,
            ) ?? null,
        })),
        history: history.rows,
        evidence: evidence.rows,
        actorId: actor.id,
        permissions: {
          voucherPrepare: hasPermission(actor.roles, "accounting:prepare"),
          prepare: hasPermission(actor.roles, "finance_documents:prepare"),
          verify: hasPermission(actor.roles, "finance_documents:verify"),
          approve: hasPermission(actor.roles, "finance_documents:approve"),
        },
        basis:
          "Draft and approved operational documents. Only explicitly linked, reviewed and posted vouchers enter the ledger. Reference-only documents remain outside balances.",
      };
    });
  });
}

export async function POST(request: Request) {
  return operation(async () => {
    const { actor, book } = await ledgerContext(request, true);
    const body = (await jsonBody(request)) as Record<string, unknown>;
    const action = body.action;
    const permissions: Record<string, Permission> = {
      "party.create": "finance_documents:prepare",
      "document.create": "finance_documents:prepare",
      "document.update": "finance_documents:prepare",
      "document.submit": "finance_documents:prepare",
      "document.verify": "finance_documents:verify",
      "document.approve": "finance_documents:approve",
      "document.return": "finance_documents:verify",
      "document.reject": "finance_documents:approve",
    };
    if (typeof action !== "string" || !permissions[action])
      throw new OperationError("Choose a finance document action.");
    if (!hasPermission(actor.roles, permissions[action]))
      throw new OperationError("Access denied.", 403);
    return transaction(book, async (client) => {
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
        ["finance-ledger:" + book],
      );
      if (
        ["document.create", "document.update"].includes(action) &&
        body.postingRequired !== false &&
        body.documentDate
      ) {
        const blocked = (
          await client.query(
            "SELECT 1 FROM tpa.finance_book_periods WHERE book_id=$1 AND starts_on<=$2::date AND ends_on>=$2::date AND status IN ('close_requested','closed','reopen_requested')",
            [book, body.documentDate],
          )
        ).rowCount;
        if (blocked)
          throw new OperationError(
            "Reopen this financial period before adding a posting-required document.",
            409,
          );
      }
      if (action === "party.create")
        throw new OperationError(
          "Create and review the counterparty account in Master creation.",
        );
      if (action === "document.create") {
        let item: ReturnType<typeof validateFinanceDocument>;
        try {
          item = validateFinanceDocument(body);
        } catch (error) {
          throw new OperationError((error as Error).message);
        }
        const partySnapshot = item.partyId
          ? await party(client, uuid(item.partyId))
          : {};
        const created = await client.query<{ id: string }>(
          `INSERT INTO tpa.finance_book_documents
          (kind,document_date,due_date,party_id,reference,narration,amount_paise,tax_paise,payment_method,cost_centre,created_by,book_id,party_snapshot,posting_required)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
          [
            item.kind,
            item.documentDate,
            item.dueDate,
            item.partyId,
            item.reference,
            item.narration,
            item.amountPaise,
            item.taxPaise,
            item.paymentMethod,
            item.costCentre,
            actor.id,
            book,
            partySnapshot,
            body.postingRequired !== false,
          ],
        );
        const id = created.rows[0].id;
        await client.query(
          `INSERT INTO tpa.finance_book_document_history(document_id,to_status,actor_id,note,book_id)
          VALUES($1,'draft',$2,'Created',$3)`,
          [id, actor.id, book],
        );
        await audit(client, actor.id, "finance.document_created", id);
        return { id, status: "draft" };
      }
      const id = uuid(body.id);
      if (!Number.isSafeInteger(body.version) || Number(body.version) < 1)
        throw new OperationError("Refresh the document before changing it.");
      const found = await client.query<{
        status: string;
        created_by: string;
        verified_by: string | null;
        version: number;
      }>(
        "SELECT status,created_by,verified_by,version FROM tpa.finance_book_documents WHERE id=$1 FOR UPDATE",
        [id],
      );
      const current = found.rows[0];
      if (!current) throw new OperationError("Document not found.", 404);
      if (current.version !== body.version)
        throw new OperationError(
          "Document changed. Refresh and try again.",
          409,
        );
      if (action === "document.update") {
        if (
          !["draft", "returned"].includes(current.status) ||
          current.created_by !== actor.id
        )
          throw new OperationError(
            "Only the creator can revise a draft or returned document.",
            403,
          );
        let item: ReturnType<typeof validateFinanceDocument>;
        try {
          item = validateFinanceDocument(body);
        } catch (error) {
          throw new OperationError((error as Error).message);
        }
        const partySnapshot = item.partyId
          ? await party(client, uuid(item.partyId))
          : {};
        await client.query(
          `UPDATE tpa.finance_book_documents SET kind=$2,document_date=$3,due_date=$4,party_id=$5,
          reference=$6,narration=$7,amount_paise=$8,tax_paise=$9,payment_method=$10,cost_centre=$11,
          status='draft',verified_by=NULL,verified_at=NULL,updated_at=now(),version=version+1,party_snapshot=$12,posting_required=$13 WHERE id=$1`,
          [
            id,
            item.kind,
            item.documentDate,
            item.dueDate,
            item.partyId,
            item.reference,
            item.narration,
            item.amountPaise,
            item.taxPaise,
            item.paymentMethod,
            item.costCentre,
            partySnapshot,
            body.postingRequired !== false,
          ],
        );
        await client.query(
          `INSERT INTO tpa.finance_book_document_history(document_id,from_status,to_status,actor_id,note,book_id)
          VALUES($1,$2,'draft',$3,'Revised by preparer',$4)`,
          [id, current.status, actor.id, book],
        );
        await audit(client, actor.id, "finance.document_revised", id);
        return { id, status: "draft", version: current.version + 1 };
      }
      let next: string;
      let fields = "";
      if (action === "document.submit") {
        if (
          !["draft", "returned"].includes(current.status) ||
          current.created_by !== actor.id
        )
          throw new OperationError(
            "Only the creator can submit a draft or returned document.",
            403,
          );
        next = "submitted";
        fields = ",submitted_at=now(),verified_by=NULL,verified_at=NULL";
      } else if (action === "document.verify") {
        if (current.status !== "submitted" || current.created_by === actor.id)
          throw new OperationError(
            "An independent verifier must check a submitted document.",
            403,
          );
        next = "verified";
        fields = ",verified_by=$3,verified_at=now()";
      } else if (action === "document.approve") {
        if (
          current.status !== "verified" ||
          [current.created_by, current.verified_by].includes(actor.id)
        )
          throw new OperationError(
            "A third person must approve the verified document.",
            403,
          );
        next = "approved";
        fields = ",approved_by=$3,approved_at=now()";
      } else if (action === "document.return") {
        if (
          !["submitted", "verified"].includes(current.status) ||
          current.created_by === actor.id
        )
          throw new OperationError(
            "An independent verifier can return a submitted or verified document.",
            403,
          );
        next = "returned";
      } else {
        if (
          !["submitted", "verified"].includes(current.status) ||
          [current.created_by, current.verified_by].includes(actor.id)
        )
          throw new OperationError(
            "An independent approver can reject this document.",
            403,
          );
        next = "rejected";
      }
      const note = body.note ? text(body.note, "Review note", 1000, 1) : "";
      if (["returned", "rejected"].includes(next) && !note)
        throw new OperationError(
          "Explain why the document is returned or rejected.",
        );
      await client.query(
        `UPDATE tpa.finance_book_documents SET status=$2,updated_at=now(),version=version+1${fields}
        WHERE id=$1`,
        [
          id,
          next,
          ...(["verified", "approved"].includes(next) ? [actor.id] : []),
        ],
      );
      await client.query(
        `INSERT INTO tpa.finance_book_document_history(document_id,from_status,to_status,actor_id,note,book_id)
        VALUES($1,$2,$3,$4,$5,$6)`,
        [id, current.status, next, actor.id, note, book],
      );
      await audit(client, actor.id, `finance.document_${next}`, id);
      return { id, status: next, version: current.version + 1 };
    });
  });
}
