import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const base="http://127.0.0.1:3004";
const url=new URL(process.env.DATABASE_URL || "");
assert.equal(url.hostname,"127.0.0.1");assert.equal(url.port,"55439");
assert.equal(url.pathname,"/tpa_modernization");assert.equal(process.env.TPA_DATABASE_NAME,"tpa_modernization");
assert.equal(process.env.DATABASE_SSL,"false");assert.equal(process.env.TPA_MAIL_SINK,"true");
const password=/^Password: (.+)$/m.exec(await readFile(".local/modernization-qa-account.txt","utf8"))?.[1];
assert.ok(password && password.length>=16);
async function signIn(email:string){
  const response=await fetch(`${base}/api/auth/sign-in/email`,{method:"POST",headers:{"content-type":"application/json",origin:base},body:JSON.stringify({email,password})});
  assert.equal(response.status,200,"Synthetic QA sign-in failed");
  return response.headers.getSetCookie().map(item=>item.split(";")[0]).join("; ");
}
async function request(cookie:string,body?:Record<string,unknown>){
  const response=await fetch(`${base}/api/staff/finance/documents`,{method:body?"POST":"GET",headers:{cookie,origin:base,
    ...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
  return {status:response.status,data:await response.json()};
}
const maker=await signIn("modernization-admin@example.invalid");
const verifier=await signIn("qa-accounting-maker@example.invalid");
const approver=await signIn("qa-accounting-checker@example.invalid");
assert.equal((await request("")).status,401);
const createdParty=await request(maker,{action:"party.create",kind:"supplier",name:"LOCAL QA · document workflow"});
assert.equal(createdParty.status,200,JSON.stringify(createdParty.data));
const draft={kind:"bill",documentDate:"2026-12-13",partyId:createdParty.data.id,narration:"Isolated workflow verification",
  amountPaise:12500,taxPaise:0,reference:"LOCAL-QA"};
const created=await request(maker,{action:"document.create",...draft});
assert.equal(created.status,200,JSON.stringify(created.data));
const id=created.data.id;
const revised=await request(maker,{action:"document.update",id,version:1,...draft,narration:"Isolated workflow verification revised"});
assert.equal(revised.status,200,JSON.stringify(revised.data));
const form=new FormData();form.set("documentId",id);form.set("version","2");
form.set("file",new File(["%PDF-1.4\nLOCAL QA evidence\n"],"local-qa-evidence.pdf",{type:"application/pdf"}));
const evidenceResponse=await fetch(`${base}/api/staff/finance/documents/evidence`,{method:"POST",headers:{cookie:maker,origin:base},body:form});
const evidence=await evidenceResponse.json();
assert.equal(evidenceResponse.status,200,JSON.stringify(evidence));
const download=await fetch(`${base}/api/staff/finance/documents/evidence/${evidence.id}`,{headers:{cookie:maker}});
assert.equal(download.status,200);assert.match(download.headers.get("content-disposition") || "",/attachment/);
assert.equal((await fetch(`${base}/api/staff/finance/documents/evidence/${evidence.id}`)).status,401);
const submitted=await request(maker,{action:"document.submit",id,version:3});
assert.equal(submitted.status,200,JSON.stringify(submitted.data));
assert.equal((await request(maker,{action:"document.verify",id,version:4})).status,403);
assert.equal((await request(verifier,{action:"document.approve",id,version:4})).status,403);
const verified=await request(verifier,{action:"document.verify",id,version:4});
assert.equal(verified.status,200,JSON.stringify(verified.data));
assert.equal((await request(verifier,{action:"document.approve",id,version:5})).status,403);
const approved=await request(approver,{action:"document.approve",id,version:5});
assert.equal(approved.status,200,JSON.stringify(approved.data));
assert.equal((await request(approver,{action:"document.approve",id,version:5})).status,409);
const view=await request(maker);
assert.equal(view.status,200);
assert.equal(view.data.documents.find((item:{id:string})=>item.id===id)?.status,"approved");
assert.equal(view.data.history.filter((item:{document_id:string})=>item.document_id===id).length,6);
assert.equal(view.data.evidence.filter((item:{document_id:string})=>item.document_id===id).length,1);
assert.match(view.data.basis,/None are posted/);
console.log("Finance document HTTP: PASS (party, revision, protected evidence upload/download, maker/verifier/approver, self-action denials, replay denial, audit history, posting gate)");
