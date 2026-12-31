/** One-time additive release. Secrets stay in ignored local files and travel to Railway on stdin. */
import assert from "node:assert/strict";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { randomBytes, createHash } from "node:crypto";
import { Pool } from "pg";
import { databaseOptions } from "../src/lib/database-options";
import {
  migrateFinanceDatabase,
  grantFinanceDatabase,
} from "./finance-schema.mjs";
import { quoteIdentifier as q } from "./security/database-permissions.mjs";
const stateIndex = process.argv.indexOf("--state-dir");
const directory =
  (stateIndex >= 0 ? process.argv[stateIndex + 1] : ".local/ledger-release")
    .replace(/\\/g, "/")
    .replace(/\/$/, "") + "/";
assert.ok(
  directory.startsWith(".local/") && !directory.includes(".."),
  "Use a private task state directory.",
);
const json = async (name: string) =>
  JSON.parse((await readFile(directory + name, "utf8")).replace(/^\uFEFF/, ""));
const web = await json("web-variables.private.json"),
  postgres = await json("postgres-variables.private.json");
assert.equal(web.RAILWAY_PROJECT_ID, "1f2b5099-790f-48c3-96e9-e62b142157fb");
assert.equal(
  web.RAILWAY_ENVIRONMENT_ID,
  "d86e083a-15a7-4352-9c6a-bffee4e8f33d",
);
const ownerURL = new URL(postgres.DATABASE_URL);
ownerURL.hostname = postgres.RAILWAY_TCP_PROXY_DOMAIN;
ownerURL.port = postgres.RAILWAY_TCP_PROXY_PORT;
const coreURL = new URL(ownerURL);
coreURL.pathname = new URL(web.DATABASE_URL).pathname;
const options = (url: URL) => ({
  ...databaseOptions({ ...web, DATABASE_URL: url.href }),
  max: 1,
});
const owner = new Pool(options(ownerURL)),
  core = new Pool(options(coreURL));
