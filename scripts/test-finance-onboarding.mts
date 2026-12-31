import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHmac } from "node:crypto";
import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { openSync, closeSync } from "node:fs";
import { Pool } from "pg";

import { chromium, expect } from "@playwright/test";
import { syntheticEnvironment } from "./launch-test-safety.mjs";
import { tablePermissions, columnPermissions, sequencePermissions, quoteIdentifier as q, quoteObject as qo } from "./security/database-permissions.mjs";

const maintenance = new URL(process.env.DATABASE_URL || "");
assert.ok(["postgres:", "postgresql:"].includes(maintenance.protocol));
assert.equal(maintenance.hostname, "127.0.0.1"); assert.ok(["55439", "55479"].includes(maintenance.port));
assert.equal(maintenance.pathname, "/postgres"); assert.ok(["tpa_qa", "postgres"].includes(maintenance.username)); assert.ok(!maintenance.search && !maintenance.hash);
const root = new Pool({ connectionString: maintenance.href, ssl: false });
const name = "tpa_acceptance_setup_" + randomUUID().replaceAll("-", ""), url = new URL(maintenance); url.pathname = "/" + name;
const db = new Pool({ connectionString: url.href, ssl: false }), port=process.env.TPA_LEDGER_QA_PORT||"3197", base = "http://127.0.0.1:"+port;
assert.ok(["3197","3198","3199"].includes(port));
const output = process.env.TPA_SETUP_QA_OUTPUT || `.local/finance-onboarding/pass-${process.argv.includes("--second-pass")?2:1}`;
await mkdir(output, { recursive: true });
const env = await syntheticEnvironment(process.env, process.cwd());
Object.assign(env, { DATABASE_URL: url.href, TPA_DATABASE_NAME: name, BETTER_AUTH_URL: base, TPA_DEPLOYMENT_ENV: "local" });
if (process.env.TPA_NEXT_DIST_DIR) { assert.match(process.env.TPA_NEXT_DIST_DIR, /^\.next-finance-[a-z0-9-]+$/); env.TPA_NEXT_DIST_DIR = process.env.TPA_NEXT_DIST_DIR; }
const evidence: string[] = [], cookies: string[] = [], users: string[] = [], roles: string[] = [], rolePasswords: string[] = [];
let server: ReturnType<typeof spawn> | undefined, browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const pass = (message: string) => { evidence.push(message); console.log("PASS " + message); };
try {
  await root.query("CREATE DATABASE " + q(name));
  for (const file of (await readdir("migrations")).filter(file => file.endsWith(".sql")).sort()) await db.query(await readFile("migrations/" + file, "utf8"));
  // Same reviewed grants as the production-role rehearsal, scoped to this owned disposable DB.
  // The extra native-QA port never changes the security runner's existing 55439 guard.
  for (const kind of ["web", "email", "import"] as const) {
    const role = "ledgerqa_" + randomBytes(8).toString("hex"); roles.push(role); const password = randomBytes(24).toString("hex"); rolePasswords.push(password);
    await root.query(`CREATE ROLE ${q(role)} LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT`);
    await db.query(`GRANT CONNECT ON DATABASE ${q(name)} TO ${q(role)}`);
    await db.query(`GRANT USAGE ON SCHEMA public,tpa TO ${q(role)}`);
    for (const [table, verbs] of Object.entries(tablePermissions[kind])) await db.query(`GRANT ${verbs.join(",")} ON TABLE ${qo(table)} TO ${q(role)}`);
    for (const sequence of sequencePermissions[kind]) await db.query(`GRANT USAGE ON SEQUENCE ${qo(sequence)} TO ${q(role)}`);
    for (const [table, verbs] of Object.entries(columnPermissions[kind])) for (const [verb, columns] of Object.entries(verbs)) await db.query(`GRANT ${verb} (${columns.map(q).join(",")}) ON ${qo(table)} TO ${q(role)}`);
    for (const table of ["ledger_groups", "ledger_account_profiles", "accounting_voucher_details"]) {
      const privilege = (await db.query("SELECT has_table_privilege($1,$2,'SELECT') AS readable,has_table_privilege($1,$2,'DELETE') AS deletable", [role, "tpa." + table])).rows[0];
      assert.equal(privilege.readable, kind === "web"); assert.equal(privilege.deletable, false);
    }
  }
  const webUrl = new URL(url); webUrl.username = roles[0]; webUrl.password = rolePasswords[0]; env.DATABASE_URL = webUrl.href;
  for (const [index, role] of ["super_administrator", "finance_approver", "finance_operator", ""].entries()) {
    const actor = randomUUID(), token = randomBytes(24).toString("hex"); users.push(actor);
    await db.query('INSERT INTO public."user"(id,name,email,"emailVerified") VALUES($1,$2,$3,true)', [actor, "Synthetic ledger actor " + index, `ledger-${index}@example.invalid`]);
    if (role) await db.query("INSERT INTO tpa.staff_roles(user_id,role) VALUES($1,$2)", [actor, role]);
    await db.query('INSERT INTO public."session"(id,token,"userId","expiresAt","updatedAt") VALUES($1,$2,$3,now()+interval \'2 hours\',now())', [randomUUID(), token, actor]);
    cookies.push(encodeURIComponent(token + "." + createHmac("sha256", env.BETTER_AUTH_SECRET!).update(token).digest("base64")));
  }
  const log = openSync(output + "/ledger-server.log", "w");
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", port], { env, stdio: ["ignore", log, log] }); closeSync(log);
  let ready = false;
  for (let i = 0; i < 90; i++) { if (server.exitCode !== null) throw Error("Synthetic server exited"); try { if ((await fetch(base + "/api/health")).ok) { ready = true; break; } } catch {} await new Promise(resolve => setTimeout(resolve, 500)); }
  assert.ok(ready);
  async function request(path: string, body?: object, actor = 0, status = 200) {
    const response = await fetch(base + path, { method: body ? "POST" : "GET", headers: { cookie: "better-auth.session_token=" + cookies[actor], origin: base, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const result = await response.json(); assert.equal(response.status, status, `${path}: ${JSON.stringify(result)}`); return result;
  }
  assert.equal((await request("/api/staff/finance/setup")).readiness.approved,0);
  assert.equal((await request("/api/staff/accounting")).accounts.length,0);
  browser = await chromium.launch({headless:true});
  const context = await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:"reduce"});
  await context.addCookies([{name:"better-auth.session_token",value:cookies[0],url:base}]);
  const page=await context.newPage(); page.setDefaultTimeout(20000);
  const errors:string[]=[];page.on("pageerror",error=>errors.push(error.message));
  await page.goto(base+"/admin/workspaces/payments");await page.getByText("Website finance records · unassigned to books", {exact:true}).click();await page.getByRole("tab",{name:"Setup",exact:true}).click();
  const setup=page.getByRole("region",{name:"Finance setup",exact:true});
  async function section(title:string){await setup.getByRole("button",{name:new RegExp(title)}).click();}
  async function save(){await setup.getByRole("button",{name:"Save draft",exact:true}).click();await expect(setup.getByRole("status").filter({hasText:"Draft saved"})).toBeVisible();}
  await section("Account mappings");await expect(setup).toContainText("No active ledger accounts exist yet");
  await expect(setup.getByLabel("membership Income",{exact:true})).toBeDisabled();
  async function addAccount(code:string,name:string,kind:string){
    await setup.getByRole("button",{name:"Add ledger account",exact:true}).click();
    await setup.getByLabel("Account code",{exact:true}).fill(code);await setup.getByLabel("Account name",{exact:true}).fill(name);
    await setup.getByLabel("Account class").selectOption(kind);
    await setup.getByRole("button",{name:"Create ledger account",exact:true}).click();
    await expect(setup.getByRole("status").filter({hasText:"Account created"})).toBeVisible();
  }
  await addAccount("400","Synthetic membership income","income");
  const income=(await request("/api/staff/accounting")).accounts.find((a:{code:string})=>a.code==="400").id;
  await setup.getByLabel("membership Income",{exact:true}).selectOption(income);
  await addAccount("500","Synthetic operating expense","expense");
  await expect(setup.getByLabel("membership Income",{exact:true})).toHaveValue(income);
  await addAccount("100","Synthetic bank","asset");
  const accounts=(await request("/api/staff/accounting")).accounts;
  const bank=accounts.find((a:{code:string})=>a.code==="100").id, expense=accounts.find((a:{code:string})=>a.code==="500").id;
  assert.equal(await setup.getByLabel("membership Income",{exact:true}).locator("option").count(),2);
  assert.equal(await setup.getByLabel("expense",{exact:true}).locator("option").count(),2);
  assert.equal(await setup.getByLabel("settlement",{exact:true}).locator("option").count(),2);
  await section("GST & TDS");const discard=page.getByRole("alertdialog",{name:"Discard unsaved changes?"});
  await expect(discard).toBeVisible();await discard.getByRole("button",{name:"Keep editing"}).click();
  await expect(setup.getByLabel("membership Income",{exact:true})).toHaveValue(income);
  for(const label of ["event Income","other Income","refund"]) await setup.getByLabel(label,{exact:true}).selectOption(income);
  await setup.getByLabel("expense",{exact:true}).selectOption(expense);await setup.getByLabel("settlement",{exact:true}).selectOption(bank);
  await page.getByRole("tab",{name:"Overview",exact:true}).click();await expect(discard).toBeVisible();await discard.getByRole("button",{name:"Keep editing"}).click();
  await save();await setup.getByLabel("event Income",{exact:true}).selectOption("");await expect(setup.getByRole("button",{name:"Submit for review",exact:true})).toBeDisabled();
  await setup.getByLabel("event Income",{exact:true}).selectOption(income);
  await save();await setup.getByRole("button",{name:"Submit for review",exact:true}).click();await expect(setup).toContainText("Submitted for independent review");
  await page.reload();await page.getByText("Website finance records · unassigned to books", {exact:true}).click();await page.getByRole("tab",{name:"Setup",exact:true}).click();await section("Account mappings");
  await expect(setup.getByLabel("membership Income",{exact:true})).toHaveValue(income);
  await page.screenshot({path:output+"/mapping-desktop.png",fullPage:true});await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:output+"/mapping-phone.png",fullPage:true});await page.setViewportSize({width:1440,height:1000});
  pass("Fresh empty-ledger recovery creates real accounts in Setup, filters classes, preserves edits, protects section/tab navigation, blocks stale Submit and persists after reload on desktop/phone");
  // Exercise UI declarations that previously omitted required empty arrays.
  for(const [title,label] of [["Opening balances","Confirm zero opening balances"],["Cost centres","Confirm no cost centres yet"],["Budgets","Confirm no budget yet"],["Suppliers & customers","Confirm no suppliers or customers yet"]]){
    await section(title);if(title==="Opening balances")await setup.getByLabel("Opening position date",{exact:true}).fill("2026-04-01");
    await setup.getByLabel(label,{exact:true}).selectOption("true");await save();await setup.getByRole("button",{name:"Submit for review",exact:true}).click();await expect(setup).toContainText("Submitted for independent review");
  }
  pass("Zero opening and no cost centres/budgets/parties submit from their actual blank UI forms");
  const period=await request("/api/staff/accounting",{action:"period.create",code:"SYNTHETIC-FY-26",startsOn:"2026-04-01",endsOn:"2027-03-31"});
  const payloads:Record<string,object>={
    fiscal:{yearStartMonth:4,method:"cash",currency:"INR",timezone:"Asia/Kolkata"},
    tax:{gstApplicable:false,tdsApplicable:false},banking:{accounts:[{name:"Synthetic bank",kind:"bank",ledgerAccountId:bank,last4:"1234",ifsc:""}]},
    numbering:{invoicePrefix:"INV",billPrefix:"BILL",receiptPrefix:"REC",voucherPrefix:"JV",startNumber:1},
    approvals:{prepareRoles:["finance_operator"],reviewRoles:["finance_approver"],postRoles:["finance_approver"],thresholdPaise:0},
    categories:{income:["Synthetic fees"],expense:["Synthetic expenses"]},reporting:{layout:"association",showDraftPreview:true,defaultExport:"xlsx"}
  };
  assert.equal((await fetch(base+"/api/staff/finance/setup")).status,401);
  await request("/api/staff/finance/setup",{action:"save",section:"tax",version:1,payload:payloads.tax},2,403);
  const control=(await request("/api/staff/accounting/posting")).control;
  await request("/api/staff/accounting/posting",{action:"activation.request",version:control.version},0,409);
  for(const row of (await request("/api/staff/finance/setup")).sections){
    let version=row.version;
    if(row.status==="draft"){
      const saved=await request("/api/staff/finance/setup",{action:"save",section:row.section,version,payload:payloads[row.section]});version=saved.version;
      const submitted=await request("/api/staff/finance/setup",{action:"submit",section:row.section,version});version=submitted.version;
    }
    await request("/api/staff/finance/setup",{action:"approve",section:row.section,version},0,403);
    await request("/api/staff/finance/setup",{action:"approve",section:row.section,version},1);
    await request("/api/staff/finance/setup",{action:"approve",section:row.section,version},1,409);
  }
  const completeSetup=await request("/api/staff/finance/setup");assert.equal(completeSetup.readiness.approved,12);assert.equal(completeSetup.readiness.ready,true);
  assert.equal((await request("/api/staff/accounting/posting")).readiness.active,false);
  assert.equal((await request("/api/staff/accounting")).journals.length,0);
  pass("All 12 sections save, validate, submit and independently approve; unauthorized/self/stale actions fail and 12/12 alone neither activates posting nor posts opening balances");
  const requested=await request("/api/staff/accounting/posting",{action:"activation.request",version:control.version});
  await request("/api/staff/accounting/posting",{action:"activation.approve",version:requested.version},0,403);
  await request("/api/staff/accounting/posting",{action:"activation.approve",version:requested.version},1);
  assert.equal((await request("/api/staff/accounting/posting")).readiness.active,true);
  const source=randomUUID();
  await db.query(`INSERT INTO tpa.finance_entries(id,kind,source,label,amount_paise,entry_date,lines,status,created_by,reviewed_by,reviewed_at)
    VALUES($1,'income','admin','Synthetic source receipt',25000,'2026-04-03',$2,'approved',$3,$4,now())`,
    [source,JSON.stringify([{header:"Synthetic receipt",description:"Source rehearsal",date:"2026-04-03",amountPaise:25000,vendor:"",note:"Synthetic"}]),users[0],users[1]]);
  const linked=await request("/api/staff/accounting/posting",{action:"source.prepare",sourceKind:"finance_entry",sourceId:source,periodId:period.id},2);
  await request("/api/staff/accounting/posting",{action:"source.prepare",sourceKind:"finance_entry",sourceId:source,periodId:period.id},2,409);
  await request("/api/staff/accounting",{action:"journal.submit",id:linked.id,version:1},2);
  await request("/api/staff/accounting",{action:"journal.approve",id:linked.id,version:2},1);
  await request("/api/staff/accounting",{action:"journal.post",id:linked.id,version:3},1);
  pass("Activated eligible source becomes a reviewed posted journal with duplicate source preparation denied");
  const journal=await request("/api/staff/accounting",{action:"journal.create",periodId:period.id,entryDate:"2026-04-02",narration:"Synthetic onboarding smoke",lines:[{accountId:bank,debitPaise:10000,creditPaise:0},{accountId:income,debitPaise:0,creditPaise:10000}]});
  await request("/api/staff/accounting",{action:"journal.submit",id:journal.id,version:1});
  await request("/api/staff/accounting",{action:"journal.approve",id:journal.id,version:2},1);
  await request("/api/staff/accounting",{action:"journal.post",id:journal.id,version:3},1);
  const report=await request("/api/staff/accounting/reports");assert.equal(report.balances.find((a:{id:string})=>a.id===bank).closing_paise,"35000");
  const revision=completeSetup.sections.find((s:{section:string})=>s.section==="reporting");
  await request("/api/staff/finance/setup",{action:"save",section:"reporting",version:revision.version,payload:payloads.reporting});
  assert.equal((await request("/api/staff/accounting/posting")).readiness.active,false);
  assert.equal((await request("/api/staff/accounting/reports")).balances.find((a:{id:string})=>a.id===bank).closing_paise,"35000");
  assert.deepEqual(errors,[]);
  pass("Separate activation review, independently approved journal posting, reconciled ledger totals and re-lock after setup revision preserve posted history");
  const counterparty=await request("/api/staff/finance/documents",{action:"party.create",name:"Synthetic dual counterparty",kind:"both"});
  for(const kind of ["invoice","bill","purchase","expense","receipt","payment","contra","credit_note"]){
    const doc=await request("/api/staff/finance/documents",{action:"document.create",kind,partyId:kind==="contra"?undefined:counterparty.id,documentDate:"2026-04-02",narration:"Synthetic onboarding "+kind,amountPaise:10000,taxPaise:0});
    await request("/api/staff/finance/documents",{action:"document.submit",id:doc.id,version:1});
    await request("/api/staff/finance/documents",{action:"document.verify",id:doc.id,version:2},0,403);
    await request("/api/staff/finance/documents",{action:"document.verify",id:doc.id,version:2},2);
    await request("/api/staff/finance/documents",{action:"document.approve",id:doc.id,version:3},2,403);
    await request("/api/staff/finance/documents",{action:"document.approve",id:doc.id,version:3},1);
  }
  assert.equal((await request("/api/staff/accounting")).journals.length,2);
  pass("All eight operational document types use three distinct reviewers and do not create ledger journals automatically");
  await writeFile(output+"/setup-acceptance.json",JSON.stringify({passed:evidence,syntheticOnly:true},null,2));
} catch (error) {
  if (browser) for (const context of browser.contexts()) for (const page of context.pages()) { await page.screenshot({path:output+"/failure.png",fullPage:true}).catch(()=>{}); await writeFile(output+"/failure.txt",page.url()+"\n"+await page.locator("body").innerText()).catch(()=>{}); }
  throw error;
} finally {
  if (browser) await browser.close(); if (server) { server.kill(); await new Promise(resolve => setTimeout(resolve, 1000)); }
  await db.end(); await root.query("DROP DATABASE IF EXISTS " + q(name) + " WITH (FORCE)");
  for (const role of roles) await root.query("DROP ROLE IF EXISTS " + q(role)); await root.end();
}
