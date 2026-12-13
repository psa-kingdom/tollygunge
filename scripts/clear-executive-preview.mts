/** Remove only synthetic executive-preview records from the isolated local QA database. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Pool } from "pg";

const url = new URL(process.env.DATABASE_URL || "");
assert.equal(url.protocol, "postgresql:");
assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
assert.equal(url.port, "55439");
assert.equal(url.pathname, "/tpa_modernization");
assert.equal(process.env.TPA_DATABASE_NAME, "tpa_modernization");
assert.equal(process.env.DATABASE_SSL, "false");
assert.equal(process.env.TPA_MAIL_SINK, "true");
function id(key: string) {
  const hash = createHash("sha256").update(`tpa-executive-preview:${key}`).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}
const pool = new Pool({ connectionString: url.href, ssl: false, max: 1 });
const db = await pool.connect();
try {
  const identity = await db.query("SELECT current_database() AS name, inet_server_addr()::text AS host, inet_server_port() AS port");
  assert.equal(identity.rows[0].name, "tpa_modernization");
  assert.equal(String(identity.rows[0].host).split("/")[0], "127.0.0.1");
  assert.equal(identity.rows[0].port, 55439);
  await db.query("BEGIN");
  await db.query("DELETE FROM tpa.finance_entries WHERE id=$1 OR label LIKE 'QA preview %'", [id("finance-pending")]);
  await db.query("DELETE FROM tpa.event_registrations WHERE event_id=ANY($1::uuid[])", [[0, 1, 2, 3].map(i => id(`event-${i}`))]);
  await db.query("DELETE FROM tpa.events WHERE id=ANY($1::uuid[])", [[0, 1, 2, 3].map(i => id(`event-${i}`))]);
  await db.query("DELETE FROM tpa.verification_submissions WHERE user_id LIKE 'qa-executive-%'");
  await db.query("DELETE FROM tpa.memberships WHERE membership_number LIKE 'QA-EXEC-%'");
  await db.query("DELETE FROM tpa.people WHERE user_id LIKE 'qa-executive-%'");
  await db.query('DELETE FROM public."user" WHERE id LIKE \'qa-executive-%\'');
  await db.query("COMMIT");
  console.log("Cleared synthetic executive-preview records from isolated QA database.");
} catch (error) {
  await db.query("ROLLBACK").catch(() => {});
  throw error;
} finally {
  db.release();
  await pool.end();
}
