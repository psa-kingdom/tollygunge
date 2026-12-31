import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHmac } from "node:crypto";
import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { openSync, closeSync } from "node:fs";
import { Pool } from "pg";
import ExcelJS from "exceljs";
import { chromium, expect } from "@playwright/test";
import { syntheticEnvironment } from "./launch-test-safety.mjs";
import { tablePermissions, columnPermissions, sequencePermissions, quoteIdentifier as q, quoteObject as qo } from "./security/database-permissions.mjs";

const maintenance = new URL(process.env.DATABASE_URL || "");
assert.ok(["postgres:", "postgresql:"].includes(maintenance.protocol));
assert.equal(maintenance.hostname, "127.0.0.1"); assert.ok(["55439", "55479"].includes(maintenance.port));
assert.equal(maintenance.pathname, "/postgres"); assert.ok(["tpa_qa", "postgres"].includes(maintenance.username)); assert.ok(!maintenance.search && !maintenance.hash);
const root = new Pool({ connectionString: maintenance.href, ssl: false });
const name = "tpa_acceptance_ledger_" + randomUUID().replaceAll("-", ""), url = new URL(maintenance); url.pathname = "/" + name;
const db = new Pool({ connectionString: url.href, ssl: false }), port=process.env.TPA_LEDGER_QA_PORT||"3197", base = "http://127.0.0.1:"+port;
assert.ok(["3197","3198","3199"].includes(port));
const output = process.env.TPA_LEDGER_QA_OUTPUT || ".local/ledger-address-review";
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
  for (const path of ["/api/staff/accounting/groups", "/api/staff/accounting/reports"]) {
    assert.equal((await fetch(base + path)).status, 401); await request(path, undefined, 3, 403);
  }
  await request("/api/staff/accounting/vouchers", { action: "preview" }, 1, 403);
  await request("/api/staff/accounting/groups", { action: "group.save" }, 2, 403);
  assert.equal((await fetch(base + "/api/staff/accounting/groups", { method: "POST", headers: { cookie: "better-auth.session_token=" + cookies[0], origin: "https://example.invalid", "content-type": "application/json" }, body: JSON.stringify({ action: "group.save" }) })).status, 403);
  pass("Authentication, distinct finance roles, same-origin writes and worker exclusion retain reviewed access controls");
  const period = await request("/api/staff/accounting", { action: "period.create", code: "SYNTHETIC-2026", startsOn: "2026-01-01", endsOn: "2026-12-31" });
  async function account(code: string, name: string, kind: string) { return (await request("/api/staff/accounting", { action: "account.create", code, name, class: kind })).id as string; }
  const bank = await account("100", "Synthetic bank", "asset"), expense = await account("500", "Synthetic venue expense", "expense"), printing = await account("501", "Synthetic printing", "expense"), income = await account("400", "Synthetic fees", "income");
  const cgst = await account("101", "Synthetic input CGST", "asset"), sgst = await account("102", "Synthetic input SGST", "asset"), tds = await account("200", "Synthetic withholding payable", "liability");
  const group = await request("/api/staff/accounting/groups", { action: "group.save", name: "Synthetic event costs", class: "expense" });
  const child = await request("/api/staff/accounting/groups", { action: "group.save", name: "Synthetic venue costs", class: "expense", parentId: group.id });
  await request("/api/staff/accounting/groups", { action: "profile.save", accountId: expense, groupId: child.id, purpose: "Venue and facilities", version: 0 });
  await request("/api/staff/accounting/groups", { action: "profile.save", accountId: expense, groupId: group.id, purpose: "Stale overwrite", version: 0 }, 0, 409);
  await request("/api/staff/accounting/groups", { action: "profile.save", accountId: bank, groupId: group.id, purpose: "Wrong class", version: 0 }, 0, 400);
  await request("/api/staff/accounting/groups", { action: "group.save", id: group.id, version: 1, name: "Synthetic event costs", parentId: child.id, active: true }, 0, 400);
  await request("/api/staff/accounting/groups", { action: "group.save", id: child.id, version: 1, name: "Synthetic venue costs", active: false }, 0, 400);
  pass("Arbitrary ledger groups, nested classification, stale edits, cross-class assignments and cycles are handled without changing account amounts");
  const voucher = { kind: "expense", counterAccountId: bank, reference: "TEST-INVOICE", taxMode: "split", inclusive: false, recoverable: true, taxAccountIds: [cgst, sgst], withholdingPaise: 1000, withholdingAccountId: tds, withholdingNote: "Synthetic confirmed advice", rounding: "none", roundingAccountId: expense, documentIds: [], items: [{ accountId: expense, description: "Venue", amountPaise: 10000, rateBps: 1800 }, { accountId: printing, description: "Printing", amountPaise: 20000, rateBps: 500 }] };
  const preview = await request("/api/staff/accounting/vouchers", { action: "preview", voucher }); assert.equal(preview.totalPaise, 32800); assert.equal(preview.netPaise, 31800);
  const created = await request("/api/staff/accounting/vouchers", { action: "save", voucher, calculation: {totalPaise: 1,lines: []}, periodId: period.id, entryDate: "2026-07-01", narration: "Synthetic mixed-rate expense" });
  assert.equal(created.totalPaise, 32800);
  const before = await request("/api/staff/accounting/reports"); assert.ok(before.balances.every((row: { debit_paise: string }) => row.debit_paise === "0"));
  await request("/api/staff/accounting", { action: "journal.update", id: created.id, version: 1, entryDate: "2026-07-01", narration: "Bypass voucher calculation", lines: [] }, 0, 409);
  await request("/api/staff/accounting", { action: "journal.submit", id: created.id, version: 1 });
  await request("/api/staff/accounting", { action: "journal.approve", id: created.id, version: 2 }, 1, 409);
  await request("/api/staff/accounting", { action: "journal.return", id: created.id, version: 2, note: "Tax configuration must be reviewed" }, 1);
  const tax = (await request("/api/staff/finance/setup")).sections.find((row: { section: string }) => row.section === "tax");
  await request("/api/staff/finance/setup", { action: "save", section: "tax", version: tax.version, payload: { gstApplicable: true, gstin: "19ABCDE1234F1Z5", homeStateCode: "19", cgstRateBps: 900, sgstRateBps: 900, igstRateBps: 1800, voucherGstRates: "5,18", tdsApplicable: true, tdsRateBps: 200, withholdingPolicyNote: "Synthetic review policy, not a production rule" } });
  await request("/api/staff/finance/setup", { action: "submit", section: "tax", version: tax.version + 1 });
  await request("/api/staff/finance/setup", { action: "approve", section: "tax", version: tax.version + 2 }, 1);
  await request("/api/staff/accounting/vouchers", { action: "save", id: created.id, version: 3, voucher, periodId: period.id, entryDate: "2026-07-01", narration: "Synthetic mixed-rate expense" });
  await request("/api/staff/accounting/vouchers", { action: "save", id: created.id, version: 3, voucher, periodId: period.id, entryDate: "2026-07-01", narration: "Stale overwrite" }, 0, 409);
  await request("/api/staff/accounting", { action: "journal.submit", id: created.id, version: 4 });
  await request("/api/staff/accounting", { action: "journal.approve", id: created.id, version: 5 }, 0, 403);
  await request("/api/staff/accounting", { action: "journal.approve", id: created.id, version: 5 }, 1);
  // A compatible policy revision cannot let the maker bypass a fresh independent posting check.
  const approvedTax = (await request("/api/staff/finance/setup")).sections.find((row: { section: string }) => row.section === "tax");
  await request("/api/staff/finance/setup", { action: "save", section: "tax", version: approvedTax.version, payload: {...approvedTax.approved,withholdingPolicyNote:"Synthetic compatible revision"} });
  await request("/api/staff/accounting", { action: "journal.post", id: created.id, version: 6 }, 1, 409);
  await request("/api/staff/finance/setup", { action: "submit", section: "tax", version: approvedTax.version + 1 });
  await request("/api/staff/finance/setup", { action: "approve", section: "tax", version: approvedTax.version + 2 }, 1);
  await request("/api/staff/accounting", { action: "journal.post", id: created.id, version: 6 }, 0, 409);
  await request("/api/staff/accounting", { action: "journal.post", id: created.id, version: 6 }, 1);
  await request("/api/staff/accounting/vouchers", { action: "save", id: created.id, version: 7, voucher, periodId: period.id, entryDate: "2026-07-01", narration: "Immutable posted voucher" }, 0, 403);
  await assert.rejects(db.query("UPDATE tpa.accounting_voucher_details SET payload=payload WHERE journal_id=$1", [created.id]), /unsubmitted manual voucher/);
  assert.equal((await db.query("SELECT state FROM tpa.finance_posting_control")).rows[0].state, "disabled");
  assert.equal((await db.query("SELECT count(*)::int n FROM tpa.finance_entries")).rows[0].n, 0);
  pass("Vouchers balance, remain outside books until posting, preserve maker/checker and tax approval gates, reject stale or immutable edits and leave source posting disabled");
  const incomeVoucher = { ...voucher, kind: "income", taxMode: "none", taxAccountIds: [], withholdingPaise: 0, withholdingAccountId: "", withholdingNote: "", items: [{ accountId: income, description: "Synthetic receipt", amountPaise: 20000, rateBps: 0 }] };
  const receipt = await request("/api/staff/accounting/vouchers", { action: "save", voucher: incomeVoucher, periodId: period.id, entryDate: "2026-07-02", narration: "=Synthetic safe text" });
  await request("/api/staff/accounting", { action: "journal.submit", id: receipt.id, version: 1 }); await request("/api/staff/accounting", { action: "journal.approve", id: receipt.id, version: 2 }, 1); await request("/api/staff/accounting", { action: "journal.post", id: receipt.id, version: 3 }, 1);
  const report = await request(`/api/staff/accounting/reports?mode=statement&accountId=${bank}&from=2026-07-02&to=2026-07-02`);
  assert.equal(report.balances[0].opening_paise, "-31800"); assert.equal(report.rows[0].running_paise, "-11800");
  const daybook = await request("/api/staff/accounting/reports?mode=daybook&status=posted"); assert.equal(daybook.rows.length, 2);
  await request("/api/staff/accounting/reports?from=2026-02-30", undefined, 0, 400);
  const exportResponse = await fetch(base + "/api/staff/accounting/reports?mode=balances&format=xlsx&q=venue", { headers: { cookie: "better-auth.session_token=" + cookies[0] } }); assert.equal(exportResponse.status, 200);
  const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(await exportResponse.arrayBuffer());
  assert.equal(workbook.worksheets[0].getCell("A1").text, "Tollygunge Professional Association"); assert.equal(workbook.worksheets[0].rowCount, 6); assert.equal(workbook.worksheets[0].getCell("I6").value, 100);
  pass("Posted ledger opening/movement/closing balances, account running balance, date filters, daybook separation and filtered INR Excel export reconcile");
  const manualLines=[{accountId:expense,debitPaise:500,creditPaise:0,memo:"Manual regression"},{accountId:bank,debitPaise:0,creditPaise:500,memo:"Manual regression"}];
  const manual=await request("/api/staff/accounting",{action:"journal.create",periodId:period.id,entryDate:"2026-07-03",narration:"Synthetic existing manual flow",lines:manualLines});
  await request("/api/staff/accounting",{action:"journal.update",id:manual.id,version:1,entryDate:"2026-07-03",narration:"Synthetic revised manual flow",lines:manualLines});
  await request("/api/staff/accounting",{action:"journal.submit",id:manual.id,version:2});
  await request("/api/staff/accounting",{action:"journal.approve",id:manual.id,version:3},0,403);
  await request("/api/staff/accounting",{action:"journal.approve",id:manual.id,version:3},1);
  await request("/api/staff/accounting",{action:"journal.post",id:manual.id,version:4},1);
  const reversal=await request("/api/staff/accounting",{action:"journal.reverse",id:manual.id,version:5,periodId:period.id,entryDate:"2026-07-03",narration:"Synthetic reversal regression"});
  await request("/api/staff/accounting",{action:"journal.submit",id:reversal.id,version:1});
  await request("/api/staff/accounting",{action:"journal.approve",id:reversal.id,version:2},1);
  await request("/api/staff/accounting",{action:"journal.post",id:reversal.id,version:3},1);
  const afterManual=await request("/api/staff/accounting/reports");
  assert.equal(afterManual.balances.find((row:{id:string})=>row.id===expense).closing_paise,"10000");
  pass("Existing manual journal creation/revision, independent review, posting and linked reversal still work alongside vouchers");
  const accountingData = await request("/api/staff/accounting"); assert.equal(accountingData.permissions.prepare, true);
  if (process.argv.includes("--browser")) {
    browser = await chromium.launch({ headless: true }); const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
    await context.addCookies([{ name: "better-auth.session_token", value: cookies[0], url: base }]); const page = await context.newPage();
    page.setDefaultTimeout(20000); const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
    await page.goto(base + "/admin/workspaces/payments"); await page.getByText("Website finance records · unassigned to books", {exact:true}).click(); await page.getByRole("tab", { name: "Accounting", exact: true }).click();
    const builder = page.getByRole("region", { name: "Voucher preparation", exact: true });
    await builder.getByLabel("Accounting period", { exact: true }).selectOption(period.id); await builder.getByLabel("Voucher date", { exact: true }).fill("2026-07-03");
    await builder.getByLabel("Counterparty / cash / bank ledger", { exact: true }).selectOption(bank); await builder.getByLabel("Ledger 1", { exact: true }).selectOption(expense);
    await builder.getByLabel("Description 1", { exact: true }).fill("Browser prepared expense"); await builder.getByLabel("Amount ₹ 1", { exact: true }).fill("123.45"); await builder.getByLabel("Narration", { exact: true }).fill("Synthetic browser voucher");
    await page.getByRole("tab", { name: "Overview", exact: true }).click(); const discard = page.getByRole("alertdialog", { name: "Discard unsaved changes?" }); await expect(discard).toBeVisible(); await discard.getByRole("button", { name: "Keep editing" }).click();
    await builder.getByRole("button", { name: "Preview account entries" }).click(); await expect(builder.getByRole("region", { name: "Voucher account preview" })).toContainText("₹123.45");
    await builder.getByRole("button", { name: "Save draft voucher" }).click(); await expect(page.getByRole("status").filter({ hasText: "Draft voucher saved" })).toBeVisible();
    const reports = page.getByRole("region", { name: "Ledger and daybook review" }); await reports.getByRole("button", { name: "Daybook", exact: true }).click();
    await reports.getByLabel("Voucher status", { exact: true }).selectOption("all"); await reports.getByRole("button", { name: "Apply report filters" }).click(); await expect(reports).toContainText("Synthetic browser voucher");
    const groups = page.getByRole("region", { name: "Ledger groups and purposes" }); await groups.getByLabel("Group name", { exact: true }).fill("Browser configured group"); await groups.getByRole("button", { name: "Save ledger group", exact: true }).click(); await expect(groups.getByRole("status")).toHaveText("Ledger group saved.");
    await groups.getByRole("button", {name:"Edit Browser configured group",exact:true}).click();
    await groups.getByLabel("Group name", {exact:true}).fill("Browser revised group");
    await groups.getByRole("button", {name:"Save ledger group",exact:true}).click();
    await expect(groups.getByRole("button", {name:"Edit Browser revised group",exact:true})).toBeVisible();
    const browserGroup=(await request("/api/staff/accounting/groups")).groups.find((row:{name:string})=>row.name==="Browser revised group");
    await groups.getByLabel("Ledger account", {exact:true}).selectOption(printing);
    await groups.getByRole("combobox", {name:"Account group",exact:true}).selectOption(browserGroup.id);
    await groups.getByLabel("Purpose / reporting label", {exact:true}).fill("Browser classified printing");
    await groups.getByRole("button", {name:"Save account classification",exact:true}).click();
    await expect(groups.getByRole("status")).toContainText("Account group and purpose saved");
    let browserJournal=page.locator("article").filter({hasText:"Synthetic browser voucher"});
    await browserJournal.getByRole("button",{name:"Revise voucher",exact:true}).click();
    await expect(builder.getByRole("heading",{name:"Revise voucher",exact:true})).toBeVisible();
    await builder.getByLabel("Amount ₹ 1",{exact:true}).fill("234.56");
    await builder.getByRole("button",{name:"Preview account entries"}).click();
    await expect(builder.getByRole("region",{name:"Voucher account preview"})).toContainText("₹234.56");
    await builder.getByRole("button",{name:"Save draft voucher"}).click();
    browserJournal=page.locator("article").filter({hasText:"Synthetic browser voucher"});await expect(browserJournal).toContainText("₹234.56");
    await reports.getByRole("button",{name:"Apply report filters"}).click();await expect(reports).toContainText("₹234.56");
    const downloadPromise=page.waitForEvent("download");await reports.getByRole("button",{name:"Download this report as Excel"}).click();
    const download=await downloadPromise;assert.match(download.suggestedFilename(),/^TPA-daybook-.*\.xlsx$/);await download.saveAs(output+"/browser-daybook.xlsx");assert.equal(await download.failure(),null);
    await page.reload();await page.getByText("Website finance records · unassigned to books", {exact:true}).click();await page.getByRole("tab",{name:"Accounting",exact:true}).click();
    await expect(groups.getByRole("button",{name:"Edit Browser revised group",exact:true})).toBeVisible();
    await groups.getByLabel("Ledger account",{exact:true}).selectOption(printing);await expect(groups.getByLabel("Purpose / reporting label",{exact:true})).toHaveValue("Browser classified printing");
    await page.screenshot({ path: output + "/ledger-desktop.png", fullPage: true }); await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await page.screenshot({ path: output + "/ledger-phone.png", fullPage: true });
    assert.deepEqual(errors, []); pass("Real browser creates and revises vouchers, protects unsaved data, filters/downloads daybook, edits groups/classifications with reload persistence and fits desktop/phone without runtime errors");
  }
  await writeFile(output + "/ledger-acceptance.json", JSON.stringify({ database: name, passed: evidence, syntheticOnly: true }, null, 2));
} catch (error) {
  if (browser) for (const context of browser.contexts()) for (const page of context.pages()) { await page.screenshot({path:output+"/failure.png",fullPage:true}).catch(()=>{}); await writeFile(output+"/failure.txt",page.url()+"\n"+await page.locator("body").innerText()).catch(()=>{}); }
  throw error;
} finally {
  if (browser) await browser.close(); if (server) { server.kill(); await new Promise(resolve => setTimeout(resolve, 1000)); }
  await db.end(); await root.query("DROP DATABASE IF EXISTS " + q(name) + " WITH (FORCE)");
  for (const role of roles) await root.query("DROP ROLE IF EXISTS " + q(role)); await root.end();
}
