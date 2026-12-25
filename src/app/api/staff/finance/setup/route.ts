import { hasPermission } from "@/domain/access";
import { financeSetupAccountClass, financeSetupDraft, financeSetupReadiness, financeSetupSections, isFinanceSetupSection, validateFinanceSetup, type FinanceSetupSection } from "@/domain/finance-setup";
import { authorized, operation, jsonBody, transaction, OperationError, audit } from "@/lib/operation-api";
import type { PoolClient } from "pg";

type SectionRow = { section: FinanceSetupSection; draft_payload: Record<string,unknown>; approved_payload: Record<string,unknown> | null;
  status: "draft" | "submitted" | "approved"; prepared_by: string | null; approved_by: string | null; version: number; updated_at: string };

async function checkReferences(client: PoolClient, section: FinanceSetupSection, payload: Record<string,unknown>) {
  const refs: {id:string;class?:string}[] = [];
  if (section === "opening") for (const line of payload.lines as {accountId:string}[]) refs.push({id:line.accountId});
  if (section === "mapping") {
    for (const key of ["membershipIncome","eventIncome","otherIncome","expense","refund","settlement"]) {
      const expected = financeSetupAccountClass(section,key);
      refs.push({id:String(payload[key]),class:expected});
    }
  }
  if (section === "banking") for (const account of payload.accounts as {ledgerAccountId:string}[]) refs.push({id:account.ledgerAccountId,class:"asset"});
  if (refs.length) {
    const result = await client.query<{id:string;class:string;active:boolean}>(
      "SELECT id,class,active FROM tpa.ledger_accounts WHERE id=ANY($1::uuid[])",[refs.map(item => item.id)]);
    const found = new Map(result.rows.map(row => [row.id,row]));
    if (refs.some(ref => !found.get(ref.id)?.active || (ref.class && found.get(ref.id)?.class !== ref.class)))
      throw new OperationError("Choose active ledger accounts with the required account classes.");
  }
  if (section === "fiscal") {
    const month = Number(payload.yearStartMonth);
    const period = await client.query("SELECT 1 FROM tpa.accounting_periods WHERE extract(month from starts_on)=$1 LIMIT 1",[month]);
    if (!period.rowCount) throw new OperationError("Create an accounting period starting in the selected financial-year month first.");
  }
}

export async function GET(request: Request) {
  return operation(async () => {
    const actor = await authorized(request,"accounting:read");
    return transaction(async client => {
      await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      const rows = (await client.query<SectionRow>(`SELECT section,draft_payload,approved_payload,status,prepared_by,approved_by,version,updated_at
        FROM tpa.finance_setup_sections ORDER BY section`)).rows;
      const canConfigure = hasPermission(actor.roles,"accounting:configure");
      const canReview = hasPermission(actor.roles,"accounting:review");
      return { definitions: financeSetupSections, readiness: financeSetupReadiness(rows), actorId: actor.id,
        permissions: { configure: canConfigure, review: canReview },
        sections: rows.map(row => ({ section: row.section, status: row.status, version: row.version,
          preparedBy: row.prepared_by, approvedBy: row.approved_by, updatedAt: row.updated_at,
          approved: row.approved_payload,
          ...(canConfigure || canReview ? { draft: row.draft_payload } : {}) })) };
    });
  });
}

export async function POST(request: Request) {
  return operation(async () => {
    const actor = await authorized(request,"accounting:read",true);
    const body = await jsonBody(request) as Record<string,unknown>;
    const action = body.action;
    const section = body.section;
    if (!isFinanceSetupSection(section) || !["save","submit","approve"].includes(String(action)))
      throw new OperationError("Choose a finance setup section and action.");
    if (!hasPermission(actor.roles,action === "approve" ? "accounting:review" : "accounting:configure"))
      throw new OperationError("Access denied.",403);
    if (!Number.isSafeInteger(body.version) || Number(body.version) < 1) throw new OperationError("Refresh the setup section before changing it.");
    return transaction(async client => {
      const result = await client.query<SectionRow>(`SELECT section,draft_payload,approved_payload,status,prepared_by,approved_by,version,updated_at
        FROM tpa.finance_setup_sections WHERE section=$1 FOR UPDATE`,[section]);
      const current = result.rows[0];
      if (!current) throw new OperationError("Finance setup section not found.",404);
      if (current.version !== body.version) throw new OperationError("This setup section changed. Refresh and try again.",409);
      let payload = current.draft_payload;
      if (action === "save") {
        if (!body.payload || typeof body.payload !== "object" || Array.isArray(body.payload)
            || JSON.stringify(body.payload).length > 32000) throw new OperationError("Enter section details under 32 KB.");
        if (current.status === "submitted" && current.prepared_by !== actor.id)
          throw new OperationError("Only the preparer can revise a submitted section.",403);
        payload = financeSetupDraft(section,body.payload as Record<string,unknown>);
        await client.query(`UPDATE tpa.finance_setup_sections SET draft_payload=$2,status='draft',prepared_by=$3,
          approved_by=NULL,approved_at=NULL,submitted_at=NULL,updated_at=now(),version=version+1 WHERE section=$1`,
          [section,JSON.stringify(payload),actor.id]);
      } else if (action === "submit") {
        if (current.status !== "draft" || current.prepared_by !== actor.id)
          throw new OperationError("Only the preparer can submit a saved draft.",403);
        try { validateFinanceSetup(section,payload); } catch (error) { throw new OperationError((error as Error).message); }
        await checkReferences(client,section,payload);
        await client.query(`UPDATE tpa.finance_setup_sections SET status='submitted',submitted_at=now(),updated_at=now(),version=version+1
          WHERE section=$1`,[section]);
      } else {
        if (current.status !== "submitted" || current.prepared_by === actor.id)
          throw new OperationError("An independent reviewer must approve a submitted section.",403);
        try { validateFinanceSetup(section,payload); } catch (error) { throw new OperationError((error as Error).message); }
        await checkReferences(client,section,payload);
        await client.query(`UPDATE tpa.finance_setup_sections SET status='approved',approved_payload=draft_payload,
          approved_by=$2,approved_at=now(),updated_at=now(),version=version+1 WHERE section=$1`,[section,actor.id]);
      }
      const nextVersion = current.version + 1;
      await client.query(`INSERT INTO tpa.finance_setup_history(section,action,actor_id,version,payload)
        VALUES($1,$2,$3,$4,$5)`,[section,action === "save" ? "saved" : action === "submit" ? "submitted" : "approved",actor.id,nextVersion,JSON.stringify(payload)]);
      await audit(client,actor.id,`finance_setup.${action}`,section);
      return { section, status: action === "save" ? "draft" : action === "submit" ? "submitted" : "approved", version: nextVersion };
    });
  });
}
