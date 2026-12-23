import { voucherTaxReviewError, type VoucherInput } from "@/domain/accounting-voucher";
import { hasPermission, type Permission } from "@/domain/access";
import { text, uuid } from "@/domain/operations";
import { authorized, operation, jsonBody, transaction, OperationError, audit } from "@/lib/operation-api";

const classes = new Set(["asset", "liability", "fund", "income", "expense"]);
const date = (value: unknown) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new OperationError("Use a date in YYYY-MM-DD format.");
  return value;
};
const paise = (value: unknown) => {
  if (!Number.isSafeInteger(value) || Number(value) < 0 || Number(value) > 9_000_000_000_000)
    throw new OperationError("Enter a valid amount in paise.");
  return Number(value);
};
function journalLines(value: unknown) {
  if (!Array.isArray(value) || value.length < 2 || value.length > 30)
    throw new OperationError("Enter 2–30 journal lines.");
  const lines = value.map((raw: unknown) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new OperationError("Enter valid journal lines.");
    const line = raw as Record<string, unknown>;
    const debit = paise(line.debitPaise), credit = paise(line.creditPaise);
    if ((debit > 0) === (credit > 0)) throw new OperationError("Each line needs either a debit or a credit.");
    return { accountId: uuid(line.accountId), debit, credit, memo: text(line.memo ?? "", "Line memo", 300) };
  });
  if (lines.reduce((sum,line)=>sum+BigInt(line.debit),BigInt(0)) !== lines.reduce((sum,line)=>sum+BigInt(line.credit),BigInt(0)))
    throw new OperationError("Debits and credits must balance.");
  return lines;
}

export async function GET(request: Request) {
  return operation(async () => {
    const actor = await authorized(request, "accounting:read");
    return transaction(async db => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      const accounts = await db.query("SELECT id,code,name,class,active FROM tpa.ledger_accounts ORDER BY code");
      const periods = await db.query("SELECT id,code,starts_on::text,ends_on::text,status FROM tpa.accounting_periods ORDER BY starts_on DESC");
      const journals = await db.query(`SELECT j.id,j.period_id,j.entry_date::text,j.narration,j.status,j.version,j.created_by,j.approved_by,j.reversal_of,j.source_kind,
        (SELECT payload FROM tpa.accounting_voucher_details v WHERE v.journal_id=j.id) AS voucher,
        p.code AS period_code, coalesce(sum(l.debit_paise),0)::text AS debit_paise,
        coalesce(sum(l.credit_paise),0)::text AS credit_paise
        FROM tpa.journal_entries j JOIN tpa.accounting_periods p ON p.id=j.period_id
        LEFT JOIN tpa.journal_lines l ON l.journal_id=j.id
        GROUP BY j.id,p.code ORDER BY j.created_at DESC LIMIT 100`);
      const lines = await db.query(`SELECT l.journal_id,l.line_number,a.code AS account_code,a.name AS account_name,
        l.account_id,l.debit_paise::text,l.credit_paise::text,l.memo
        FROM tpa.journal_lines l JOIN tpa.ledger_accounts a ON a.id=l.account_id
        WHERE l.journal_id IN (SELECT id FROM tpa.journal_entries ORDER BY created_at DESC LIMIT 100)
        ORDER BY l.journal_id,l.line_number`);
      const trial = await db.query(`SELECT a.id,a.code,a.name,a.class,
        coalesce(sum(l.debit_paise),0)::text AS debit_paise,
        coalesce(sum(l.credit_paise),0)::text AS credit_paise
        FROM tpa.ledger_accounts a LEFT JOIN (
          SELECT lines.* FROM tpa.journal_lines lines
          JOIN tpa.journal_entries posted ON posted.id=lines.journal_id AND posted.status='posted'
        ) l ON l.account_id=a.id
        GROUP BY a.id ORDER BY a.code`);
      const reportRows = await db.query(`SELECT j.period_id,a.id AS account_id,a.code,a.name,a.class,
        coalesce(sum(l.debit_paise),0)::text AS debit_paise,
        coalesce(sum(l.credit_paise),0)::text AS credit_paise
        FROM tpa.journal_entries j JOIN tpa.journal_lines l ON l.journal_id=j.id
        JOIN tpa.ledger_accounts a ON a.id=l.account_id
        WHERE j.status='posted' AND a.class IN ('income','expense')
        GROUP BY j.period_id,a.id ORDER BY j.period_id,a.code`);
      const reviewNotes = await db.query(`SELECT journal_id,action,actor_id,note,recorded_at FROM tpa.journal_review_notes
        WHERE journal_id=ANY($1::uuid[]) ORDER BY id`,[journals.rows.map(row=>row.id)]);
      return { accounts: accounts.rows, periods: periods.rows, journals: journals.rows, lines: lines.rows, actorId: actor.id,
      trial: trial.rows, reportRows: reportRows.rows, reviewNotes:reviewNotes.rows, permissions: {
        prepare: hasPermission(actor.roles, "accounting:prepare"),
        review: hasPermission(actor.roles, "accounting:review"),
        post: hasPermission(actor.roles, "accounting:post"),
        configure: hasPermission(actor.roles, "accounting:configure"),
      } };
    });
  });
}

