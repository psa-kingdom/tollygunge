import { Pool } from "pg";
import { databaseOptions } from "../src/lib/database-options";

const expectedDatabase = process.env.TPA_DATABASE_NAME;
if (!expectedDatabase || !process.env.DATABASE_URL)
  throw new Error("Set DATABASE_URL and the exact TPA_DATABASE_NAME.");

const [apply, count] = process.argv.slice(2);
if (apply !== undefined && (apply !== "--apply" || !/^\d+$/.test(count ?? "")))
  throw new Error("For a reviewed cleanup, pass --apply followed by the previewed Free membership count.");
if (process.argv.length > 4) throw new Error("Unexpected arguments.");

const pool = new Pool(databaseOptions());
try {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows: [{ name }] } = await client.query("SELECT current_database() AS name");
    if (name !== expectedDatabase) throw new Error("Database identity does not match TPA_DATABASE_NAME.");

    if (apply) {
      await client.query("LOCK TABLE tpa.memberships IN SHARE ROW EXCLUSIVE MODE");
      await client.query("LOCK TABLE tpa.membership_payments IN SHARE MODE");
    }

    const { rows: [review] } = await client.query(
      `SELECT count(*)::int AS free_memberships,
        count(*) FILTER(WHERE EXISTS(SELECT 1 FROM tpa.membership_payments payment WHERE payment.membership_id=m.id))::int AS with_payments,
        count(*) FILTER(WHERE EXISTS(SELECT 1 FROM tpa.verification_submissions submission WHERE submission.person_id=m.person_id AND submission.status='pending'))::int AS with_pending_applications
       FROM tpa.memberships m WHERE m.type='Free'`,
    );
    console.log(JSON.stringify({ database: name, ...review }));
    if (!apply) {
      await client.query("ROLLBACK");
    } else {
      if (review.free_memberships !== Number(count))
        throw new Error("The Free membership count changed. Review a new preview.");
      if (review.with_payments)
        throw new Error("Some Free memberships have payment records. Resolve those references before cleanup.");
      const result = await client.query("DELETE FROM tpa.memberships WHERE type='Free'");
      await client.query("COMMIT");
      console.log(`Removed ${result.rowCount} Free memberships.`);
    }
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
