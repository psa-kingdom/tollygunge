import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { hashPassword } from "better-auth/crypto";

const base = "http://127.0.0.1:3004";
const url = new URL(process.env.DATABASE_URL || "");
assert.equal(url.hostname,"127.0.0.1");
assert.equal(url.port,"55439");
assert.equal(url.pathname,"/tpa_modernization");
assert.equal(process.env.TPA_DATABASE_NAME,"tpa_modernization");
assert.equal(process.env.DATABASE_SSL,"false");
assert.equal(process.env.TPA_MAIL_SINK,"true");
const password = /^Password: (.+)$/m.exec(await readFile(".local/modernization-qa-account.txt","utf8"))?.[1];
assert.ok(password && password.length >= 16,"Local QA credential required");
const db = new pg.Client({connectionString:url.href,ssl:false});
await db.connect();
const actor = async (email: string, role: string) => {
  const existing = await db.query<{id:string}>('SELECT id FROM public."user" WHERE email=$1',[email]);
  const id = existing.rows[0]?.id || randomUUID();
  if (!existing.rowCount) {
    await db.query('INSERT INTO public."user"(id,name,email,"emailVerified") VALUES($1,$2,$3,true)',[id,`Synthetic QA ${role}`,email]);
    await db.query('INSERT INTO public."account"(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[randomUUID(),id,await hashPassword(password)]);
  }
  await db.query("INSERT INTO tpa.staff_roles(user_id,role) VALUES($1,$2) ON CONFLICT DO NOTHING",[id,role]);
  await db.query("INSERT INTO tpa.operator_approved_identities(user_id,source) VALUES($1,'user_authorized_bootstrap') ON CONFLICT DO NOTHING",[id]);
  const login = await fetch(`${base}/api/auth/sign-in/email`,{method:"POST",headers:{"content-type":"application/json",origin:base},body:JSON.stringify({email,password})});
  assert.equal(login.status,200,`${role} sign-in`);
  return login.headers.getSetCookie().map(item => item.split(";")[0]).join("; ");
};
const request = async (cookie: string, body?: Record<string,unknown>) => {
  const response = await fetch(`${base}/api/staff/accounting`,{method:body?"POST":"GET",headers:{cookie,origin:base,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
  return {status:response.status,data:await response.json()};
};
try {
  const maker = await actor("qa-accounting-maker@example.invalid","finance_operator");
  const checker = await actor("qa-accounting-checker@example.invalid","finance_approver");
  const before = await request(maker);
  assert.equal(before.status,200);
  assert.equal(before.data.permissions.prepare,true);
  assert.equal(before.data.permissions.review,false);
  assert.equal((await request(checker)).data.permissions.review,true);
  const periodIdForPreview=before.data.periods.find((row:{code:string})=>row.code==="QA-FY-2026-27")?.id;
  assert.ok(periodIdForPreview);
  const postedIncome=before.data.reportRows.filter((row:{period_id:string;class:string})=>row.period_id===periodIdForPreview && row.class==="income");
  assert.ok(postedIncome.length>0,"Posted income movement should be available for analytical preview");
  assert.ok(postedIncome.every((row:{credit_paise:string;debit_paise:string})=>BigInt(row.credit_paise)>=BigInt(row.debit_paise)));
  const narration = "Synthetic QA HTTP maker-checker journal";
  const prior = await db.query("SELECT id FROM tpa.journal_entries WHERE narration=$1",[narration]);
  if (prior.rowCount) {
    console.log("Accounting HTTP QA journal already exists; role checks passed.");
  } else {
    const periodId = before.data.periods.find((row:{code:string})=>row.code==="QA-FY-2026-27")?.id;
    const debitAccount = before.data.accounts.find((row:{code:string})=>row.code==="QA-1000")?.id;
    const creditAccount = before.data.accounts.find((row:{code:string})=>row.code==="QA-4000")?.id;
    assert.ok(periodId && debitAccount && creditAccount,"Run the accounting preview seed first");
    const create = await request(maker,{action:"journal.create",periodId,entryDate:"2026-12-02",narration,
      lines:[{accountId:debitAccount,debitPaise:34000,creditPaise:0,memo:"QA HTTP receipt"},{accountId:creditAccount,debitPaise:0,creditPaise:34000,memo:"QA HTTP receipt"}]});
    assert.equal(create.status,200,JSON.stringify(create.data));
    const id = create.data.id;
    assert.equal((await request(maker,{action:"journal.submit",id,version:1})).status,200);
    assert.equal((await request(maker,{action:"journal.approve",id,version:2})).status,403);
    assert.equal((await request(checker,{action:"journal.approve",id,version:2})).status,200);
    assert.equal((await request(checker,{action:"journal.post",id,version:3})).status,200);
    assert.equal((await request(checker,{action:"journal.post",id,version:3})).status,409);
    const after = await request(checker);
    assert.equal(after.data.journals.find((row:{id:string})=>row.id===id)?.status,"posted");
    assert.equal(after.data.lines.filter((row:{journal_id:string})=>row.journal_id===id).length,2);
    console.log("Accounting HTTP: PASS (maker draft/submit, self-review denied, checker approve/post, replay denied, trial detail)");
  }
  const correctedNarration="Synthetic QA correction cycle revised";
  const existingCorrection=await db.query("SELECT id FROM tpa.journal_entries WHERE narration=$1",[correctedNarration]);
  if (!existingCorrection.rowCount) {
    const periodId=before.data.periods.find((row:{code:string})=>row.code==="QA-FY-2026-27")?.id;
    const debitAccount=before.data.accounts.find((row:{code:string})=>row.code==="QA-1000")?.id;
    const creditAccount=before.data.accounts.find((row:{code:string})=>row.code==="QA-4000")?.id;
    assert.ok(periodId && debitAccount && creditAccount);
    const draft=await request(maker,{action:"journal.create",periodId,entryDate:"2026-12-03",narration:"Synthetic QA correction cycle",
      lines:[{accountId:debitAccount,debitPaise:17500,creditPaise:0,memo:"Initial"},{accountId:creditAccount,debitPaise:0,creditPaise:17500,memo:"Initial"}]});
    assert.equal(draft.status,200,JSON.stringify(draft.data));
    const id=draft.data.id;
    assert.equal((await request(maker,{action:"journal.submit",id,version:1})).status,200);
    assert.equal((await request(maker,{action:"journal.return",id,version:2,note:"Correct amount"})).status,403);
    const returned=await request(checker,{action:"journal.return",id,version:2,note:"Correct amount"});
    assert.equal(returned.status,200,JSON.stringify(returned.data));
    const revised=await request(maker,{action:"journal.update",id,version:3,entryDate:"2026-12-03",narration:correctedNarration,
      lines:[{accountId:debitAccount,debitPaise:19000,creditPaise:0,memo:"Corrected"},{accountId:creditAccount,debitPaise:0,creditPaise:19000,memo:"Corrected"}]});
    assert.equal(revised.status,200,JSON.stringify(revised.data));
    assert.equal((await request(maker,{action:"journal.submit",id,version:4})).status,200);
    assert.equal((await request(checker,{action:"journal.approve",id,version:5})).status,200);
    assert.equal((await request(checker,{action:"journal.post",id,version:6})).status,200);
    const reversal=await request(maker,{action:"journal.reverse",id,version:7,periodId,entryDate:"2026-12-04",narration:"Synthetic QA correction reversal"});
    assert.equal(reversal.status,200,JSON.stringify(reversal.data));
    const reversalId=reversal.data.id;
    assert.equal((await request(maker,{action:"journal.reverse",id,version:7,periodId,entryDate:"2026-12-04",narration:"Duplicate reversal"})).status,409);
    assert.equal((await request(maker,{action:"journal.submit",id:reversalId,version:1})).status,200);
    assert.equal((await request(checker,{action:"journal.approve",id:reversalId,version:2})).status,200);
    assert.equal((await request(checker,{action:"journal.post",id:reversalId,version:3})).status,200);
    const after=await request(checker);
    assert.equal(after.data.journals.find((row:{id:string})=>row.id===reversalId)?.reversal_of,id);
    assert.equal(after.data.reviewNotes.find((row:{journal_id:string})=>row.journal_id===id)?.note,"Correct amount");
    const originalLines=after.data.lines.filter((row:{journal_id:string})=>row.journal_id===id);
    const reversalLines=after.data.lines.filter((row:{journal_id:string})=>row.journal_id===reversalId);
    assert.equal(originalLines.length,2);assert.equal(reversalLines.length,2);
    for(let index=0;index<2;index++){
      assert.equal(reversalLines[index].debit_paise,originalLines[index].credit_paise);
      assert.equal(reversalLines[index].credit_paise,originalLines[index].debit_paise);
    }
    console.log("Accounting correction HTTP: PASS (independent return, maker revision, posting, linked exact reversal, duplicate denial, review note)");
  }
  const setup=(await db.query<{approved:string}>("SELECT count(*)::text AS approved FROM tpa.finance_setup_sections WHERE status='approved'")).rows[0];
  if(Number(setup.approved)<12){
    const periodId=before.data.periods.find((row:{code:string})=>row.code==="QA-FY-2026-27")?.id;
    assert.ok(periodId);
    const administrator=await actor("qa-accounting-admin@example.invalid","administrator");
    const close=await request(administrator,{action:"period.close",id:periodId});
    assert.equal(close.status,409,"Incomplete setup must block period close");
  }
} finally { await db.end(); }
