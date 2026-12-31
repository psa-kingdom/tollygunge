import {financeReferenceFlowsAcceptance} from "./test-finance-reference-flows.mts";
import { financeAutomaticTdsAcceptance } from "./test-finance-automatic-tds.mts";
import { financeOpeningAcceptance } from "./test-finance-openings.mts";
import { financeGstAcceptance } from "./test-finance-gst.mts";
import { financeRedesignAcceptance } from "./test-finance-redesign.mts";
import { switchLedgerBook } from "./test-finance-ui.mts";
import { databaseOptions } from "../src/lib/database-options.ts";
import { financeTransactionAcceptance } from "./test-finance-transactions.mts";
import { financeDashboardAcceptance } from "./test-finance-dashboard.mts";
import { integratedAcceptance } from "./test-ledger-integration.mts";
import {
  migrateFinanceDatabase,
  grantFinanceDatabase,
} from "./finance-schema.mjs";
import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHmac } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { openSync, closeSync, existsSync } from "node:fs";
import { Pool } from "pg";

import { chromium, expect } from "@playwright/test";
import { syntheticEnvironment } from "./launch-test-safety.mjs";
import {
  tablePermissions,
  columnPermissions,
  sequencePermissions,
  quoteIdentifier as q,
  quoteObject as qo,
} from "./security/database-permissions.mjs";

const hosted = process.argv.includes("--hosted-rehearsal");
const liveReview = process.argv.includes("--live-review");
const reviewPreview = process.argv.includes("--review-preview");
assert.ok(
  !reviewPreview || !hosted,
  "A persistent review preview must stay local",
);
assert.ok(
  !liveReview || !hosted,
  "Visible review is restricted to disposable local QA",
);
const hostedConfig = hosted
  ? JSON.parse(
      await readFile(".local/ledger-release/hosted-qa.private.json", "utf8"),
    )
  : null;
if (hosted) {
  assert.equal(hostedConfig.projectId, "1f2b5099-790f-48c3-96e9-e62b142157fb");
  assert.equal(
    hostedConfig.environmentId,
    "d86e083a-15a7-4352-9c6a-bffee4e8f33d",
  );
  assert.equal(hostedConfig.DATABASE_SSL, "true");
}
const maintenance = new URL(
  hosted ? hostedConfig.DATABASE_URL : process.env.DATABASE_URL || "",
);
assert.ok(["postgres:", "postgresql:"].includes(maintenance.protocol));
if (!hosted) {
  assert.equal(maintenance.hostname, "127.0.0.1");
  assert.ok(["55439", "55479"].includes(maintenance.port));
} else {
  assert.equal(maintenance.hostname, hostedConfig.proxyHost);
  assert.equal(maintenance.port, hostedConfig.proxyPort);
}
assert.equal(maintenance.pathname, "/postgres");
assert.ok(["tpa_qa", "postgres"].includes(maintenance.username));
assert.ok(!maintenance.search && !maintenance.hash);
const poolConfig = (connectionString: string) =>
  hosted
    ? {
        ...databaseOptions({ ...hostedConfig, DATABASE_URL: connectionString }),
        max: 2,
      }
    : { connectionString, ssl: false, max: 2 };
const root = new Pool(poolConfig(maintenance.href));
const name = "tpa_acceptance_books_" + randomUUID().replaceAll("-", ""),
  url = new URL(maintenance);
url.pathname = "/" + name;
const db = new Pool(poolConfig(url.href)),
  port = process.env.TPA_LEDGER_QA_PORT || "3197",
  base = "http://127.0.0.1:" + port;
assert.ok(["3197", "3198", "3199"].includes(port));
const output = reviewPreview
  ? `.local/finance-preview/run-${Date.now()}`
  : process.argv.includes("--slice-two")
    ? `.local/finance-slice-2/run-${Date.now()}`
    : process.argv.includes("--dashboard")
      ? `.local/finance-slice-1/run-${Date.now()}`
      : liveReview
        ? `.local/ledger-release/live-${Date.now()}`
        : `.local/ledger-release/${hosted ? "hosted-" : ""}pass-${process.argv.includes("--second-pass") ? 2 : 1}`;
await mkdir(output, { recursive: true });
console.log("EVIDENCE " + output);
const env = await syntheticEnvironment(process.env, process.cwd());
Object.assign(env, {
  DATABASE_URL: url.href,
  TPA_DATABASE_NAME: name,
  BETTER_AUTH_URL: base,
  TPA_DEPLOYMENT_ENV: "local",
});
if (hosted)
  Object.assign(env, {
    DATABASE_SSL: "true",
    DATABASE_CA_PEM: hostedConfig.DATABASE_CA_PEM,
    DATABASE_TLS_SERVERNAME: hostedConfig.DATABASE_TLS_SERVERNAME,
    DATABASE_CA_FILE: hostedConfig.DATABASE_CA_FILE || "",
  });
if (process.env.TPA_NEXT_DIST_DIR) {
  assert.match(process.env.TPA_NEXT_DIST_DIR, /^\.next-finance-[a-z0-9-]+$/);
  env.TPA_NEXT_DIST_DIR = process.env.TPA_NEXT_DIST_DIR;
}
const financePools: Record<string, { pool: Pool; name: string; role: string }> =
  {};
const evidence: string[] = [],
  cookies: string[] = [],
  users: string[] = [],
  roles: string[] = [],
  rolePasswords: string[] = [];
