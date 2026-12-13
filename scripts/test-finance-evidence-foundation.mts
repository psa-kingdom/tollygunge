import assert from "node:assert/strict";
import pg from "pg";
const url=new URL(process.env.DATABASE_URL || "");
assert.equal(url.hostname,"127.0.0.1");assert.equal(url.port,"55439");
assert.equal(url.pathname,"/tpa_modernization");assert.equal(process.env.TPA_DATABASE_NAME,"tpa_modernization");
assert.equal(process.env.DATABASE_SSL,"false");assert.equal(process.env.TPA_MAIL_SINK,"true");
const db=new pg.Client({connectionString:url.href});await db.connect();
let rejected=0;
async function reject(sql:string,values:unknown[]=[]){await db.query("SAVEPOINT evidence_guard");try{await db.query(sql,values);assert.fail("Expected rejection");}
  catch(error){if(error instanceof assert.AssertionError)throw error;rejected++;}
  finally{await db.query("ROLLBACK TO SAVEPOINT evidence_guard");await db.query("RELEASE SAVEPOINT evidence_guard");}}
try{await db.query("BEGIN");
  const maker=(await db.query<{id:string}>('SELECT id FROM public."user" ORDER BY id LIMIT 1')).rows[0]?.id;
  assert.ok(maker);
  const id=(await db.query<{id:string}>(`INSERT INTO tpa.finance_documents(kind,document_date,narration,amount_paise,created_by)
    VALUES('contra','2026-12-13','Local evidence guard test',100,$1) RETURNING id`,[maker])).rows[0].id;
  const payload=Buffer.from("%PDF-1.4\nlocal QA\n");
  const evidence=(await db.query<{id:string}>(`INSERT INTO tpa.finance_document_evidence
    (document_id,name,content_type,byte_size,payload,uploaded_by) VALUES($1,'local.pdf','application/pdf',$2,$3,$4) RETURNING id`,
    [id,payload.length,payload,maker])).rows[0].id;
  await reject("DELETE FROM tpa.finance_document_evidence WHERE id=$1",[evidence]);
  await db.query("UPDATE tpa.finance_documents SET status='submitted',submitted_at=now(),version=version+1 WHERE id=$1",[id]);
  await reject(`INSERT INTO tpa.finance_document_evidence(document_id,name,content_type,byte_size,payload,uploaded_by)
    VALUES($1,'late.pdf','application/pdf',$2,$3,$4)`,[id,payload.length,payload,maker]);
  console.log(`Finance evidence foundation: PASS (${rejected} expected rejections; append-only evidence; no upload after submission)`);
}finally{await db.query("ROLLBACK").catch(()=>{});await db.end();}
