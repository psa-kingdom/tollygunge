/** Local-only synthetic staff identity for visual review. Never accepts a hosted database. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { hashPassword } from "better-auth/crypto";

const url = new URL(process.env.DATABASE_URL || "");
const name = process.env.TPA_DATABASE_NAME;
const password = process.env.TPA_LOCAL_QA_PASSWORD;
assert.equal(url.protocol, "postgresql:");
assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
assert.equal(url.pathname, "/tpa_modernization");
assert.equal(name, "tpa_modernization");
assert.equal(process.env.DATABASE_SSL, "false");
assert.equal(process.env.TPA_MAIL_SINK, "true");
assert.ok(password && password.length >= 16, "Set a local-only QA password of at least 16 characters.");

const pool = new Pool({ connectionString: url.href, ssl: false, max: 1 });
const email = "modernization-admin@example.invalid";
try {
  const database = await pool.query("SELECT current_database() AS name, inet_server_addr() AS host");
  assert.equal(database.rows[0].name, name);
  assert.equal(database.rows[0].host, "127.0.0.1");
  const hashed = await hashPassword(password);
  await pool.query("BEGIN");
  try {
    const existing = await pool.query('SELECT id FROM public."user" WHERE email=$1', [email]);
    const userId = existing.rows[0]?.id || randomUUID();
    if (!existing.rowCount) {
      await pool.query('INSERT INTO public."user"(id,name,email,"emailVerified") VALUES($1,$2,$3,true)',
        [userId, "TPA local reviewer", email]);
    }
    const account = await pool.query('SELECT id FROM public."account" WHERE "userId"=$1 AND "providerId"=\'credential\'', [userId]);
    if (account.rowCount) {
      await pool.query('UPDATE public."account" SET password=$2,"updatedAt"=now() WHERE id=$1', [account.rows[0].id, hashed]);
    } else {
      await pool.query('INSERT INTO public."account"(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',
        [randomUUID(), userId, hashed]);
    }
    await pool.query("INSERT INTO tpa.staff_roles(user_id,role) VALUES($1,'administrator') ON CONFLICT DO NOTHING", [userId]);
    await pool.query("INSERT INTO tpa.operator_approved_identities(user_id,source) VALUES($1,'user_authorized_bootstrap') ON CONFLICT DO NOTHING", [userId]);
    await pool.query("COMMIT");
  } catch (error) {
    await pool.query("ROLLBACK");
    throw error;
  }
  console.log(`Local synthetic administrator ready: ${email}`);
} finally {
  await pool.end();
}