let server: ReturnType<typeof spawn> | undefined,
  browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const pass = (message: string) => {
  evidence.push(message);
  console.log("PASS " + message);
};
try {
  await root.query("CREATE DATABASE " + q(name));
  for (const file of (await readdir("migrations"))
    .filter((file) => file.endsWith(".sql"))
    .sort())
    await db.query(await readFile("migrations/" + file, "utf8"));
  // Same reviewed grants as the production-role rehearsal, scoped to this owned disposable DB.
  // The extra native-QA port never changes the security runner's existing 55439 guard.
  for (const kind of ["web", "email", "import"] as const) {
    const role = "ledgerqa_" + randomBytes(8).toString("hex");
    roles.push(role);
    const password = randomBytes(24).toString("hex");
    rolePasswords.push(password);
    await root.query(
      `CREATE ROLE ${q(role)} LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT`,
    );
    await db.query(`GRANT CONNECT ON DATABASE ${q(name)} TO ${q(role)}`);
    await db.query(`GRANT USAGE ON SCHEMA public,tpa TO ${q(role)}`);
    for (const [table, verbs] of Object.entries(tablePermissions[kind]))
      await db.query(
        `GRANT ${verbs.join(",")} ON TABLE ${qo(table)} TO ${q(role)}`,
      );
    for (const sequence of sequencePermissions[kind])
      await db.query(`GRANT USAGE ON SEQUENCE ${qo(sequence)} TO ${q(role)}`);
    for (const [table, verbs] of Object.entries(columnPermissions[kind]))
      for (const [verb, columns] of Object.entries(verbs))
        await db.query(
          `GRANT ${verb} (${columns.map(q).join(",")}) ON ${qo(table)} TO ${q(role)}`,
        );
    for (const table of [
      "ledger_groups",
      "ledger_account_profiles",
      "accounting_voucher_details",
      "finance_ownership_requests",
      "finance_ownership_history",
      "finance_source_transfers",
    ]) {
      const privilege = (
        await db.query(
          "SELECT has_table_privilege($1,$2,'SELECT') AS readable,has_table_privilege($1,$2,'DELETE') AS deletable",
          [role, "tpa." + table],
        )
      ).rows[0];
      assert.equal(privilege.readable, kind === "web");
      assert.equal(privilege.deletable, false);
    }
  }
  const webUrl = new URL(url);
  webUrl.username = roles[0];
  webUrl.password = rolePasswords[0];
  env.DATABASE_URL = webUrl.href;
  for (const book of ["association", "study-circle"]) {
    const financeName =
      "tpa_fin_" +
      randomUUID().replaceAll("-", "").slice(0, 20) +
      "_" +
      book.replace("-", "_");
    await root.query("CREATE DATABASE " + q(financeName));
    const ownerUrl = new URL(maintenance);
    ownerUrl.pathname = "/" + financeName;
    const pool = new Pool(poolConfig(ownerUrl.href));
    const role = "financeqa_" + randomBytes(8).toString("hex"),
      password = randomBytes(24).toString("hex");
    roles.push(role);
    financePools[book] = { pool, name: financeName, role };
    await migrateFinanceDatabase(pool, book);
    await root.query(
      `CREATE ROLE ${q(role)} LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT`,
    );
    await pool.query(
      "REVOKE ALL ON DATABASE " + q(financeName) + " FROM PUBLIC",
    );
    await pool.query("REVOKE ALL ON SCHEMA public FROM PUBLIC");
    await pool.query(
      "GRANT CONNECT ON DATABASE " + q(financeName) + " TO " + q(role),
    );
    await grantFinanceDatabase(pool, role);
    const financeURL = new URL(ownerUrl);
    financeURL.username = role;
    financeURL.password = password;
    env[
      book === "association"
        ? "FINANCE_ASSOCIATION_DATABASE_URL"
        : "FINANCE_STUDY_CIRCLE_DATABASE_URL"
    ] = financeURL.href;
    for (const sibling of [roles[0], roles[1], roles[2]])
      assert.equal(
        (
          await pool.query(
            "SELECT has_database_privilege($1,$2,'CONNECT') AS allowed",
            [sibling, financeName],
          )
        ).rows[0].allowed,
        false,
      );
  }
  for (const [book, stored] of Object.entries(financePools)) {
    const sibling =
      financePools[book === "association" ? "study-circle" : "association"];
    assert.equal(
      (
        await stored.pool.query(
          "SELECT has_database_privilege($1,$2,'CONNECT') AS allowed",
          [sibling.role, stored.name],
        )
      ).rows[0].allowed,
      false,
    );
    await assert.rejects(
      migrateFinanceDatabase(
        stored.pool,
        book === "association" ? "study-circle" : "association",
      ),
    );
  }
  env.FINANCE_DATABASES_REQUIRED = "true";
  for (const [index, role] of [
    "super_administrator",
    "finance_approver",
    "finance_operator",
    "",
    "finance_approver",
  ].entries()) {
    const actor = randomUUID(),
      token = randomBytes(24).toString("hex");
    users.push(actor);
    await db.query(
      'INSERT INTO public."user"(id,name,email,"emailVerified") VALUES($1,$2,$3,true)',
      [
        actor,
        "Synthetic ledger actor " + index,
        `ledger-${index}@example.invalid`,
      ],
    );
    if (role)
      await db.query(
        "INSERT INTO tpa.staff_roles(user_id,role) VALUES($1,$2)",
        [actor, role],
      );
    await db.query(
      'INSERT INTO public."session"(id,token,"userId","expiresAt","updatedAt") VALUES($1,$2,$3,now()+interval \'2 hours\',now())',
      [randomUUID(), token, actor],
    );
    cookies.push(
      encodeURIComponent(
        token +
          "." +
          createHmac("sha256", env.BETTER_AUTH_SECRET!)
            .update(token)
            .digest("base64"),
      ),
    );
  }
  const log = openSync(output + "/ledger-server.log", "w");
  server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      port,
    ],
    { env, stdio: ["ignore", log, log], windowsHide: true },
  );
  closeSync(log);
  let ready = false;
  for (let i = 0; i < 90; i++) {
    if (server.exitCode !== null) throw Error("Synthetic server exited");
    try {
      if ((await fetch(base + "/api/health")).ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.ok(ready);
  async function request(path: string, body?: object, actor = 0, status = 200) {
    const response = await fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: {
        cookie: "better-auth.session_token=" + cookies[actor],
        origin: base,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const result = await response.json();
    assert.equal(response.status, status, `${path}: ${JSON.stringify(result)}`);
    return result;
  }

  const path = "/api/staff/ledger/configuration?book=association";
  for (const part of [
    "overview",
    "accounts",
    "account-revisions",
    "vouchers",
    "reports",
    "imports",
    "periods",
    "sources",
    "documents",
    "transaction-imports",
  ]) {
    assert.equal(
      (await fetch(base + "/api/staff/ledger/" + part + "?book=association"))
        .status,
      401,
    );
    await request(
      "/api/staff/ledger/" + part + "?book=association",
      undefined,
      3,
      403,
    );
    await request("/api/staff/ledger/" + part, undefined, 0, 400);
  }
  assert.equal((await fetch(base + path)).status, 401);
  await request("/api/staff/ledger/configuration", undefined, 0, 400);
  await request(
    "/api/staff/ledger/configuration?book=invalid",
    undefined,
    0,
    400,
  );
  for (const book of ["association", "study-circle"]) {
    const empty = await request(`/api/staff/ledger/overview?book=${book}`);
    assert.equal(empty.book, book);
    assert.equal(empty.totals.incomePaise, "0");
    assert.ok(empty.readiness.every((r: { complete: boolean }) => !r.complete));
  }
  await request(
    "/api/staff/ledger/overview?book=association&from=2026-12-31&to=2026-01-01",
    undefined,
    0,
    400,
  );
  await request(
    "/api/staff/ledger/overview?book=association&from=2026-02-30",
    undefined,
    0,
    400,
  );
  pass(
    "Overview rejects missing book, unauthorized roles and invalid dates; empty books have no invented readiness or balances",
  );
  const before = (await request("/api/staff/finance/setup")).sections;
  assert.equal(before.length, 12);
  for (const book of ["association", "study-circle"]) {
    const route = "/api/staff/ledger/configuration?book=" + book;
    assert.equal((await request(route)).configurations.length, 0);
    await request(
      route,
      {
        action: "save",
        version: 0,
        kind: "company",
        effectiveFrom: "2026-12-27",
        payload: { name: "Synthetic " + book },
      },
      2,
      403,
    );
    const created = await request(route, {
      action: "save",
      version: 0,
      kind: "company",
      effectiveFrom: "2026-12-27",
      payload: { name: "Synthetic " + book },
    });
    const other =
      "/api/staff/ledger/configuration?book=" +
      (book === "association" ? "study-circle" : "association");
    await request(
      other,
      { action: "submit", id: created.id, version: 1 },
      0,
      404,
    );
    await request(route, { action: "submit", id: created.id, version: 1 });
    await request(
      route,
      { action: "approve", id: created.id, version: 2 },
      0,
      403,
    );
    await request(
      route,
      {
        action: "return",
        id: created.id,
        version: 2,
        reason: "Clarify entity registration",
      },
      1,
    );
    await request(route, {
      action: "save",
      id: created.id,
      version: 3,
      effectiveFrom: "2026-12-27",
      payload: {
        name: "Synthetic " + book,
        registrationType: "Other",
        registrationNumber: "TEST-" + book,
      },
    });
    await request(route, { action: "submit", id: created.id, version: 4 });
    await request(route, { action: "approve", id: created.id, version: 5 }, 1);
    await request(
      route,
      { action: "approve", id: created.id, version: 5 },
      1,
      409,
    );
    await request(
      route,
      {
        action: "save",
        id: created.id,
        version: 6,
        effectiveFrom: "2026-12-27",
        payload: { name: "Tampered" },
      },
      0,
      403,
    );
    const view = await request(route);
    assert.equal(view.configurations.length, 1);
    assert.equal(view.configurations[0].status, "approved");
    assert.equal(view.history.length, 6);
    assert.equal(view.configurations[0].book_id, book);
    const later = await request(route, {
      action: "save",
      version: 0,
      kind: "company",
      effectiveFrom: "2027-01-01",
      payload: { name: "Future " + book },
    });
    await request(route, { action: "submit", id: later.id, version: 1 });
    await request(route, { action: "approve", id: later.id, version: 2 }, 1);
  }
  assert.deepEqual(
    (await request("/api/staff/finance/setup")).sections,
    before,
  );
  assert.equal((await request("/api/staff/accounting")).accounts.length, 0);
  pass(
    "Both books persist independently; missing/forged context, cross-book IDs, self-review, stale edits and approved overwrites rejected; dated replacement and complete review history persist; existing global setup untouched",
  );
  const guardedConfiguration = (await request(path)).configurations[0];
  const guardClient = await financePools.association.pool.connect();
  try {
    await guardClient.query("BEGIN");
    async function rejected(sql, values = []) {
      await guardClient.query("SAVEPOINT expected_failure");
      let caught = false;
      try {
        await guardClient.query(sql, values);
      } catch {
        caught = true;
      }
      await guardClient.query("ROLLBACK TO SAVEPOINT expected_failure");
      assert.ok(caught);
    }
    await rejected(
      "UPDATE tpa.finance_book_configuration SET book_id=$2,version=version+1 WHERE id=$1",
      [guardedConfiguration.id, "study-circle"],
    );
    await rejected("DELETE FROM tpa.finance_book_configuration WHERE id=$1", [
      guardedConfiguration.id,
    ]);
    await rejected(
      "DELETE FROM tpa.finance_book_configuration_history WHERE configuration_id=$1",
      [guardedConfiguration.id],
    );
    await rejected(
      "INSERT INTO tpa.finance_book_configuration_history(book_id,configuration_id,version,action,actor_id,payload) VALUES($1,$2,999,'saved',$3,'{}')",
      ["study-circle", guardedConfiguration.id, users[0]],
    );
    await guardClient.query("ROLLBACK");
  } finally {
    guardClient.release();
  }
  pass(
    "Database constraints independently reject cross-book history, changed ownership, final-state edits and history deletion",
  );

  const fixtures: Record<
    string,
    { bank: string; expense: string; income: string }
  > = {};
  async function config(
    book: string,
    kind: string,
    payload: object,
    date = "2026-12-27",
  ) {
    const route = "/api/staff/ledger/configuration?book=" + book;
    const saved = await request(route, {
      action: "save",
      version: 0,
      kind,
      effectiveFrom: date,
      payload,
    });
    await request(route, { action: "submit", id: saved.id, version: 1 });
    await request(route, { action: "approve", id: saved.id, version: 2 }, 1);
    return saved;
  }
  for (const book of ["association", "study-circle"]) {
    const route = "/api/staff/ledger/accounts?book=" + book;
    const ids: Record<string, string> = {};
    for (const [code, name, kind, key] of [
      ["100", "Synthetic bank", "asset", "bank"],
      ["500", "Synthetic venue", "expense", "expense"],
      ["400", "Synthetic income", "income", "income"],
    ]) {
      const saved = await request(route, {
        action: "save",
        version: 0,
        code,
        name,
        class: kind,
        groupName: "Synthetic",
        tags: [key === "bank" ? "settlement" : "venue"],
        details: {},
      });
      await request(route, { action: "submit", id: saved.id, version: 1 });
      await request(
        route,
        { action: "approve", id: saved.id, version: 2 },
        0,
        403,
      );
      await request(route, { action: "approve", id: saved.id, version: 2 }, 1);
      ids[key] = saved.id;
    }
    fixtures[book] = ids as { bank: string; expense: string; income: string };
    const series = {
      prefix: "EXP",
      category: "REN",
      pattern: "{prefix}/{category}/{date}/{sequence}",
      width: 4,
      start: 1,
      reset: "year",
      yearStartMonth: 4,
    };
    await config(book, "numbering", {
      expense: series,
      income: { ...series, prefix: "INC" },
      journal: { ...series, prefix: "JV" },
    });
  }
  for (const selected of ["association", "study-circle"]) {
    const periodPath = "/api/staff/ledger/periods?book=" + selected;
    const period = await request(periodPath, {
      action: "create",
      code: "SYNTHETIC-2026-2027",
      startsOn: "2026-01-01",
      endsOn: "2027-12-31",
    });
    await request(periodPath, { action: "submit", id: period.id, version: 1 });
    await request(
      periodPath,
      { action: "approve", id: period.id, version: 2 },
      0,
      403,
    );
    await request(
      periodPath,
      { action: "approve", id: period.id, version: 2 },
      1,
    );
  }
  const book = "association",
    route = "/api/staff/ledger/vouchers?book=" + book,
    ids = fixtures[book];
  const voucher = {
    kind: "expense",
    counterAccountId: ids.bank,
    reference: "",
    taxMode: "none",
    inclusive: false,
    recoverable: false,
    taxAccountIds: [],
    withholdingPaise: 0,
    withholdingAccountId: "",
    withholdingNote: "",
    rounding: "none",
    roundingAccountId: "",
    documentIds: [],
    items: [
      {
        accountId: ids.expense,
        description: "Synthetic rent",
        amountPaise: 10000,
        rateBps: 0,
      },
    ],
  };
  const body = {
    version: 0,
    voucher,
    entryDate: "2026-12-27",
    narration: "Synthetic rent, no external invoice",
  };
  await request(
    route,
    {
      action: "preview",
      ...body,
      voucher: { ...voucher, counterAccountId: fixtures["study-circle"].bank },
    },
    0,
    400,
  );
  const saved = await request(route, { action: "save", ...body });
  await assert.rejects(
    financePools.association.pool.query(
      "INSERT INTO tpa.finance_book_voucher_lines(book_id,voucher_id,line_number,account_id,debit_paise,credit_paise) VALUES($1,$2,999,$3,1,0)",
      [book, saved.id, fixtures["study-circle"].bank],
    ),
  );
  await request(
    "/api/staff/ledger/vouchers?book=study-circle",
    { action: "submit", id: saved.id, version: 1 },
    0,
    404,
  );
  await request(route, { action: "submit", id: saved.id, version: 1 });
  let view = await request(route);
  assert.equal(
    view.vouchers.find((row: { id: string }) => row.id === saved.id).number,
    "EXP/REN/2026-12-27/0001",
  );
  await request(route, { action: "approve", id: saved.id, version: 2 }, 0, 403);
  await request(
    route,
    { action: "return", id: saved.id, version: 2, reason: "Clarify the item" },
    1,
  );
  await request(route, { action: "save", ...body, id: saved.id, version: 3 });
  await request(route, { action: "submit", id: saved.id, version: 4 });
  await request(route, { action: "approve", id: saved.id, version: 5 }, 1);
  let report = await request(
    "/api/staff/ledger/reports?book=association&from=2026-12-01&to=2026-12-31",
  );
  assert.equal(report.totals.expensePaise, "0");
  await request(route, { action: "post", id: saved.id, version: 6 }, 1);
  report = await request(
    "/api/staff/ledger/reports?book=association&from=2026-12-01&to=2026-12-31",
  );
  assert.equal(report.totals.expensePaise, "10000");
  assert.equal(report.totals.assetsPaise, "-10000");
  assert.equal(
    (await request("/api/staff/ledger/reports?book=study-circle")).totals
      .expensePaise,
    "0",
  );
  await request(
    route,
    { action: "save", ...body, id: saved.id, version: 7 },
    0,
    403,
  );
  const reversal = await request(route, {
    action: "reverse",
    id: saved.id,
    version: 7,
    entryDate: "2026-12-28",
    reason: "Synthetic correction",
  });
  await request(
    route,
    {
      action: "reverse",
      id: saved.id,
      version: 7,
      entryDate: "2026-12-28",
      reason: "Duplicate correction",
    },
    0,
    409,
  );
  await request(route, { action: "submit", id: reversal.id, version: 1 });
  await request(route, { action: "approve", id: reversal.id, version: 2 }, 1);
  await request(route, { action: "post", id: reversal.id, version: 3 }, 1);
  const corrected = await request(
    "/api/staff/ledger/reports?book=association&from=2026-12-01&to=2026-12-31",
  );
  assert.equal(corrected.totals.expensePaise, "0");
  assert.equal(corrected.totals.assetsPaise, "0");
  pass(
    "A linked independently reviewed reversal exactly cancels the posted movement and duplicate reversal preparation fails",
  );
  const a = await request(route, { action: "save", ...body }),
    b = await request(route, { action: "save", ...body });
  await Promise.all([
    request(route, { action: "submit", id: a.id, version: 1 }),
    request(route, { action: "submit", id: b.id, version: 1 }),
  ]);
  view = await request(route);
  const numbers = view.vouchers
    .filter((row: { id: string }) => [a.id, b.id].includes(row.id))
    .map((row: { number: string }) => row.number);
  assert.equal(new Set(numbers).size, 2);
  assert.ok(numbers.every((number: string) => /000[23]$/.test(number)));
  await config(book, "tds", {
    enabled: false,
    sections: [],
    gstApplicable: true,
    cgstRateBps: 900,
    sgstRateBps: 900,
    igstRateBps: 1800,
  });
  await config(
    book,
    "tds",
    {
      enabled: false,
      sections: [],
      gstApplicable: true,
      cgstRateBps: 1000,
      sgstRateBps: 1000,
      igstRateBps: 2000,
    },
    "2027-01-01",
  );
  const taxed = {
    ...voucher,
    taxMode: "split",
    items: [{ ...voucher.items[0], rateBps: 1800 }],
  };
  const old = await request(route, {
    action: "preview",
    ...body,
    voucher: taxed,
  });
  assert.equal(old.result.totalPaise, 11800);
  assert.equal(old.policy.effectiveFrom, "2026-12-27");
  await request(
    route,
    { action: "preview", ...body, entryDate: "2027-01-01", voucher: taxed },
    0,
    400,
  );
  const current = await request(route, {
    action: "preview",
    ...body,
    entryDate: "2027-01-01",
    voucher: { ...taxed, items: [{ ...voucher.items[0], rateBps: 2000 }] },
  });
  assert.equal(current.result.totalPaise, 12000);
  assert.equal(current.policy.effectiveFrom, "2027-01-01");
  pass(
    "Master review, cross-book account rejection, optional references, immutable posting, returned edits, Daybook pending, exact reports, concurrent date/category numbering and effective-rate boundaries reconcile",
  );
  // A policy can be approved after a voucher's review; it must not strand the pending posting.
  const rateDraft = await request(route, {
    action: "save",
    ...body,
    entryDate: "2026-12-29",
    voucher: taxed,
  });
  const firstRateNumber = await request(route, {
    action: "submit",
    id: rateDraft.id,
    version: 1,
  });
  await request(route, { action: "approve", id: rateDraft.id, version: 2 }, 1);
  await config(
    book,
    "tds",
    {
      enabled: false,
      sections: [],
      gstApplicable: true,
      cgstRateBps: 950,
      sgstRateBps: 950,
      igstRateBps: 1900,
    },
    "2026-12-28",
  );
  await request(
    route,
    { action: "post", id: rateDraft.id, version: 3 },
    1,
    409,
  );
  await request(
    route,
    {
      action: "return",
      id: rateDraft.id,
      version: 3,
      reason: "Reviewed policy changed before posting",
    },
    1,
  );
  await request(route, {
    action: "save",
    ...body,
    id: rateDraft.id,
    version: 4,
    entryDate: "2026-12-29",
    voucher: { ...taxed, items: [{ ...taxed.items[0], rateBps: 1900 }] },
  });
  const revisedRateNumber = await request(route, {
    action: "submit",
    id: rateDraft.id,
    version: 5,
  });
  assert.equal(revisedRateNumber.number, firstRateNumber.number);
  await request(route, { action: "approve", id: rateDraft.id, version: 6 }, 1);
  await request(route, { action: "post", id: rateDraft.id, version: 7 }, 1);
  pass(
    "Policy changes block stale posting and the independently returned Daybook-pending voucher can be recalculated, reviewed and posted with its original issued number",
  );
  const exported = await fetch(
    base +
      "/api/staff/ledger/reports?book=association&to=2026-12-31&unit=thousands&format=html",
    { headers: { cookie: "better-auth.session_token=" + cookies[0] } },
  );
  assert.equal(exported.status, 200);
  const html = await exported.text();
  assert.ok(html.includes("Synthetic association"));
  assert.ok(html.includes("INR in thousands"));
  const template = await fetch(
    base + "/api/staff/ledger/imports?book=association",
    { headers: { cookie: "better-auth.session_token=" + cookies[0] } },
  );
  assert.equal(template.status, 200);
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await template.arrayBuffer());
  workbook.worksheets[0].addRow([
    "600",
    "Synthetic imported expense",
    "expense",
    "Testing",
    "stationery",
    "Test address",
    "",
    "",
  ]);
  const form = new FormData();
  form.set(
    "file",
    new File(
      [new Uint8Array(await workbook.xlsx.writeBuffer())],
      "masters.xlsx",
    ),
  );
  const uploaded = await fetch(
    base + "/api/staff/ledger/imports?book=association",
    {
      method: "POST",
      headers: {
        cookie: "better-auth.session_token=" + cookies[0],
        origin: base,
      },
      body: form,
    },
  );
  const upload = await uploaded.json();
  assert.equal(uploaded.status, 200, JSON.stringify(upload));
  assert.equal(upload.valid, true);
  await request(
    "/api/staff/ledger/imports?book=study-circle",
    { action: "commit", id: upload.id },
    0,
    404,
  );
  await request("/api/staff/ledger/imports?book=association", {
    action: "commit",
    id: upload.id,
  });
  assert.equal(
    (
      await request("/api/staff/ledger/imports?book=association", {
        action: "commit",
        id: upload.id,
      })
    ).alreadyCommitted,
    true,
  );
  pass(
    "Company-specific HTML export and workbook template/preview/atomic draft import preserve units and prevent cross-book or duplicate commit",
  );
  await integratedAcceptance({
    request,
    base,
    cookies,
    db,
    financePools,
    users,
    ids,
    voucher,
    pass,
  });
  // Approved masters stay usable while amendments are prepared and independently reviewed.
  const amendPath = "/api/staff/ledger/account-revisions?book=association";
  const originalMaster = (
    await request("/api/staff/ledger/accounts?book=association")
  ).accounts.find(
    (a: { id: string; name: string; code: string; version: number }) =>
      a.id === ids.income,
  );
  const amendmentPayload = {
    name: "Synthetic income revised",
    groupName: "Reviewed group",
    tags: ["annual", "income"],
    active: true,
    details: { address: "Synthetic address" },
  };
  let amendment = await request(amendPath, {
    action: "save",
    version: 0,
    accountId: ids.income,
    payload: amendmentPayload,
  });
  await request(
    "/api/staff/ledger/account-revisions?book=study-circle",
    { action: "submit", id: amendment.id, version: 1 },
    0,
    404,
  );
  const beforeAmendment = (
    await request("/api/staff/ledger/accounts?book=association")
  ).accounts.find(
    (a: { id: string; name: string; code: string; version: number }) =>
      a.id === ids.income,
  );
  assert.equal(beforeAmendment.name, originalMaster.name);
  await request(amendPath, { action: "submit", id: amendment.id, version: 1 });
  await request(
    amendPath,
    { action: "approve", id: amendment.id, version: 2 },
    0,
    403,
  );
  await request(
    amendPath,
    {
      action: "return",
      id: amendment.id,
      version: 2,
      reason: "Synthetic correction",
    },
    1,
  );
  await request(amendPath, {
    action: "save",
    id: amendment.id,
    version: 3,
    payload: amendmentPayload,
  });
  await request(amendPath, { action: "submit", id: amendment.id, version: 4 });
  await request(
    amendPath,
    { action: "approve", id: amendment.id, version: 5 },
    1,
  );
  const afterAmendment = (
    await request("/api/staff/ledger/accounts?book=association")
  ).accounts.find(
    (a: { id: string; name: string; code: string; version: number }) =>
      a.id === ids.income,
  );
  assert.equal(afterAmendment.id, originalMaster.id);
  assert.equal(afterAmendment.code, originalMaster.code);
  assert.equal(afterAmendment.name, amendmentPayload.name);
  assert.equal(afterAmendment.version, originalMaster.version + 1);
  await request(
    amendPath,
    { action: "approve", id: amendment.id, version: 6 },
    1,
    409,
  );
  const searchResult = await request(
    "/api/staff/ledger/accounts?book=association&approved=true&q=annual%20income",
  );
  assert.equal(searchResult.accounts.length, 1);
  assert.equal(searchResult.accounts[0].id, ids.income);
  amendment = await request(amendPath, {
    action: "save",
    version: 0,
    accountId: ids.income,
    payload: { ...amendmentPayload, active: false },
  });
  await request(amendPath, { action: "submit", id: amendment.id, version: 1 });
  await request(
    amendPath,
    { action: "approve", id: amendment.id, version: 2 },
    1,
  );
  assert.equal(
    (
      await request(
        "/api/staff/ledger/accounts?book=association&approved=true&q=annual",
      )
    ).accounts.length,
    0,
  );
  const incomeBody = {
    ...body,
    voucher: {
      ...voucher,
      kind: "income",
      items: [{ ...voucher.items[0], accountId: ids.income }],
    },
  };
  await request(route, { action: "preview", ...incomeBody }, 0, 400);
  const exactMaster = await request(
    "/api/staff/ledger/accounts?book=association&approved=true&id=" + ids.bank,
  );
  assert.equal(exactMaster.accounts.length, 1);
  assert.equal(exactMaster.accounts[0].id, ids.bank);
  assert.equal(
    (
      await request(
        "/api/staff/ledger/accounts?book=study-circle&approved=true&id=" +
          ids.bank,
      )
    ).accounts.length,
    0,
  );
  const categoryDraft = await request(route, {
    action: "save",
    ...body,
    voucher: { ...voucher, category: "TRV" },
  });
  const categorySubmit = await request(route, {
    action: "submit",
    id: categoryDraft.id,
    version: 1,
  });
  assert.equal(categorySubmit.number, "EXP/TRV/2026-12-27/0001");
  const numbered = (await request(route)).vouchers.find(
    (v: {
      id: string;
      numbering_snapshot: {
        series: { category: string };
        effectiveFrom: string;
        approvedAt: string;
      };
    }) => v.id === categoryDraft.id,
  );
  assert.equal(numbered.numbering_snapshot.series.category, "TRV");
  assert.equal(numbered.numbering_snapshot.effectiveFrom, "2026-12-27");
  assert.ok(numbered.numbering_snapshot.approvedAt);
  await config("association", "statements", {
    layout: "association",
    unit: "thousands",
    decimals: 3,
    policies: "Synthetic reviewed policies",
  });
  const preferences = await request(
    "/api/staff/ledger/reports?book=association&to=2026-12-27",
  );
  assert.equal(preferences.unit, "thousands");
  assert.equal(preferences.decimals, 3);
  pass(
    "Reviewed master amendments retain account identity, protect current data until approval, reject self/cross-book review, archive new use and support multi-tag server search; category numbering snapshots and saved report units/precision persist",
  );
  const statementExport = await fetch(
    base +
      "/api/staff/ledger/reports?book=association&from=2026-12-01&to=2026-12-31&account=" +
      ids.bank +
      "&format=xlsx",
    { headers: { cookie: "better-auth.session_token=" + cookies[0] } },
  );
  assert.equal(statementExport.status, 200);
  const statementWorkbook = new ExcelJS.Workbook();
  await statementWorkbook.xlsx.load(await statementExport.arrayBuffer());
  const accountSheet = statementWorkbook.getWorksheet("Account statement");
  assert.ok(accountSheet);
  assert.ok(accountSheet.rowCount >= 5);
  assert.equal(accountSheet.getRow(3).getCell(7).text, "Running balance");
  browser = await chromium.launch({
    headless: !liveReview,
    slowMo: liveReview ? 350 : 0,
  });
  if (!process.argv.includes("--tax-focus")) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      reducedMotion: "reduce",
    });
    await context.addCookies([
      { name: "better-auth.session_token", value: cookies[0], url: base },
    ]);
    const page = await context.newPage();
    async function stage(name: string, current = page) {
      console.log("STAGE " + name);
      await current.evaluate(() => window.scrollTo(0, 0));
      await current.screenshot({
        path: output + "/stage-" + name + ".png",
        fullPage: true,
      });
      if (liveReview) await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(base + "/admin/workspaces/payments");
    await expect(
      page.getByRole("region", { name: "Choose finance books", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Which organization are you working on?", {
        exact: false,
      }),
    ).toBeVisible();
    await stage("01-organization-choice");
    await page
      .getByRole("button", { name: /Tollygunge Professional Association/ })
      .click();
    await expect(
      page.getByText("Association books", { exact: true }),
    ).toBeVisible();
    const nav = page.getByRole("navigation", {
      name: "Ledger modules",
      exact: true,
    });
    await expect(nav.getByRole("button")).toHaveText([
      "Overview",
      "Transactions",
      "Events",
      "Accounts",
      "Reports",
    ]);
    async function openView(current: typeof page, view: string) {
      const back = current.getByRole("button", {
        name: "Back to finance",
        exact: true,
      });
      if (await back.isVisible()) await back.click();
      const main = current.getByRole("navigation", {
        name: "Ledger modules",
        exact: true,
      });
      if (["Vouchers", "Pending", "Daybook", "Import"].includes(view)) {
        await main
          .getByRole("button", { name: "Transactions", exact: true })
          .click();
        const label = {
          Vouchers: "New voucher",
          Pending: "Drafts & review",
          Daybook: "Ready to post",
          Import: "Import",
        }[view]!;
        await current
          .getByRole("navigation", { name: "Transaction views", exact: true })
          .getByRole("button", { name: label, exact: true })
          .click();
      } else if (["Master creation", "Chart of accounts"].includes(view)) {
        await main
          .getByRole("button", { name: "Accounts", exact: true })
          .click();
        if (view === "Master creation")
          await current
            .getByRole("navigation", { name: "Account views" })
            .getByRole("button", { name: "Master creation", exact: true })
            .click();
      } else
        await main.getByRole("button", { name: view, exact: true }).click();
    }
    await expect(
      page.getByRole("region", { name: "Book finance overview", exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: output + "/overview-initial.png",
      fullPage: true,
    });
    await openView(page, "Vouchers");
    await page.screenshot({
      path: output + "/ledger-vouchers.png",
      fullPage: true,
    });
    const preparation = page.getByRole("region", {
      name: "Book voucher preparation",
      exact: true,
    });
    await preparation
      .getByLabel("Voucher date", { exact: true })
      .fill("2026-12-27");
    await preparation
      .getByLabel("Narration", { exact: true })
      .fill("Synthetic browser voucher");
    await preparation
      .getByRole("combobox", {
        name: "Vendor / cash / bank search",
        exact: true,
      })
      .fill("settlement");
    await preparation
      .getByRole("option")
      .filter({ hasText: "Synthetic bank" })
      .click();
    await preparation
      .getByRole("combobox", { name: "Item ledger 1", exact: true })
      .fill("venue");
    await preparation
      .getByRole("option")
      .filter({ hasText: "Synthetic venue" })
      .click();
    await preparation
      .getByLabel("Description 1", { exact: true })
      .fill("Synthetic browser rent");
    await preparation.getByLabel("Amount INR 1", { exact: true }).fill("25");
    await switchLedgerBook(page, "study-circle", false);
    const discard = page.getByRole("dialog", {
      name: "Switch finance account",
    });
    await expect(discard).toBeVisible();
    await discard.getByRole("button", { name: "Keep current account" }).click();
    await preparation
      .getByRole("button", { name: "Preview voucher entries", exact: true })
      .click();
    await expect(
      preparation.getByRole("region", {
        name: "Final voucher review",
        exact: true,
      }),
    ).toContainText("25.00");
    assert.ok(
      await preparation
        .getByRole("region", { name: "Final voucher review", exact: true })
        .locator("table")
        .evaluate(
          (table) =>
            table.getBoundingClientRect().width <=
            table.parentElement!.clientWidth + 1,
        ),
    );
    await stage("02-association-voucher-preview");
    await preparation
      .getByRole("button", { name: "Save voucher draft", exact: true })
      .click();
    await expect(preparation.getByRole("status")).toContainText(
      "Voucher draft saved",
    );
    await openView(page, "Pending");
    await expect(
      page.getByRole("region", { name: "Pending vouchers", exact: true }),
    ).toContainText("Synthetic browser voucher");
    const pendingRegion = page.getByRole("region", {
      name: "Pending vouchers",
      exact: true,
    });
    const browserDraft = pendingRegion
      .locator("article")
      .filter({ hasText: "Synthetic browser voucher" });
    await browserDraft
      .getByRole("button", { name: "Submit voucher", exact: true })
      .click();
    await expect(browserDraft).toContainText("Pending review");
    const reviewContext = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    });
    await reviewContext.addCookies([
      { name: "better-auth.session_token", value: cookies[1], url: base },
    ]);
    const reviewPage = await reviewContext.newPage();
    reviewPage.on("pageerror", (error) => errors.push(error.message));
    await reviewPage.goto(base + "/admin/workspaces/payments");
    await reviewPage
      .getByRole("button", { name: /Tollygunge Professional Association/ })
      .click();
    await openView(reviewPage, "Pending");
    await reviewPage
      .getByRole("region", { name: "Pending vouchers", exact: true })
      .locator("article")
      .filter({ hasText: "Synthetic browser voucher" })
      .getByRole("button", { name: "Approve voucher", exact: true })
      .click();
    await openView(reviewPage, "Daybook");
    const posting = reviewPage
      .getByRole("region", { name: "Daybook", exact: true })
      .locator("article")
      .filter({ hasText: "Synthetic browser voucher" });
    await expect(posting).toContainText("Ready to post");
    await posting
      .getByRole("button", { name: "Post voucher", exact: true })
      .click();
    await reviewPage
      .getByRole("region", { name: "Daybook", exact: true })
      .getByRole("button", { name: "Posted", exact: true })
      .click();
    await expect(posting).toContainText("Posted");
    await stage("03-independent-review-and-posting", reviewPage);
    const postedBrowser = await request(
      "/api/staff/ledger/reports?book=association&from=2026-12-27&to=2026-12-27",
    );
    assert.equal(postedBrowser.totals.expensePaise, "12500");
    await reviewContext.close();
    await openView(page, "Master creation");
    const masterScreen = page.getByRole("region", {
      name: "Master creation",
      exact: true,
    });
    const masterFilter = masterScreen.getByLabel("Find a master", {
      exact: true,
    });
    const filtered = page.waitForResponse(
      (r) =>
        r.url().includes("/api/staff/ledger/accounts?") &&
        r.url().includes("q=venue"),
    );
    await masterFilter.fill("venue");
    await expect(
      masterScreen
        .locator("table")
        .getByRole("row")
        .filter({ hasText: "Synthetic bank" }),
    ).toHaveCount(0);
    await filtered;
    await masterFilter.fill("");
    await expect(
      masterScreen
        .locator("table")
        .getByRole("row")
        .filter({ hasText: "Synthetic bank" }),
    ).toBeVisible();
    const amendments = page.getByRole("region", {
      name: "Reviewed master amendments",
      exact: true,
    });
    await amendments
      .getByLabel("Approved master to amend", { exact: true })
      .selectOption(ids.expense);
    await amendments
      .getByLabel("Proposed name", { exact: true })
      .fill("Synthetic venue browser amendment");
    await amendments
      .getByRole("button", { name: "Save amendment draft", exact: true })
      .click();
    await expect(amendments.getByRole("status")).toContainText("draft saved");
    await amendments
      .locator("article")
      .filter({ hasText: "Synthetic venue browser amendment" })
      .getByRole("button", { name: "Submit amendment", exact: true })
      .click();
    await expect(
      amendments
        .locator("article")
        .filter({ hasText: "Synthetic venue browser amendment" }),
    ).toContainText("submitted");
    await stage("04-master-amendment");
    await openView(page, "Chart of accounts");
    await expect(
      page.getByRole("region", { name: "Chart of accounts", exact: true }),
    ).toContainText("Synthetic bank");
    await stage("04b-chart-of-accounts");
    await page
      .getByRole("button", { name: "Book settings", exact: true })
      .click();
    await expect(
      page.getByRole("region", { name: "Book settings", exact: true }),
    ).toBeVisible();
    await stage("05-company-settings");
    await page
      .getByRole("button", { name: "TDS Configuration", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Add TDS section", exact: true }),
    ).toBeVisible();
    await stage("06-tax-settings");
    await page
      .getByRole("button", { name: "Voucher Numbering", exact: true })
      .click();
    await stage("07-voucher-numbering");
    await page
      .getByRole("button", { name: "Financial Statements", exact: true })
      .click();
    await stage("08-statement-settings");
    await openView(page, "Reports");
    await page
      .getByLabel("Display amounts in", { exact: true })
      .selectOption("crores");
    await expect(
      page.getByRole("region", { name: "Book reports", exact: true }),
    ).toContainText("INR in crores");
    await expect(
      page.getByText("Loading posted ledger reports…", { exact: true }),
    ).not.toBeVisible();
    await expect(
      page
        .getByRole("region", { name: "Book reports", exact: true })
        .locator("table")
        .first(),
    ).toBeVisible();
    await page.screenshot({
      path: output + "/ledger-desktop.png",
      fullPage: true,
    });
    await stage("09-association-reports");
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(
      await page
        .getByRole("region", { name: "Book reports", exact: true })
        .locator("table")
        .first()
        .evaluate(
          (table) =>
            table.getBoundingClientRect().width <=
            table.parentElement!.clientWidth + 1,
        ),
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.screenshot({
      path: output + "/ledger-phone.png",
      fullPage: true,
    });
    await openView(page, "Vouchers");
    await page.getByRole("button", { name: "Documents", exact: true }).click();
    await expect(
      page.getByLabel("Document date", { exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: output + "/ledger-documents.png",
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Website sources", exact: true })
      .click();
    await expect(
      page.getByRole("region", { name: "Sources and ownership", exact: true }),
    ).toContainText("Synthetic owned receipt");
    await page.screenshot({
      path: output + "/ledger-ownership.png",
      fullPage: true,
    });
    await openView(page, "Import");
    await page
      .getByRole("button", {
        name: "Vouchers / opening / prior year",
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("region", {
        name: "Voucher and opening import",
        exact: true,
      }),
    ).toBeVisible();
    await stage("09b-import-preview");
    await page
      .getByRole("button", { name: "Book settings", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Periods & closing", exact: true })
      .click();
    await expect(
      page.getByRole("region", {
        name: "Financial periods and closing",
        exact: true,
      }),
    ).toContainText("SYNTHETIC-2028");
    await page.screenshot({
      path: output + "/ledger-closing.png",
      fullPage: true,
    });
    await switchLedgerBook(page, "association");
    await page
      .getByRole("button", { name: "Back to finance", exact: true })
      .click();
    await page.getByText("Custom dates", { exact: true }).click();
    await page.getByLabel("From", { exact: true }).fill("2026-12-01");
    await page.getByLabel("To", { exact: true }).fill("2026-12-31");
    await switchLedgerBook(page, "study-circle");
    await expect(
      page.getByText("Study Circle books", { exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("From", { exact: true })).toHaveValue("");
    await expect(page.getByLabel("To", { exact: true })).toHaveValue("");
    await openView(page, "Pending");
    await expect(
      page.getByRole("region", { name: "Pending vouchers", exact: true }),
    ).not.toContainText("Synthetic browser voucher");
    await stage("10-study-circle-isolation");
    await financeDashboardAcceptance({
      request,
      browser,
      base,
      db,
      financePools,
      users,
      cookies,
      output,
      pass,
    });
    if (process.argv.includes("--slice-two"))
      await financeTransactionAcceptance({
        request,
        browser,
        base,
        db,
        financePools,
        users,
        cookies,
        output,
        pass,
      });
    if (process.argv.includes("--redesign"))
      await financeRedesignAcceptance({
        request,
        browser,
        base,
        db,
        financePools,
        users,
        cookies,
        output,
        pass,
      });
    if (process.argv.includes("--redesign"))
      await financeGstAcceptance({
        request,
        browser,
        base,
        db,
        financePools,
        users,
        cookies,
        output,
        pass,
      });
    if (process.argv.includes("--redesign"))
      await financeOpeningAcceptance({
        request,
        browser,
        base,
        db,
        financePools,
        users,
        cookies,
        output,
        pass,
      });
    assert.deepEqual(errors, []);
    pass(
      "Real browser enters each book, follows the requested strip, searches tagged masters, protects unsaved edits, previews/saves/persists vouchers, opens settings/reports and fits desktop/phone with no cross-book rows or runtime errors",
    );
  }
  if (process.argv.includes("--redesign"))
    await financeAutomaticTdsAcceptance({
      request,
      browser,
      base,
      db,
      financePools,
      users,
      cookies,
      output,
      pass,
    });

  if(process.argv.includes("--reference-flows"))await financeReferenceFlowsAcceptance({request,browser,base,db,financePools,users,cookies,output,pass});
  await writeFile(
    output + "/acceptance.json",
    JSON.stringify({ passed: evidence, syntheticOnly: true }, null, 2),
  );
  if (reviewPreview) {
    assert.equal(maintenance.hostname, "127.0.0.1");
    assert.match(name, /^tpa_acceptance_books_[a-f0-9]+$/);
    const password = "TpaReview!" + randomBytes(9).toString("base64url");
    const hash = await hashPassword(password);
    const accounts = [];
    for (const [index, role] of [
      [0, "Administrator / preparer"],
      [1, "Reviewer / document verifier"],
      [2, "Finance operator"],
      [4, "Independent document approver"],
    ] as const) {
      await db.query(
        'DELETE FROM public."account" WHERE "userId"=$1 AND "providerId"=\'credential\'',
        [users[index]],
      );
      await db.query(
        'INSERT INTO public."account"(id,"accountId","providerId","userId",password,"updatedAt") VALUES($1,$2,\'credential\',$2,$3,now())',
        [randomUUID(), users[index], hash],
      );
      accounts.push({
        role,
        email: `ledger-${index}@example.invalid`,
        password,
      });
    }
    await browser.close();
    browser = undefined;
    const preview = {
      syntheticOnly: true,
      base,
      loginUrl: base + "/login?portal=admin",
      books: ["association", "study-circle"].map((book) => ({
        book,
        url:
          base +
          "/admin/workspaces/payments?book=" +
          book +
          "&ledgerView=Overview",
      })),
      accounts,
      runnerPid: process.pid,
      serverPid: server.pid,
      databases: [
        name,
        ...Object.values(financePools).map((value) => value.name),
      ],
      roles: [
        ...roles,
        ...Object.values(financePools).map((value) => value.role),
      ],
      evidence: output,
      stopFile: output + "/stop.request",
    };
    await writeFile(
      output + "/preview.private.json",
      JSON.stringify(preview, null, 2),
    );
    await writeFile(
      ".local/finance-preview/current.private.json",
      JSON.stringify(preview, null, 2),
    );
    console.log("LOCAL_FINANCE_PREVIEW_READY " + base);
    await new Promise<void>((resolve, reject) => {
      const timer = setInterval(() => {
        if (existsSync(preview.stopFile)) {
          clearInterval(timer);
          resolve();
        }
      }, 1000);
      const stop = () => {
        clearInterval(timer);
        resolve();
      };
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
      server!.once("exit", () => {
        clearInterval(timer);
        reject(Error("Local review server exited"));
      });
    });
  }
} catch (error) {
  if (browser)
    for (const context of browser.contexts())
      for (const page of context.pages()) {
        await page
          .screenshot({ path: output + "/failure.png", fullPage: true })
          .catch(() => {});
        await writeFile(
          output + "/failure.txt",
          page.url() + "\n" + (await page.locator("body").innerText()),
        ).catch(() => {});
      }
  throw error;
} finally {
  if (browser) await browser.close();
  if (server) {
    server.kill();
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  for (const { pool, name: financeName } of Object.values(financePools)) {
    await pool.end();
    await root.query(
      "DROP DATABASE IF EXISTS " + q(financeName) + " WITH (FORCE)",
    );
  }
  await db.end();
  await root.query("DROP DATABASE IF EXISTS " + q(name) + " WITH (FORCE)");
  for (const role of roles) await root.query("DROP ROLE IF EXISTS " + q(role));
  await root.end();
}
