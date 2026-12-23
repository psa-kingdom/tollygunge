import { calculateVoucher } from "@/domain/accounting-voucher";
import { text, uuid, version } from "@/domain/operations";
import { authorized, operation, jsonBody, transaction, OperationError, audit } from "@/lib/operation-api";

function date(value: unknown) {
  const input = String(value ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input) || !Number.isFinite(Date.parse(input)) || new Date(input).toISOString().slice(0, 10) !== input) throw new OperationError("Choose a valid voucher date.");
  return input;
}
export async function POST(request: Request) {
  return operation(async () => {
    const actor = await authorized(request, "accounting:prepare", true);
    const body = await jsonBody(request) as Record<string, unknown>;
    if (body.action !== "preview" && body.action !== "save") throw new OperationError("Choose preview or save.");
    let calculation: ReturnType<typeof calculateVoucher>;
    try { calculation = calculateVoucher(body.voucher); }
    catch (error) { throw new OperationError((error as Error).message); }
    return transaction(async client => {
      const accountIds = [...new Set(calculation.lines.map(line => line.accountId))];
      const accounts = (await client.query<{ id: string; class: string; name: string }>("SELECT id,class,name FROM tpa.ledger_accounts WHERE id=ANY($1::uuid[]) AND active FOR SHARE", [accountIds])).rows;
      if (accounts.length !== accountIds.length) throw new OperationError("Choose active ledger accounts for every voucher line.");
      const accountClass = (id: string) => accounts.find(account => account.id === id)?.class;
      const v = calculation.input;
      if (v.items.some(item => accountClass(item.accountId) !== v.kind)) throw new OperationError("Item ledgers must match expense or income. Use a manual journal for other account classes.");
      if (!["asset", "liability"].includes(accountClass(v.counterAccountId) ?? "")) throw new OperationError("Select an asset or liability ledger for the counterparty / settlement.");
      if (calculation.taxPaise && (v.kind === "income" || v.recoverable) && v.taxAccountIds.some(id => accountClass(id) !== (v.kind === "expense" ? "asset" : "liability"))) throw new OperationError("Use asset ledgers for input GST and liability ledgers for output GST.");
      if (v.withholdingPaise && accountClass(v.withholdingAccountId) !== (v.kind === "expense" ? "liability" : "asset")) throw new OperationError("Select a withholding payable or receivable ledger matching the voucher.");
      if (calculation.roundingPaise && !["income", "expense"].includes(accountClass(v.roundingAccountId) ?? "")) throw new OperationError("Choose an income or expense ledger for rounding.");
      if (v.documentIds.length) {
        const documents = await client.query("SELECT id FROM tpa.finance_documents WHERE id=ANY($1::uuid[]) AND status='approved' FOR SHARE", [v.documentIds]);
        if (documents.rowCount !== v.documentIds.length) throw new OperationError("Choose independently approved supporting documents.");
      }
      const policy = (await client.query("SELECT status,version,approved_payload FROM tpa.finance_setup_sections WHERE section='tax' FOR SHARE")).rows[0];
      const result = { ...calculation, accounts, taxReview: { status: policy?.status ?? "draft", version: policy?.status === "approved" ? policy.version : null } };
      if (body.action === "preview") return result;
      const periodId = uuid(body.periodId), entryDate = date(body.entryDate), narration = text(body.narration, "Narration", 1000, 3);
      const period = await client.query("SELECT id FROM tpa.accounting_periods WHERE id=$1 AND status='open' AND $2::date BETWEEN starts_on AND ends_on FOR SHARE", [periodId, entryDate]);
      if (!period.rowCount) throw new OperationError("Choose an open accounting period containing this date.");
      let id: string;
      if (body.id) {
        id = uuid(body.id);
        const expected = version(body.version);
        const current = (await client.query("SELECT j.*,v.journal_id AS voucher_id FROM tpa.journal_entries j JOIN tpa.accounting_voucher_details v ON v.journal_id=j.id WHERE j.id=$1 FOR UPDATE OF j,v", [id])).rows[0];
        if (!current || current.version !== expected) throw new OperationError("Voucher changed. Reload before revising.", 409);
        if (current.created_by !== actor.id || !["draft", "returned"].includes(current.status) || current.source_kind || current.reversal_of) throw new OperationError("Only the creator can revise a draft or returned voucher.", 403);
        if (current.period_id !== periodId) throw new OperationError("A saved voucher keeps its original accounting period.");
        await client.query("DELETE FROM tpa.journal_lines WHERE journal_id=$1", [id]);
        await client.query("UPDATE tpa.journal_entries SET entry_date=$2,narration=$3,updated_by=$4,version=version+1 WHERE id=$1", [id, entryDate, narration, actor.id]);
        await client.query("UPDATE tpa.accounting_voucher_details SET kind=$2,payload=$3,calculation=$4,tax_setup_version=$5,updated_by=$6 WHERE journal_id=$1", [id, v.kind, v, calculation, result.taxReview.version, actor.id]);
      } else {
        if (version(body.version ?? 0) !== 0) throw new OperationError("New vouchers start at version zero.");
        id = (await client.query("INSERT INTO tpa.journal_entries(period_id,entry_date,narration,created_by,updated_by) VALUES($1,$2,$3,$4,$4) RETURNING id", [periodId, entryDate, narration, actor.id])).rows[0].id;
        await client.query("INSERT INTO tpa.accounting_voucher_details(journal_id,kind,payload,calculation,tax_setup_version,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$6)", [id, v.kind, v, calculation, result.taxReview.version, actor.id]);
      }
      for (const [index, line] of calculation.lines.entries()) await client.query("INSERT INTO tpa.journal_lines(journal_id,line_number,account_id,debit_paise,credit_paise,memo) VALUES($1,$2,$3,$4,$5,$6)", [id, index + 1, line.accountId, line.debitPaise, line.creditPaise, line.memo]);
      await audit(client, actor.id, body.id ? "accounting.voucher_revised" : "accounting.voucher_created", id);
      return { id, ...result };
    });
  });
}
