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
  await db.query("SAVEPOINT document_guard");
  try{await db.query(sql,values);assert.fail("Expected database rejection");}
  catch(error){if(error instanceof assert.AssertionError)throw error;rejected++;}
  finally{await db.query("ROLLBACK TO SAVEPOINT document_guard");await db.query("RELEASE SAVEPOINT document_guard");}
}
try{
  await db.query("BEGIN");
  const actors=(await db.query<{id:string}>('SELECT id FROM public."user" ORDER BY id LIMIT 3')).rows.map(row=>row.id);
  assert.equal(actors.length,3);
  const [maker,verifier,approver]=actors;
  const party=(await db.query<{id:string}>(`INSERT INTO tpa.finance_parties(kind,name,created_by)
    VALUES('supplier','Local QA supplier',$1) RETURNING id`,[maker])).rows[0].id;
  const id=(await db.query<{id:string}>(`INSERT INTO tpa.finance_documents
    (kind,document_date,party_id,narration,amount_paise,created_by)
    VALUES('bill','2026-12-13',$1,'Rollback-only document',25000,$2) RETURNING id`,[party,maker])).rows[0].id;
  await db.query("UPDATE tpa.finance_documents SET status='submitted',submitted_at=now(),version=version+1 WHERE id=$1",[id]);
  await mustReject("UPDATE tpa.finance_documents SET status='verified',verified_by=$2,verified_at=now(),version=version+1 WHERE id=$1",[id,maker]);
  await db.query("UPDATE tpa.finance_documents SET status='verified',verified_by=$2,verified_at=now(),version=version+1 WHERE id=$1",[id,verifier]);
  await mustReject("UPDATE tpa.finance_documents SET status='approved',approved_by=$2,approved_at=now(),version=version+1 WHERE id=$1",[id,verifier]);
  await db.query("UPDATE tpa.finance_documents SET status='approved',approved_by=$2,approved_at=now(),version=version+1 WHERE id=$1",[id,approver]);
  await mustReject("UPDATE tpa.finance_documents SET amount_paise=100,version=version+1 WHERE id=$1",[id]);
  await mustReject("DELETE FROM tpa.finance_documents WHERE id=$1",[id]);
  await db.query(`INSERT INTO tpa.finance_document_history(document_id,to_status,actor_id)
    VALUES($1,'approved',$2)`,[id,approver]);
  await mustReject("DELETE FROM tpa.finance_document_history WHERE document_id=$1",[id]);
  console.log(`Finance document foundation: PASS (${rejected} expected database rejections; independent maker/verifier/approver; immutable final record/history)`);
}finally{await db.query("ROLLBACK").catch(()=>{});await db.end();}
