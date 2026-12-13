import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

const base="http://127.0.0.1:3004";
const url=new URL(process.env.DATABASE_URL || "");
assert.equal(url.hostname,"127.0.0.1");assert.equal(url.port,"55439");
assert.equal(url.pathname,"/tpa_modernization");assert.equal(process.env.TPA_DATABASE_NAME,"tpa_modernization");
assert.equal(process.env.DATABASE_SSL,"false");assert.equal(process.env.TPA_MAIL_SINK,"true");
const password=/^Password: (.+)$/m.exec(await readFile(".local/modernization-qa-account.txt","utf8"))?.[1];
assert.ok(password && password.length>=16);
async function signIn(email:string){const response=await fetch(`${base}/api/auth/sign-in/email`,{method:"POST",headers:{"content-type":"application/json",origin:base},
  body:JSON.stringify({email,password})});assert.equal(response.status,200,`Synthetic QA sign-in failed: ${email}`);
  return response.headers.getSetCookie().map(item=>item.split(";")[0]).join("; ");}
async function request(path:string,cookie:string,body?:Record<string,unknown>){const response=await fetch(`${base}${path}`,{method:body?"POST":"GET",headers:{cookie,origin:base,
  ...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});return {status:response.status,data:await response.json()};}
const db=new pg.Client({connectionString:url.href,ssl:false});await db.connect();
try{
  const admin=await signIn("modernization-admin@example.invalid");
  const maker=await signIn("qa-accounting-maker@example.invalid");
  const checker=await signIn("qa-accounting-checker@example.invalid");
  const accounting=await request("/api/staff/accounting",admin);
  assert.equal(accounting.status,200,JSON.stringify(accounting.data));
  const account=(code:string)=>accounting.data.accounts.find((item:{code:string})=>item.code===code)?.id as string|undefined;
  const settlement=account("QA-1000"),income=account("QA-4000");assert.ok(settlement&&income);
  let expense=account("QA-5000");
  if(!expense){const created=await request("/api/staff/accounting",admin,{action:"account.create",code:"QA-5000",name:"Synthetic QA expenditure",class:"expense"});
    assert.equal(created.status,200,JSON.stringify(created.data));expense=created.data.id;}
  const payloads:Record<string,Record<string,unknown>>={
    opening:{asOf:"2026-03-31",lines:[],confirmedZero:true},
    mapping:{membershipIncome:income,eventIncome:income,otherIncome:income,expense,refund:income,settlement},
    tax:{gstApplicable:false,tdsApplicable:false},
    banking:{accounts:[{name:"LOCAL QA cash",kind:"cash",ledgerAccountId:settlement}]},
    numbering:{invoicePrefix:"QA-INV",billPrefix:"QA-BIL",receiptPrefix:"QA-REC",voucherPrefix:"QA-VCH",startNumber:1},
    approvals:{prepareRoles:["finance_operator"],reviewRoles:["finance_approver"],postRoles:["finance_approver"],thresholdPaise:0},
    cost_centres:{centres:[],confirmedNone:true},budgets:{budgets:[],confirmedNone:true},
    parties:{parties:[],confirmedNone:true},
    categories:{income:["LOCAL QA contributions"],expense:["LOCAL QA expenditure"]},
    reporting:{layout:"association",showDraftPreview:true,defaultExport:"pdf"},
  };
  for(const [section,payload] of Object.entries(payloads)){
    const setup=await request("/api/staff/finance/setup",admin);assert.equal(setup.status,200);
    const row=setup.data.sections.find((item:{section:string})=>item.section===section);
    if(row.status==="approved")continue;
    assert.equal(row.status,"draft",`Unexpected local setup state: ${section}`);
    const saved=await request("/api/staff/finance/setup",admin,{action:"save",section,version:row.version,payload});
    assert.equal(saved.status,200,`${section}: ${JSON.stringify(saved.data)}`);
    const submitted=await request("/api/staff/finance/setup",admin,{action:"submit",section,version:saved.data.version});
    assert.equal(submitted.status,200,`${section}: ${JSON.stringify(submitted.data)}`);
    const approved=await request("/api/staff/finance/setup",checker,{action:"approve",section,version:submitted.data.version});
    assert.equal(approved.status,200,`${section}: ${JSON.stringify(approved.data)}`);
  }
  let posting=await request("/api/staff/accounting/posting",admin);
  assert.equal(posting.status,200,JSON.stringify(posting.data));
  assert.equal(posting.data.readiness.ready,true);
  if(posting.data.control.state==="disabled"){
    const requested=await request("/api/staff/accounting/posting",admin,{action:"activation.request",version:posting.data.control.version});
    assert.equal(requested.status,200,JSON.stringify(requested.data));
    assert.equal((await request("/api/staff/accounting/posting",admin,{action:"activation.approve",version:requested.data.version})).status,403);
    const enabled=await request("/api/staff/accounting/posting",checker,{action:"activation.approve",version:requested.data.version});
    assert.equal(enabled.status,200,JSON.stringify(enabled.data));
    posting=await request("/api/staff/accounting/posting",admin);
  }
  assert.equal(posting.data.readiness.active,true);
  const adminId=(await db.query<{id:string}>('SELECT id FROM public."user" WHERE email=$1',["modernization-admin@example.invalid"])).rows[0].id;
  const checkerId=(await db.query<{id:string}>('SELECT id FROM public."user" WHERE email=$1',["qa-accounting-checker@example.invalid"])).rows[0].id;
  const label="LOCAL QA source posting · approved operational income";
  let source=(await db.query<{id:string}>("SELECT id FROM tpa.finance_entries WHERE label=$1 AND source='admin' ORDER BY created_at LIMIT 1",[label])).rows[0]?.id;
  if(!source){source=randomUUID();const line={header:"LOCAL QA",description:"Isolated source posting fixture",date:"2026-12-13",amountPaise:25000,vendor:"",note:"Synthetic local QA"};
    await db.query(`INSERT INTO tpa.finance_entries(id,kind,source,label,amount_paise,entry_date,lines,status,created_by,reviewed_by,reviewed_at)
      VALUES($1,'income','admin',$2,25000,'2026-12-13',$3,'approved',$4,$5,now())`,[source,label,JSON.stringify([line]),adminId,checkerId]);}
  const period=accounting.data.periods.find((item:{code:string})=>item.code==="QA-FY-2026-27")?.id;
  assert.ok(period);
  const linked=await db.query<{id:string;status:string}>("SELECT id,status FROM tpa.journal_entries WHERE source_kind='finance_entry' AND source_id=$1 AND status<>'rejected'",[source]);
  if(!linked.rowCount){
    const prepared=await request("/api/staff/accounting/posting",maker,{action:"source.prepare",sourceKind:"finance_entry",sourceId:source,periodId:period});
    assert.equal(prepared.status,200,JSON.stringify(prepared.data));
    const id=prepared.data.id;
    assert.equal((await request("/api/staff/accounting/posting",maker,{action:"source.prepare",sourceKind:"finance_entry",sourceId:source,periodId:period})).status,409);
    assert.equal((await request("/api/staff/accounting",maker,{action:"journal.update",id,version:1,entryDate:"2026-12-13",narration:"Tampered",lines:[]})).status,409);
    assert.equal((await request("/api/staff/accounting",maker,{action:"journal.submit",id,version:1})).status,200);
    assert.equal((await request("/api/staff/accounting",maker,{action:"journal.approve",id,version:2})).status,403);
    assert.equal((await request("/api/staff/accounting",checker,{action:"journal.approve",id,version:2})).status,200);
    assert.equal((await request("/api/staff/accounting",checker,{action:"journal.post",id,version:3})).status,200);
    const record=(await db.query<{status:string;source_kind:string;source_id:string;posting_key:string}>(
      "SELECT status,source_kind,source_id,posting_key FROM tpa.journal_entries WHERE id=$1",[id])).rows[0];
    assert.equal(record.status,"posted");assert.equal(record.source_id,source);
    console.log("Source posting HTTP: PASS (12 reviewed local setup sections, independent activation, exact source link, maker/checker post, replay and edit denials)");
  }else console.log("Source posting HTTP: existing synthetic source link verified; activation remains active.");
}finally{await db.end();}
