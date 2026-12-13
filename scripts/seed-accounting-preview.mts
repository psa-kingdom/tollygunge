import assert from "node:assert/strict";
import pg from "pg";

const url = new URL(process.env.DATABASE_URL || "");
assert.equal(url.hostname, "127.0.0.1", "Preview fixtures require loopback PostgreSQL");
assert.equal(url.port, "55439");
assert.equal(url.pathname, "/tpa_modernization");
assert.equal(process.env.TPA_DATABASE_NAME, "tpa_modernization");
assert.equal(process.env.DATABASE_SSL, "false");
assert.equal(process.env.TPA_MAIL_SINK, "true");

const client = new pg.Client({ connectionString: url.href, ssl: false });
await client.connect();
try {
  await client.query("BEGIN");
  const people = (await client.query<{ id: string }>('SELECT id FROM public."user" ORDER BY id LIMIT 2')).rows;
  assert.equal(people.length, 2, "Two synthetic QA users are required");
  const [maker, checker] = people.map(row => row.id);
  await client.query(`INSERT INTO tpa.accounting_periods(code,starts_on,ends_on)
    VALUES('QA-FY-2026-27','2026-04-01','2027-03-31') ON CONFLICT(code) DO NOTHING`);
  await client.query(`INSERT INTO tpa.ledger_accounts(code,name,class) VALUES
    ('QA-1000','Synthetic QA cash','asset'),
    ('QA-4000','Synthetic QA contributions','income') ON CONFLICT(code) DO NOTHING`);
  const period = (await client.query<{ id: string }>("SELECT id FROM tpa.accounting_periods WHERE code='QA-FY-2026-27' AND status='open'")).rows[0]?.id;
  const accounts = (await client.query<{ id: string; code: string }>("SELECT id,code FROM tpa.ledger_accounts WHERE code IN ('QA-1000','QA-4000') AND active")).rows;
  assert.ok(period && accounts.length === 2, "QA period and accounts must be available");
  const account = Object.fromEntries(accounts.map(row => [row.code,row.id]));
  const key = "qa:manual:preview:dec2026";
  const existing = await client.query("SELECT id FROM tpa.journal_entries WHERE posting_key=$1",[key]);
  if (!existing.rowCount) {
    const journal = (await client.query<{ id: string }>(`INSERT INTO tpa.journal_entries
      (period_id,entry_date,narration,posting_key,created_by,updated_by)
      VALUES($1,'2026-12-01','Synthetic QA contribution receipt — manual journal',$2,$3,$3) RETURNING id`,
      [period,key,maker])).rows[0].id;
    await client.query(`INSERT INTO tpa.journal_lines(journal_id,line_number,account_id,debit_paise,credit_paise,memo)
      VALUES($1,1,$2,120000,0,'QA example'),($1,2,$3,0,120000,'QA example')`,[journal,account["QA-1000"],account["QA-4000"]]);
    await client.query("UPDATE tpa.journal_entries SET status='submitted',submitted_at=now(),version=version+1 WHERE id=$1",[journal]);
    await client.query("UPDATE tpa.journal_entries SET status='approved',approved_by=$2,approved_at=now(),updated_by=$2,version=version+1 WHERE id=$1",[journal,checker]);
    await client.query("UPDATE tpa.journal_entries SET status='posted',posted_by=$2,posted_at=now(),updated_by=$2,version=version+1 WHERE id=$1",[journal,checker]);
  }
  await client.query("COMMIT");
  console.log(existing.rowCount ? "Accounting QA preview already seeded." : "Accounting QA preview seeded with one balanced posted manual journal.");
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  throw error;
} finally {
  await client.end();
}
