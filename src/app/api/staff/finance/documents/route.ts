import { hasPermission, type Permission } from "@/domain/access";
import { validateFinanceDocument } from "@/domain/finance-documents";
import { text, uuid } from "@/domain/operations";
import { authorized, operation, jsonBody, transaction, OperationError, audit } from "@/lib/operation-api";
import type { PoolClient } from "pg";

async function party(client: PoolClient, id: string | null, kind: string) {
  if (!id) return;
  const result = await client.query<{kind:string}>("SELECT kind FROM tpa.finance_parties WHERE id=$1 AND active",[id]);
  const required = ["bill","purchase","expense","payment"].includes(kind) ? "supplier" : "customer";
  if (!result.rows[0] || ![required,"both"].includes(result.rows[0].kind))
    throw new OperationError(`Choose an active ${required}.`);
}

export async function GET(request: Request) {
  return operation(async () => {
    const actor = await authorized(request,"finance:read");
    return transaction(async client => {
      await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      const parties = await client.query("SELECT id,kind,name,email,tax_identifier,active FROM tpa.finance_parties ORDER BY lower(name) LIMIT 300");
      const documents = await client.query(`SELECT d.id,d.kind,d.document_date::text,d.due_date::text,d.party_id,p.name AS party_name,
        d.reference,d.narration,d.amount_paise::text,d.tax_paise::text,d.payment_method,d.cost_centre,d.status,
        d.created_by,d.verified_by,d.approved_by,d.version,d.created_at
        FROM tpa.finance_documents d LEFT JOIN tpa.finance_parties p ON p.id=d.party_id
        ORDER BY d.created_at DESC LIMIT 200`);
      const history = await client.query(`SELECT h.document_id,h.from_status,h.to_status,h.actor_id,h.note,h.recorded_at
        FROM tpa.finance_document_history h WHERE h.document_id=ANY($1::uuid[]) ORDER BY h.id`,
        [documents.rows.map(row => row.id)]);
      const evidence = await client.query(`SELECT id,document_id,name,content_type,byte_size,uploaded_at
        FROM tpa.finance_document_evidence WHERE document_id=ANY($1::uuid[]) ORDER BY uploaded_at`,
        [documents.rows.map(row => row.id)]);
      return { parties:parties.rows,documents:documents.rows,history:history.rows,evidence:evidence.rows,actorId:actor.id,
        permissions:{prepare:hasPermission(actor.roles,"finance_documents:prepare"),
          verify:hasPermission(actor.roles,"finance_documents:verify"),approve:hasPermission(actor.roles,"finance_documents:approve")},
        basis:"Draft and approved operational documents. None are posted to the general ledger or statutory reports." };
    });
  });
}