export async function POST(request: Request) {
  return operation(async () => {
    const actor = await authorized(request, "accounting:read", true);
    const body = await jsonBody(request) as Record<string, unknown>;
    const action = body.action;
    const permission: Record<string, Permission> = {
      "period.create": "accounting:configure", "period.close": "accounting:configure",
      "account.create": "accounting:configure", "journal.create": "accounting:prepare",
      "journal.update": "accounting:prepare", "journal.reverse": "accounting:prepare",
      "journal.submit": "accounting:prepare", "journal.approve": "accounting:review",
      "journal.return": "accounting:review", "journal.reject": "accounting:review",
      "journal.post": "accounting:post",
    };
    if (typeof action !== "string" || !permission[action]) throw new OperationError("Unknown accounting action.");
    if (!hasPermission(actor.roles, permission[action])) throw new OperationError("Access denied.", 403);
    return transaction(async client => {
      if (action === "period.create") {
        const code = text(body.code, "Period code", 32, 1);
        const start = date(body.startsOn), end = date(body.endsOn);
        if (start > end) throw new OperationError("Period end must follow its start.");
        const result = await client.query<{id:string}>(
          "INSERT INTO tpa.accounting_periods(code,starts_on,ends_on) VALUES($1,$2,$3) RETURNING id",
          [code,start,end]);
        await audit(client,actor.id,"accounting.period_created",result.rows[0].id);
        return { id: result.rows[0].id };
      }
      if (action === "period.close") {
        const id = uuid(body.id);
        const readiness=await client.query<{approved:string}>(`SELECT count(*)::text AS approved FROM tpa.finance_setup_sections
          WHERE status='approved' AND approved_payload IS NOT NULL`);
        if(Number(readiness.rows[0].approved)!==12)
          throw new OperationError("Review all twelve finance setup sections before closing a period.",409);
        const result = await client.query("UPDATE tpa.accounting_periods SET status='closed',closed_by=$2,closed_at=now() WHERE id=$1 AND status='open' RETURNING id",[id,actor.id]);
        if (!result.rowCount) throw new OperationError("Open period not found.",404);
        await audit(client,actor.id,"accounting.period_closed",id);
        return { id };
      }
      if (action === "account.create") {
        const code = text(body.code, "Account code", 32, 1);
        const name = text(body.name, "Account name", 160, 1);
        if (typeof body.class !== "string" || !classes.has(body.class)) throw new OperationError("Choose an account class.");
        const result = await client.query<{id:string}>("INSERT INTO tpa.ledger_accounts(code,name,class) VALUES($1,$2,$3) RETURNING id",[code,name,body.class]);
        await audit(client,actor.id,"accounting.account_created",result.rows[0].id);
        return { id: result.rows[0].id };
      }
      if (action === "journal.create") {
        const periodId = uuid(body.periodId);
        const entryDate = date(body.entryDate);
        const narration = text(body.narration, "Narration", 1000, 1);
        const lines = journalLines(body.lines);
        const period = await client.query("SELECT 1 FROM tpa.accounting_periods WHERE id=$1 AND status='open' AND $2::date BETWEEN starts_on AND ends_on FOR SHARE",[periodId,entryDate]);
        if (!period.rowCount) throw new OperationError("Choose an open period containing the journal date.");
        const activeAccounts = await client.query<{id:string}>("SELECT id FROM tpa.ledger_accounts WHERE id=ANY($1::uuid[]) AND active",[lines.map(line => line.accountId)]);
        if (new Set(activeAccounts.rows.map(row => row.id)).size !== new Set(lines.map(line => line.accountId)).size)
          throw new OperationError("All journal accounts must be active.");
        const created = await client.query<{id:string}>(`INSERT INTO tpa.journal_entries(period_id,entry_date,narration,created_by,updated_by)
          VALUES($1,$2,$3,$4,$4) RETURNING id`,[periodId,entryDate,narration,actor.id]);
        const id = created.rows[0].id;
        for (const [index,line] of lines.entries()) await client.query(`INSERT INTO tpa.journal_lines
          (journal_id,line_number,account_id,debit_paise,credit_paise,memo) VALUES($1,$2,$3,$4,$5,$6)`,
          [id,index+1,line.accountId,line.debit,line.credit,line.memo]);
        await audit(client,actor.id,"accounting.journal_created",id);
        return { id };
      }
      if (action === "journal.reverse") {
        const originalId=uuid(body.id);
        const periodId=uuid(body.periodId);
        const entryDate=date(body.entryDate);
        const narration=text(body.narration,"Reversal narration",1000,3);
        const original=await client.query<{status:string;version:number;reversal_of:string|null}>(
          "SELECT status,version,reversal_of FROM tpa.journal_entries WHERE id=$1 FOR SHARE",[originalId]);
        if (!original.rows[0] || original.rows[0].status!=="posted" || original.rows[0].version!==body.version)
          throw new OperationError("Refresh the posted journal before preparing its reversal.",409);
        if(original.rows[0].reversal_of) throw new OperationError("A linked reversal cannot itself be reversed.");
        if ((await client.query("SELECT 1 FROM tpa.journal_entries WHERE reversal_of=$1",[originalId])).rowCount)
          throw new OperationError("A reversal has already been prepared for this journal.",409);
        const period=await client.query("SELECT 1 FROM tpa.accounting_periods WHERE id=$1 AND status='open' AND $2::date BETWEEN starts_on AND ends_on FOR SHARE",[periodId,entryDate]);
        if (!period.rowCount) throw new OperationError("Choose an open period containing the reversal date.");
        const oldLines=await client.query<{account_id:string;debit_paise:string;credit_paise:string;memo:string;active:boolean}>(`SELECT l.account_id,l.debit_paise::text,l.credit_paise::text,l.memo,a.active
          FROM tpa.journal_lines l JOIN tpa.ledger_accounts a ON a.id=l.account_id WHERE l.journal_id=$1 ORDER BY l.line_number`,[originalId]);
        if (oldLines.rows.length<2 || oldLines.rows.some(line=>!line.active))
          throw new OperationError("Reversal requires at least two active account lines.");
        const created=await client.query<{id:string}>(`INSERT INTO tpa.journal_entries(period_id,entry_date,narration,reversal_of,created_by,updated_by)
          VALUES($1,$2,$3,$4,$5,$5) RETURNING id`,[periodId,entryDate,narration,originalId,actor.id]);
        const reversalId=created.rows[0].id;
        for(const [index,line] of oldLines.rows.entries()) await client.query(`INSERT INTO tpa.journal_lines
          (journal_id,line_number,account_id,debit_paise,credit_paise,memo) VALUES($1,$2,$3,$4,$5,$6)`,
          [reversalId,index+1,line.account_id,line.credit_paise,line.debit_paise,`Reversal: ${line.memo}`.slice(0,300)]);
        await audit(client,actor.id,"accounting.journal_reversal_prepared",reversalId);
        return {id:reversalId,status:"draft",reversalOf:originalId};
      }
      const id = uuid(body.id);
      const version = body.version;
      if (!Number.isSafeInteger(version) || Number(version) < 1) throw new OperationError("Refresh the journal before changing it.");
      const current = await client.query<{status:string;created_by:string;period_id:string;version:number;reversal_of:string|null;source_kind:string|null}>("SELECT status,created_by,period_id,version,reversal_of,source_kind FROM tpa.journal_entries WHERE id=$1 FOR UPDATE",[id]);
      if (!current.rowCount) throw new OperationError("Journal not found.",404);
      if(current.rows[0].version!==version) throw new OperationError("This journal changed. Refresh and try again.",409);
      const voucher = (await client.query("SELECT * FROM tpa.accounting_voucher_details WHERE journal_id=$1", [id])).rows[0];
      if (voucher && action === "journal.update") throw new OperationError("Use Revise voucher to preserve its calculation and tax review.", 409);
      if(action==="journal.update") {
        if(!["draft","returned"].includes(current.rows[0].status) || current.rows[0].created_by!==actor.id)
          throw new OperationError("Only the creator can revise a draft or returned journal.",403);
        if(current.rows[0].source_kind) throw new OperationError("Source-linked journal lines are fixed. Reject this entry and prepare a corrected source link.",409);
        const entryDate=date(body.entryDate),narration=text(body.narration,"Narration",1000,1);
        const period=await client.query("SELECT 1 FROM tpa.accounting_periods WHERE id=$1 AND status='open' AND $2::date BETWEEN starts_on AND ends_on FOR SHARE",[current.rows[0].period_id,entryDate]);
        if(!period.rowCount)throw new OperationError("Choose a date in the journal's open period.");
        if(current.rows[0].reversal_of) {
          await client.query(`UPDATE tpa.journal_entries SET entry_date=$2,narration=$3,updated_by=$4,version=version+1
            WHERE id=$1`,[id,entryDate,narration,actor.id]);
          await audit(client,actor.id,"accounting.journal_reversal_revised",id);
          return {id,status:current.rows[0].status,version:Number(version)+1};
        }
        const lines=journalLines(body.lines);
        const active=await client.query<{id:string}>("SELECT id FROM tpa.ledger_accounts WHERE id=ANY($1::uuid[]) AND active",[lines.map(line=>line.accountId)]);
        if(new Set(active.rows.map(row=>row.id)).size!==new Set(lines.map(line=>line.accountId)).size)
          throw new OperationError("All journal accounts must be active.");
        await client.query("DELETE FROM tpa.journal_lines WHERE journal_id=$1",[id]);
        await client.query(`UPDATE tpa.journal_entries SET entry_date=$2,narration=$3,updated_by=$4,version=version+1
          WHERE id=$1`,[id,entryDate,narration,actor.id]);
        for(const [index,line] of lines.entries())await client.query(`INSERT INTO tpa.journal_lines
          (journal_id,line_number,account_id,debit_paise,credit_paise,memo) VALUES($1,$2,$3,$4,$5,$6)`,
          [id,index+1,line.accountId,line.debit,line.credit,line.memo]);
        await audit(client,actor.id,"accounting.journal_revised",id);
        return {id,status:current.rows[0].status,version:Number(version)+1};
      }
      if (action === "journal.submit" && !["draft","returned"].includes(current.rows[0].status)) throw new OperationError("Only draft or returned journals can be submitted.",409);
      if (action === "journal.approve" && current.rows[0].status !== "submitted") throw new OperationError("Only submitted journals can be approved.",409);
      if (["journal.return","journal.reject"].includes(String(action)) && current.rows[0].status !== "submitted") throw new OperationError("Only submitted journals can be returned or rejected.",409);
      if (action === "journal.post" && current.rows[0].status !== "approved") throw new OperationError("Only approved journals can be posted.",409);
      if (action === "journal.submit" && current.rows[0].created_by !== actor.id) throw new OperationError("Only the journal creator can submit it.",403);
      if (["journal.approve","journal.return","journal.reject"].includes(String(action)) && current.rows[0].created_by === actor.id)
        throw new OperationError("A journal creator cannot review their own entry.",403);
      if (voucher && ["journal.approve", "journal.post"].includes(String(action))) {
        const policy = (await client.query("SELECT status,version,approved_payload FROM tpa.finance_setup_sections WHERE section='tax' FOR SHARE")).rows[0];
        const reason = voucherTaxReviewError(voucher.payload as VoucherInput, voucher.tax_setup_version, policy, action === "journal.post" ? "post" : "approve");
        if (reason) throw new OperationError(reason, 409);
        if (action === "journal.post" && (voucher.payload.taxMode !== "none" || voucher.payload.withholdingPaise > 0) && voucher.tax_setup_version !== policy.version && current.rows[0].created_by === actor.id)
          throw new OperationError("An independent approver must recheck and post this voucher against the changed approved tax setup.", 409);
      }
      const next = action === "journal.submit" ? "submitted" : action === "journal.approve" ? "approved"
        : action === "journal.return" ? "returned" : action === "journal.reject" ? "rejected" : "posted";
      const note=["returned","rejected"].includes(next) ? text(body.note,"Review reason",1000,3) : null;
      const fields = next === "submitted" ? ",submitted_at=now()" : next === "approved" ? ",approved_by=$4,approved_at=now()"
        : next === "posted" ? ",posted_by=$4,posted_at=now()" : "";
      const result = await client.query(`UPDATE tpa.journal_entries SET status=$3,updated_by=$4,version=version+1${fields}
        WHERE id=$1 AND version=$2 RETURNING id`,[id,version,next,actor.id]);
      if (!result.rowCount) throw new OperationError("This journal changed. Refresh and try again.",409);
      if(note)await client.query(`INSERT INTO tpa.journal_review_notes(journal_id,action,actor_id,note)
        VALUES($1,$2,$3,$4)`,[id,next,actor.id,note]);
      await audit(client,actor.id,`accounting.journal_${next}`,id);
      return { id,status:next };
    });
  });
}
