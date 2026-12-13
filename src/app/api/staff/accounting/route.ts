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

export async function GET(request: Request) {
  return operation(async () => {
    const actor = await authorized(request, "accounting:read");
    return transaction(async db => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      const accounts = await db.query("SELECT id,code,name,class,active FROM tpa.ledger_accounts ORDER BY code");
      const periods = await db.query("SELECT id,code,starts_on::text,ends_on::text,status FROM tpa.accounting_periods ORDER BY starts_on DESC");
      const journals = await db.query(`SELECT j.id,j.entry_date::text,j.narration,j.status,j.version,j.created_by,j.approved_by,
        p.code AS period_code, coalesce(sum(l.debit_paise),0)::text AS debit_paise,
        coalesce(sum(l.credit_paise),0)::text AS credit_paise
        FROM tpa.journal_entries j JOIN tpa.accounting_periods p ON p.id=j.period_id
        LEFT JOIN tpa.journal_lines l ON l.journal_id=j.id
        GROUP BY j.id,p.code ORDER BY j.created_at DESC LIMIT 100`);
      const lines = await db.query(`SELECT l.journal_id,l.line_number,a.code AS account_code,a.name AS account_name,
        l.debit_paise::text,l.credit_paise::text,l.memo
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
      return { accounts: accounts.rows, periods: periods.rows, journals: journals.rows, lines: lines.rows, actorId: actor.id,
      trial: trial.rows, reportRows: reportRows.rows, permissions: {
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
      "journal.submit": "accounting:prepare", "journal.approve": "accounting:review",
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
        if (!Array.isArray(body.lines) || body.lines.length < 2 || body.lines.length > 30)
          throw new OperationError("Enter 2–30 journal lines.");
        const lines = body.lines.map((raw: unknown) => {
          const line = raw as Record<string, unknown>;
          const debit = paise(line.debitPaise), credit = paise(line.creditPaise);
          if ((debit > 0) === (credit > 0)) throw new OperationError("Each line needs either a debit or a credit.");
          return { accountId: uuid(line.accountId), debit, credit, memo: text(line.memo ?? "", "Line memo", 300) };
        });
        if (lines.reduce((sum, line) => sum + BigInt(line.debit),BigInt(0)) !== lines.reduce((sum,line) => sum + BigInt(line.credit),BigInt(0)))
          throw new OperationError("Debits and credits must balance.");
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
      const id = uuid(body.id);
      const version = body.version;
      if (!Number.isSafeInteger(version) || Number(version) < 1) throw new OperationError("Refresh the journal before changing it.");
      const current = await client.query<{status:string;created_by:string}>("SELECT status,created_by FROM tpa.journal_entries WHERE id=$1 FOR UPDATE",[id]);
      if (!current.rowCount) throw new OperationError("Journal not found.",404);
      if (action === "journal.submit" && !["draft","returned"].includes(current.rows[0].status)) throw new OperationError("Only draft or returned journals can be submitted.",409);
      if (action === "journal.approve" && current.rows[0].status !== "submitted") throw new OperationError("Only submitted journals can be approved.",409);
      if (action === "journal.post" && current.rows[0].status !== "approved") throw new OperationError("Only approved journals can be posted.",409);
      if (action === "journal.submit" && current.rows[0].created_by !== actor.id) throw new OperationError("Only the journal creator can submit it.",403);
      if (action === "journal.approve" && current.rows[0].created_by === actor.id) throw new OperationError("A journal creator cannot approve their own entry.",403);
      const next = action === "journal.submit" ? "submitted" : action === "journal.approve" ? "approved" : "posted";
      const fields = next === "submitted" ? ",submitted_at=now()" : next === "approved" ? ",approved_by=$4,approved_at=now()" : ",posted_by=$4,posted_at=now()";
      const result = await client.query(`UPDATE tpa.journal_entries SET status=$3,updated_by=$4,version=version+1${fields}
        WHERE id=$1 AND version=$2 RETURNING id`,[id,version,next,actor.id]);
      if (!result.rowCount) throw new OperationError("This journal changed. Refresh and try again.",409);
      await audit(client,actor.id,`accounting.journal_${next}`,id);
      return { id,status:next };
    });
  });
}
