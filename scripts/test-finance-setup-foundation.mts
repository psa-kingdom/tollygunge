import assert from "node:assert/strict";
import pg from "pg";

const url = new URL(process.env.DATABASE_URL || "");
assert.equal(url.hostname,"127.0.0.1");
assert.equal(url.port,"55439");
assert.equal(url.pathname,"/tpa_modernization");
assert.equal(process.env.TPA_DATABASE_NAME,"tpa_modernization");
assert.equal(process.env.DATABASE_SSL,"false");
assert.equal(process.env.TPA_MAIL_SINK,"true");
const db = new pg.Client({connectionString:url.href,ssl:false});
await db.connect();
let rejected=0;
async function mustReject(sql:string,values:unknown[]=[]){
  await db.query("SAVEPOINT setup_guard");
  try { await db.query(sql,values); assert.fail("Expected database rejection"); }
  catch(error){if(error instanceof assert.AssertionError)throw error;rejected++;}
  finally{await db.query("ROLLBACK TO SAVEPOINT setup_guard");await db.query("RELEASE SAVEPOINT setup_guard");}
}
try {
  await db.query("BEGIN");
  const people=(await db.query<{id:string}>('SELECT id FROM public."user" ORDER BY id LIMIT 2')).rows;
  assert.equal(people.length,2);
  const [maker,checker]=people.map(row=>row.id);
  const row=(await db.query<{version:number}>("SELECT version FROM tpa.finance_setup_sections WHERE section='fiscal' FOR UPDATE")).rows[0];
  const draft={yearStartMonth:4,method:"cash",currency:"INR",timezone:"Asia/Kolkata"};
  await db.query(`UPDATE tpa.finance_setup_sections SET status='draft',draft_payload=$1,prepared_by=$2,
    approved_by=NULL,approved_at=NULL,submitted_at=NULL,version=version+1 WHERE section='fiscal'`,[JSON.stringify(draft),maker]);
  await db.query("UPDATE tpa.finance_setup_sections SET status='submitted',submitted_at=now(),version=version+1 WHERE section='fiscal'");
  await mustReject("UPDATE tpa.finance_setup_sections SET status='approved',approved_payload=draft_payload,approved_by=$1,approved_at=now(),version=version+1 WHERE section='fiscal'",[maker]);
  await mustReject("UPDATE tpa.finance_setup_sections SET status='approved',approved_payload=draft_payload,approved_by=$1,approved_at=now(),version=version+2 WHERE section='fiscal'",[checker]);
  await db.query("UPDATE tpa.finance_setup_sections SET status='approved',approved_payload=draft_payload,approved_by=$1,approved_at=now(),version=version+1 WHERE section='fiscal'",[checker]);
  const approved=(await db.query<{status:string;approved_payload:unknown;version:number}>("SELECT status,approved_payload,version FROM tpa.finance_setup_sections WHERE section='fiscal'")).rows[0];
  assert.equal(approved.status,"approved");
  assert.deepEqual(approved.approved_payload,draft);
  assert.equal(approved.version,row.version+3);
  await mustReject("DELETE FROM tpa.finance_setup_sections WHERE section='fiscal'");
  await db.query("INSERT INTO tpa.finance_setup_history(section,action,actor_id,version,payload) VALUES('fiscal','approved',$1,$2,$3)",[checker,approved.version,JSON.stringify(draft)]);
  await mustReject("DELETE FROM tpa.finance_setup_history WHERE section='fiscal'");
  console.log(`Finance setup foundation: PASS (${rejected} database rejections; independent approved snapshot; append-only history)`);
} finally { await db.query("ROLLBACK").catch(()=>{}); await db.end(); }