export async function POST(request: Request) {
  return operation(async () => {
    const actor = await authorized(request,"finance:read",true);
    const body = await jsonBody(request) as Record<string,unknown>;
    const action = body.action;
    const permissions: Record<string,Permission> = {"party.create":"finance_documents:prepare", "document.create":"finance_documents:prepare",
      "document.update":"finance_documents:prepare",
      "document.submit":"finance_documents:prepare", "document.verify":"finance_documents:verify",
      "document.approve":"finance_documents:approve", "document.return":"finance_documents:verify",
      "document.reject":"finance_documents:approve"};
    if (typeof action !== "string" || !permissions[action]) throw new OperationError("Choose a finance document action.");
    if (!hasPermission(actor.roles,permissions[action])) throw new OperationError("Access denied.",403);
    return transaction(async client => {
      if (action === "party.create") {
        if (!["supplier","customer","both"].includes(String(body.kind))) throw new OperationError("Choose supplier, customer or both.");
        const name = text(body.name,"Party name",160,2);
        const email = body.email ? text(body.email,"Email",254,3) : null;
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new OperationError("Enter a valid email address.");
        const taxIdentifier = body.taxIdentifier ? text(body.taxIdentifier,"Tax identifier",32,2) : null;
        const created = await client.query<{id:string}>(`INSERT INTO tpa.finance_parties(kind,name,email,tax_identifier,created_by)
          VALUES($1,$2,$3,$4,$5) RETURNING id`,[body.kind,name,email,taxIdentifier,actor.id]);
        await audit(client,actor.id,"finance.party_created",created.rows[0].id);
        return {id:created.rows[0].id};
      }
      if (action === "document.create") {
        let item: ReturnType<typeof validateFinanceDocument>;
        try { item=validateFinanceDocument(body); } catch (error) { throw new OperationError((error as Error).message); }
        if (item.partyId) await party(client,uuid(item.partyId),item.kind);
        const created = await client.query<{id:string}>(`INSERT INTO tpa.finance_documents
          (kind,document_date,due_date,party_id,reference,narration,amount_paise,tax_paise,payment_method,cost_centre,created_by)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
          [item.kind,item.documentDate,item.dueDate,item.partyId,item.reference,item.narration,item.amountPaise,item.taxPaise,
            item.paymentMethod,item.costCentre,actor.id]);
        const id=created.rows[0].id;
        await client.query(`INSERT INTO tpa.finance_document_history(document_id,to_status,actor_id,note)
          VALUES($1,'draft',$2,'Created')`,[id,actor.id]);
        await audit(client,actor.id,"finance.document_created",id);
        return {id,status:"draft"};
      }
      const id=uuid(body.id);
      if (!Number.isSafeInteger(body.version) || Number(body.version)<1) throw new OperationError("Refresh the document before changing it.");
      const found=await client.query<{status:string;created_by:string;verified_by:string|null;version:number}>(
        "SELECT status,created_by,verified_by,version FROM tpa.finance_documents WHERE id=$1 FOR UPDATE",[id]);
      const current=found.rows[0];
      if (!current) throw new OperationError("Document not found.",404);
      if (current.version !== body.version) throw new OperationError("Document changed. Refresh and try again.",409);
      if (action === "document.update") {
        if (!["draft","returned"].includes(current.status) || current.created_by !== actor.id)
          throw new OperationError("Only the creator can revise a draft or returned document.",403);
        let item: ReturnType<typeof validateFinanceDocument>;
        try { item=validateFinanceDocument(body); } catch (error) { throw new OperationError((error as Error).message); }
        if (item.partyId) await party(client,uuid(item.partyId),item.kind);
        await client.query(`UPDATE tpa.finance_documents SET kind=$2,document_date=$3,due_date=$4,party_id=$5,
          reference=$6,narration=$7,amount_paise=$8,tax_paise=$9,payment_method=$10,cost_centre=$11,
          status='draft',verified_by=NULL,verified_at=NULL,updated_at=now(),version=version+1 WHERE id=$1`,
          [id,item.kind,item.documentDate,item.dueDate,item.partyId,item.reference,item.narration,item.amountPaise,
            item.taxPaise,item.paymentMethod,item.costCentre]);
        await client.query(`INSERT INTO tpa.finance_document_history(document_id,from_status,to_status,actor_id,note)
          VALUES($1,$2,'draft',$3,'Revised by preparer')`,[id,current.status,actor.id]);
        await audit(client,actor.id,"finance.document_revised",id);
        return {id,status:"draft",version:current.version+1};
      }
      let next: string;
      let fields="";
      if (action === "document.submit") {
        if (!["draft","returned"].includes(current.status) || current.created_by !== actor.id)
          throw new OperationError("Only the creator can submit a draft or returned document.",403);
        next="submitted"; fields=",submitted_at=now(),verified_by=NULL,verified_at=NULL";
      } else if (action === "document.verify") {
        if (current.status !== "submitted" || current.created_by===actor.id)
          throw new OperationError("An independent verifier must check a submitted document.",403);
        next="verified"; fields=",verified_by=$3,verified_at=now()";
      } else if (action === "document.approve") {
        if (current.status !== "verified" || [current.created_by,current.verified_by].includes(actor.id))
          throw new OperationError("A third person must approve the verified document.",403);
        next="approved"; fields=",approved_by=$3,approved_at=now()";
      } else if (action === "document.return") {
        if (!["submitted","verified"].includes(current.status) || current.created_by===actor.id)
          throw new OperationError("An independent verifier can return a submitted or verified document.",403);
        next="returned";
      } else {
        if (!["submitted","verified"].includes(current.status) || [current.created_by,current.verified_by].includes(actor.id))
          throw new OperationError("An independent approver can reject this document.",403);
        next="rejected";
      }
      const note=body.note ? text(body.note,"Review note",1000,1) : "";
      if (["returned","rejected"].includes(next) && !note) throw new OperationError("Explain why the document is returned or rejected.");
      await client.query(`UPDATE tpa.finance_documents SET status=$2,updated_at=now(),version=version+1${fields}
        WHERE id=$1`,[id,next,...(["verified","approved"].includes(next) ? [actor.id] : [])]);
      await client.query(`INSERT INTO tpa.finance_document_history(document_id,from_status,to_status,actor_id,note)
        VALUES($1,$2,$3,$4,$5)`,[id,current.status,next,actor.id,note]);
      await audit(client,actor.id,`finance.document_${next}`,id);
      return {id,status:next,version:current.version+1};
    });
  });
}
