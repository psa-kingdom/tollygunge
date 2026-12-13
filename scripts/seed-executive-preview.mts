/** Synthetic, repeatable executive dashboard data for the isolated local QA database only. */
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
  const admin = await db.query('SELECT id FROM public."user" WHERE email=$1', ["modernization-admin@example.invalid"]);
  assert.equal(admin.rowCount, 1, "Create the synthetic local administrator first.");
  const adminId = admin.rows[0].id as string;
  await db.query("BEGIN");
  const today = new Date();
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  let memberCount = 0;
  for (let offset = 11; offset >= 0; offset--) {
    const start = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() - offset, 1));
    const quantity = [5, 7, 6, 9, 8, 10, 11, 9, 13, 14, 16, 18][11 - offset];
    for (let j = 0; j < quantity; j++) {
      memberCount++;
      const key = String(memberCount).padStart(3, "0");
      const userId = `qa-executive-${key}`;
      const email = `qa-executive-${key}@example.invalid`;
      const name = `Preview Member ${key}`;
      const personId = id(`person-${key}`);
      await db.query('INSERT INTO public."user"(id,name,email,"emailVerified") VALUES($1,$2,$3,true) ON CONFLICT(id) DO NOTHING', [userId, name, email]);
      const profile = JSON.stringify({ name, city: ["Kolkata", "Howrah", "Durgapur"][memberCount % 3], organization: "TPA preview fixture", assignments: [], links: [] });
      await db.query("INSERT INTO tpa.people(id,user_id,accepted,draft,status,accepted_verified,contact_email) VALUES($1,$2,$3::jsonb,$3::jsonb,'verified',true,$4) ON CONFLICT(id) DO NOTHING", [personId, userId, profile, email]);
      const validFrom = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1 + (j % 10)));
      await db.query("INSERT INTO tpa.memberships(id,person_id,membership_number,type,status,valid_from,valid_until,source) VALUES($1,$2,$3,'Life','active',$4,$4::date + interval '2 years','staff') ON CONFLICT(id) DO UPDATE SET valid_from=excluded.valid_from,valid_until=excluded.valid_until", [id(`membership-${key}`), personId, `QA-EXEC-${key}`, validFrom.toISOString().slice(0, 10)]);
    }
  }
  const policy = await db.query("SELECT max(version) AS version FROM tpa.verification_policies");
  for (let i = 1; i <= 3; i++) {
    const key = String(i).padStart(3, "0");
    await db.query("INSERT INTO tpa.verification_submissions(id,user_id,person_id,requirement_version,snapshot,person_snapshot,status) VALUES($1,$2,$3,$4,'{}'::jsonb,'{}'::jsonb,'pending') ON CONFLICT(id) DO NOTHING", [id(`review-${key}`), `qa-executive-${key}`, id(`person-${key}`), policy.rows[0].version]);
  }
  const eventNames = ["Annual Leadership Forum", "Financial Reporting Masterclass", "Young Professionals Conclave", "Practice Excellence Roundtable"];
  const capacities = [90, 60, 110, 48];
  const registrationCounts = [66, 43, 78, 31];
  for (let i = 0; i < eventNames.length; i++) {
    const starts = new Date(Date.now() + (i * 16 + 9) * 86400000);
    const ends = new Date(starts.getTime() + 3 * 3600000);
    await db.query("INSERT INTO tpa.events(id,title,description,location,starts_at,ends_at,capacity,status,updated_by) VALUES($1,$2,$3,'Kolkata',$4,$5,$6,'published',$7) ON CONFLICT(id) DO NOTHING", [id(`event-${i}`), eventNames[i], `Synthetic development event ${i + 1}`, starts, ends, capacities[i], adminId]);
    for (let j = 1; j <= registrationCounts[i]; j++) {
      const member = String(((i * 35 + j - 1) % memberCount) + 1).padStart(3, "0");
      await db.query("INSERT INTO tpa.event_registrations(id,event_id,user_id,status) VALUES($1,$2,$3,'registered') ON CONFLICT(id) DO NOTHING", [id(`registration-${i}-${j}`), id(`event-${i}`), `qa-executive-${member}`]);
    }
  }
  const receipts = [980000, 1240000, 1120000, 1570000, 1840000, 2120000];
  const outflow = [310000, 460000, 390000, 570000, 630000, 720000];
  for (let i = 0; i < 6; i++) {
    const date = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() - (5 - i), 12)).toISOString().slice(0, 10);
    for (const [kind, amount] of [["receipt", receipts[i]], ["expenses", outflow[i]]] as const) {
      await db.query("INSERT INTO tpa.finance_entries(id,event_id,kind,source,label,amount_paise,entry_date,status,created_by) VALUES($1,$2,$3,'admin',$4,$5,$6,'approved',$7) ON CONFLICT(id) DO NOTHING", [id(`finance-${kind}-${i}`), id("event-0"), kind, `QA preview ${kind} ${i + 1}`, amount, date, adminId]);
    }
  }
  await db.query("INSERT INTO tpa.finance_entries(id,event_id,kind,source,label,amount_paise,entry_date,status,created_by) VALUES($1,$2,'receipt','member','QA preview member receipt',185000,current_date,'submitted',$3) ON CONFLICT(id) DO UPDATE SET source=excluded.source,label=excluded.label,created_by=excluded.created_by", [id("finance-pending"), id("event-1"), "qa-executive-001"]);
  await db.query("COMMIT");
  console.log(`Seeded isolated executive preview: ${memberCount} members, ${eventNames.length} events, ${registrationCounts.reduce((a,b) => a+b, 0)} registrations, 13 finance entries, 3 pending reviews.`);
} catch (error) {
  await db.query("ROLLBACK").catch(() => {});
  throw error;
} finally {
  db.release();
  await pool.end();
}
