import assert from "node:assert/strict";
import pg from "pg";

const url = new URL(process.env.DATABASE_URL || "");
assert.equal(url.hostname, "127.0.0.1", "Accounting QA must use loopback PostgreSQL");
assert.equal(url.port, "55439");
assert.equal(url.pathname, "/tpa_modernization");
assert.equal(process.env.TPA_DATABASE_NAME, "tpa_modernization");
assert.equal(process.env.DATABASE_SSL, "false");
assert.equal(process.env.TPA_MAIL_SINK, "true");

const client = new pg.Client({ connectionString: url.href, ssl: false });
await client.connect();
let checks = 0;
async function mustReject(sql: string, values: unknown[] = []) {
  await client.query("SAVEPOINT accounting_guard");
  try {
    await client.query(sql, values);
    assert.fail(`Expected database rejection: ${sql.slice(0, 80)}`);
  } catch (error) {
    if (error instanceof assert.AssertionError) throw error;
    checks++;
  } finally {
    await client.query("ROLLBACK TO SAVEPOINT accounting_guard");
    await client.query("RELEASE SAVEPOINT accounting_guard");
  }
}

try {
  await client.query("BEGIN");
  const people = (await client.query<{ id: string }>('SELECT id FROM public."user" ORDER BY id LIMIT 2')).rows;
  assert.equal(people.length, 2, "QA database needs two synthetic users");
  const [maker, approver] = people.map(row => row.id);
  const period = (await client.query<{ id: string }>("INSERT INTO tpa.accounting_periods(code,starts_on,ends_on) VALUES('QA-2090','2090-01-01','2090-12-31') RETURNING id")).rows[0].id;
  const bank = (await client.query<{ id: string }>("INSERT INTO tpa.ledger_accounts(code,name,class) VALUES('QA-100','QA bank','asset') RETURNING id")).rows[0].id;
  const income = (await client.query<{ id: string }>("INSERT INTO tpa.ledger_accounts(code,name,class) VALUES('QA-400','QA event income','income') RETURNING id")).rows[0].id;
  const journal = (await client.query<{ id: string }>("INSERT INTO tpa.journal_entries(period_id,entry_date,narration,posting_key,created_by,updated_by) VALUES($1,'2090-02-05','QA receipt','qa:receipt:one',$2,$2) RETURNING id", [period, maker])).rows[0].id;
  await client.query("INSERT INTO tpa.journal_lines(journal_id,line_number,account_id,debit_paise) VALUES($1,1,$2,12500)", [journal, bank]);
  await client.query("UPDATE tpa.journal_entries SET status='submitted',submitted_at=now(),version=version+1 WHERE id=$1", [journal]);
  await mustReject("UPDATE tpa.journal_entries SET status='approved',approved_by=$2,approved_at=now(),updated_by=$2,version=version+1 WHERE id=$1", [journal, approver]);
  await client.query("UPDATE tpa.journal_entries SET status='returned',version=version+1 WHERE id=$1", [journal]);
  await client.query("INSERT INTO tpa.journal_lines(journal_id,line_number,account_id,credit_paise) VALUES($1,2,$2,12500)", [journal, income]);
  await client.query("UPDATE tpa.journal_entries SET status='submitted',submitted_at=now(),version=version+1 WHERE id=$1", [journal]);
  await mustReject("UPDATE tpa.journal_entries SET status='approved',approved_by=$2,approved_at=now(),updated_by=$2,version=version+1 WHERE id=$1", [journal, maker]);
  await client.query("UPDATE tpa.journal_entries SET status='approved',approved_by=$2,approved_at=now(),updated_by=$2,version=version+1 WHERE id=$1", [journal, approver]);
  await client.query("UPDATE tpa.journal_entries SET status='posted',posted_by=$2,posted_at=now(),updated_by=$2,version=version+1 WHERE id=$1", [journal, approver]);
  const totals = (await client.query<{ debit: string; credit: string }>("SELECT sum(debit_paise)::text AS debit,sum(credit_paise)::text AS credit FROM tpa.journal_lines WHERE journal_id=$1", [journal])).rows[0];
  assert.deepEqual(totals, { debit: "12500", credit: "12500" });
  const history = (await client.query<{ to_status: string }>("SELECT to_status FROM tpa.journal_history WHERE journal_id=$1 ORDER BY id", [journal])).rows.map(row => row.to_status);
  assert.deepEqual(history, ["draft", "submitted", "returned", "submitted", "approved", "posted"]);
  await mustReject("UPDATE tpa.journal_lines SET debit_paise=13000 WHERE journal_id=$1 AND line_number=1", [journal]);
  await mustReject("DELETE FROM tpa.journal_entries WHERE id=$1", [journal]);
  await mustReject("UPDATE tpa.journal_entries SET narration='changed',version=version+1 WHERE id=$1", [journal]);
  await mustReject("DELETE FROM tpa.journal_history WHERE journal_id=$1", [journal]);
  await mustReject("INSERT INTO tpa.journal_entries(period_id,entry_date,narration,posting_key,created_by,updated_by) VALUES($1,'2090-02-05','duplicate key','qa:receipt:one',$2,$2)", [period, maker]);
  await mustReject("UPDATE tpa.accounting_periods SET status='closed',closed_by=$2,closed_at=now() WHERE id=$1", [period, approver]);
  const setup=(await client.query<{section:string;status:string}>("SELECT section,status FROM tpa.finance_setup_sections ORDER BY section FOR UPDATE")).rows;
  for(const row of setup)if(row.status!=="approved"){
    await client.query(`UPDATE tpa.finance_setup_sections SET status='draft',draft_payload='{"localQa":true}'::jsonb,prepared_by=$2,
      submitted_at=NULL,approved_by=NULL,approved_at=NULL,version=version+1 WHERE section=$1`,[row.section,maker]);
    await client.query("UPDATE tpa.finance_setup_sections SET status='submitted',submitted_at=now(),version=version+1 WHERE section=$1",[row.section]);
    await client.query(`UPDATE tpa.finance_setup_sections SET status='approved',approved_payload=draft_payload,
      approved_by=$2,approved_at=now(),version=version+1 WHERE section=$1`,[row.section,approver]);
  }
  await client.query("UPDATE tpa.accounting_periods SET status='closed',closed_by=$2,closed_at=now() WHERE id=$1", [period, approver]);
  await mustReject("INSERT INTO tpa.journal_entries(period_id,entry_date,narration,created_by,updated_by) VALUES($1,'2090-03-01','late entry',$2,$2)", [period, maker]);
  await mustReject("UPDATE tpa.accounting_periods SET status='open',closed_by=NULL,closed_at=NULL WHERE id=$1", [period]);
  console.log(`Accounting foundation: PASS (${checks} database rejections, balanced posting, immutable history, closed period)`);
} finally {
  await client.query("ROLLBACK").catch(() => {});
  await client.end();
}