const books = [
  ["association", "tpa_finance_association", "tpa_finance_association_web"],
  ["study-circle", "tpa_finance_study_circle", "tpa_finance_study_circle_web"],
] as const;
async function financialFingerprint() {
  return createHash("sha256")
    .update(
      JSON.stringify(
        (
          await core.query(
            "SELECT to_jsonb(f) AS record FROM tpa.finance_entries f ORDER BY id",
          )
        ).rows,
      ),
    )
    .digest("hex");
}
try {
  const before = await financialFingerprint();
  console.log(
    JSON.stringify({
      mode: process.argv.includes("--apply") ? "apply" : "plan",
      databases: books.map(([, name]) => name),
      existingOperationalEntries: (
        await core.query("SELECT count(*)::int n FROM tpa.finance_entries")
      ).rows[0].n,
    }),
  );
  if (!process.argv.includes("--apply")) process.exitCode = 0;
  else {
    const recoveryIndex = process.argv.indexOf("--recovery-evidence");
    assert.ok(
      recoveryIndex >= 0,
      "Provide current isolated restore evidence before applying finance provisioning.",
    );
    const backup = JSON.parse(
      await readFile(process.argv[recoveryIndex + 1], "utf8"),
    );
    assert.equal(backup.passed, true);
    assert.equal(backup.isolatedRestore, true);
    assert.equal(backup.sourceReadOnly, true);
    assert.ok(
      Date.now() - Date.parse(backup.completed) < 24 * 60 * 60 * 1000,
      "Refresh recovery evidence before this release.",
    );
    for (const name of (await readdir("migrations"))
      .filter((n) => n.endsWith(".sql"))
      .sort()) {
      const sql = await readFile("migrations/" + name, "utf8"),
        checksum = createHash("sha256")
          .update(sql.replace(/\r\n/g, "\n"))
          .digest("hex");
      const old = (
        await core.query(
          "SELECT checksum FROM public.tpa_migrations WHERE name=$1",
          [name],
        )
      ).rows[0];
      if (old) {
        assert.equal(
          old.checksum,
          checksum,
          "Applied migration changed: " + name,
        );
        continue;
      }
      assert.equal(
        name,
        "082_finance_source_ownership.sql",
        "Only the reviewed additive release migration is allowed",
      );
      const client = await core.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(894212036)");
        await client.query(sql);
        await client.query(
          "INSERT INTO public.tpa_migrations(name,checksum) VALUES($1,$2)",
          [name, checksum],
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
    const webRole = decodeURIComponent(new URL(web.DATABASE_URL).username);
    for (const table of [
      "finance_ownership_requests",
      "finance_source_transfers",
    ])
      await core.query(
        `GRANT SELECT,INSERT,UPDATE ON tpa.${table} TO ${q(webRole)}`,
      );
    await core.query(
      `GRANT SELECT,INSERT ON tpa.finance_ownership_history TO ${q(webRole)}`,
    );
    await core.query(
      `GRANT UPDATE(confirmed_at) ON tpa.membership_payments TO ${q(webRole)}`,
    );
    let stored: Record<string, string> = {};
    try {
      stored = await json("finance-urls.private.json");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    // Preserve every existing login's core CONNECT before closing PUBLIC admission.
    const existingRoles = (
      await owner.query(
        "SELECT rolname FROM pg_roles WHERE rolcanlogin AND rolname NOT LIKE 'ledgerqa_%' AND rolname NOT LIKE 'financeqa_%' AND NOT rolname=ANY($1::text[])",
        [books.map(([, , role]) => role)],
      )
    ).rows;
    for (const { rolname } of existingRoles)
      await core.query(
        `GRANT CONNECT ON DATABASE ${q(coreURL.pathname.slice(1))} TO ${q(rolname)}`,
      );
    await core.query(
      `REVOKE CONNECT ON DATABASE ${q(coreURL.pathname.slice(1))} FROM PUBLIC`,
    );
    for (const [book, name, role] of books) {
      const key =
        book === "association"
          ? "FINANCE_ASSOCIATION_DATABASE_URL"
          : "FINANCE_STUDY_CIRCLE_DATABASE_URL";
      const roleExists = (
        await owner.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [role])
      ).rowCount;
      if (roleExists)
        assert.ok(
          stored[key],
          "Existing runtime role requires the original retained credential; never reset it blindly",
        );
      else {
        const password = randomBytes(32).toString("hex");
        await owner.query(
          `CREATE ROLE ${q(role)} LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT`,
        );
        const runtime = new URL(postgres.DATABASE_URL);
        runtime.pathname = "/" + name;
        runtime.username = role;
        runtime.password = password;
        stored[key] = runtime.href;
        await writeFile(
          directory + "finance-urls.private.json",
          JSON.stringify(stored, null, 2),
        );
      }
      const exists = (
        await owner.query("SELECT 1 FROM pg_database WHERE datname=$1", [name])
      ).rowCount;
      if (!exists) await owner.query(`CREATE DATABASE ${q(name)}`);
      const url = new URL(ownerURL);
      url.pathname = "/" + name;
      const finance = new Pool(options(url));
      try {
        await finance.query(`REVOKE ALL ON DATABASE ${q(name)} FROM PUBLIC`);
        await finance.query("REVOKE ALL ON SCHEMA public FROM PUBLIC");
        let previousRows: { name: string; hash: string }[] = [];
        async function rowFingerprints() {
          const tables = (
            await finance.query(
              "SELECT schemaname,tablename FROM pg_tables WHERE schemaname IN ('public','tpa') AND tablename<>'finance_migrations' ORDER BY schemaname,tablename",
            )
          ).rows;
          const result = [];
          for (const table of tables) {
            const rows = (
              await finance.query(
                "SELECT to_jsonb(t) AS record FROM " +
                  q(table.schemaname) +
                  "." +
                  q(table.tablename) +
                  " t",
              )
            ).rows
              .map((row) => JSON.stringify(row.record))
              .sort();
            result.push({
              name: table.schemaname + "." + table.tablename,
              hash: createHash("sha256")
                .update(JSON.stringify(rows))
                .digest("hex"),
            });
          }
          return result;
        }
        if (exists) {
          const evidenceIndex = process.argv.indexOf(
            "--existing-book-evidence",
          );
          assert.ok(
            evidenceIndex >= 0,
            "Back up and rehearse the existing book before migrating it.",
          );
          const evidence = JSON.parse(
            await readFile(process.argv[evidenceIndex + 1], "utf8"),
          );
          assert.equal(evidence.passed, true);
          assert.equal(evidence.allExistingBookRowsPreservedByMigrations, true);
          assert.equal(
            evidence.migrations.length,
            (await readdir("migrations/finance")).filter((n) =>
              n.endsWith(".sql"),
            ).length,
            "Rehearse every pending finance migration first.",
          );
          previousRows = await rowFingerprints();
          const identity = (
            await finance.query(
              "SELECT to_regclass('tpa.finance_database_identity') AS present",
            )
          ).rows[0].present;
          assert.ok(
            identity,
            "Refuse to initialize an unidentified pre-existing database",
          );
        }
        await migrateFinanceDatabase(finance, book);
        await grantFinanceDatabase(finance, role);
        const afterRows = await rowFingerprints();
        for (const previous of previousRows)
          assert.deepEqual(
            afterRows.find((row) => row.name === previous.name),
            previous,
            "An existing book row changed during migration: " + previous.name,
          );
        await finance.query(
          `GRANT CONNECT ON DATABASE ${q(name)} TO ${q(role)}`,
        );
        assert.equal(
          (
            await finance.query(
              "SELECT book_id FROM tpa.finance_database_identity",
            )
          ).rows[0].book_id,
          book,
        );
        for (const sibling of [
          webRole,
          decodeURIComponent(new URL(web.TPA_EMAIL_DATABASE_URL).username),
          decodeURIComponent(new URL(web.TPA_IMPORT_DATABASE_URL).username),
          books.find((b) => b[0] !== book)![2],
        ]) {
          if (
            !(
              await owner.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [
                sibling,
              ])
            ).rowCount
          )
            continue;
          assert.equal(
            (
              await owner.query(
                "SELECT has_database_privilege($1,$2,'CONNECT') AS allowed",
                [sibling, name],
              )
            ).rows[0].allowed,
            false,
          );
        }
      } finally {
        await finance.end();
      }
    }
    assert.equal(
      await financialFingerprint(),
      before,
      "Existing operational records must remain unchanged",
    );
    await writeFile(
      directory + "provision-result.json",
      JSON.stringify(
        {
          separateDatabases: true,
          coreMigration: "082_finance_source_ownership.sql",
          financeMigrations: (await readdir("migrations/finance")).filter((n) =>
            n.endsWith(".sql"),
          ),
          operationalFingerprint: before,
          originalRecordsUnchanged: true,
          completed: new Date().toISOString(),
        },
        null,
        2,
      ),
    );
    console.log(
      "Dedicated databases, identity guards, restricted roles and unchanged original finance records: verified. Runtime URLs retained privately.",
    );
  }
} finally {
  await core.end();
  await owner.end();
}
