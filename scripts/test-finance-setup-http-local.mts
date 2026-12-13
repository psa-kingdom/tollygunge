import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const base = "http://127.0.0.1:3004";
const url = new URL(process.env.DATABASE_URL || "");
assert.equal(url.hostname,"127.0.0.1");
assert.equal(url.port,"55439");
assert.equal(url.pathname,"/tpa_modernization");
assert.equal(process.env.TPA_DATABASE_NAME,"tpa_modernization");
assert.equal(process.env.DATABASE_SSL,"false");
assert.equal(process.env.TPA_MAIL_SINK,"true");
const password = /^Password: (.+)$/m.exec(await readFile(".local/modernization-qa-account.txt","utf8"))?.[1];
assert.ok(password && password.length >= 16,"Local QA credential required");
async function signIn(email:string) {
  const response = await fetch(`${base}/api/auth/sign-in/email`,{method:"POST",headers:{"content-type":"application/json",origin:base},body:JSON.stringify({email,password})});
  assert.equal(response.status,200,"Synthetic QA sign-in failed");
  return response.headers.getSetCookie().map(item=>item.split(";")[0]).join("; ");
}
async function request(cookie:string,body?:Record<string,unknown>) {
  const response=await fetch(`${base}/api/staff/finance/setup`,{method:body?"POST":"GET",
    headers:{cookie,origin:base,...(body?{"content-type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
  return {status:response.status,data:await response.json()};
}
const admin=await signIn("modernization-admin@example.invalid");
const checker=await signIn("qa-accounting-checker@example.invalid");
const reader=await signIn("qa-accounting-maker@example.invalid");
assert.equal((await request("")).status,401);
const before=await request(admin);
assert.equal(before.status,200,JSON.stringify(before.data));
assert.equal(before.data.permissions.configure,true);
assert.equal(before.data.permissions.review,false);
const row=before.data.sections.find((item:{section:string})=>item.section==="fiscal");
assert.ok(row);
if(row.status==="approved") {
  console.log("Finance setup HTTP: fiscal section already approved; readiness gate remains active.");
} else {
  assert.equal(row.status,"draft","Expected a blank local fiscal setup");
  const fiscal={yearStartMonth:4,method:"cash",currency:"INR",timezone:"Asia/Kolkata"};
  const saved=await request(admin,{action:"save",section:"fiscal",version:row.version,payload:fiscal});
  assert.equal(saved.status,200,JSON.stringify(saved.data));
  const submitted=await request(admin,{action:"submit",section:"fiscal",version:saved.data.version});
  assert.equal(submitted.status,200,JSON.stringify(submitted.data));
  assert.equal((await request(admin,{action:"approve",section:"fiscal",version:submitted.data.version})).status,403);
  const approved=await request(checker,{action:"approve",section:"fiscal",version:submitted.data.version});
  assert.equal(approved.status,200,JSON.stringify(approved.data));
  assert.equal((await request(checker,{action:"approve",section:"fiscal",version:submitted.data.version})).status,409);
  const after=await request(admin);
  assert.equal(after.data.readiness.approved,1);
  assert.equal(after.data.readiness.ready,false);
  assert.equal(after.data.sections.find((item:{section:string})=>item.section==="fiscal")?.status,"approved");
  console.log("Finance setup HTTP: PASS (draft, submit, independent approval, self-approval denial, replay denial, readiness still gated)");
}
const readOnly=await request(reader);
assert.equal(readOnly.status,200);
assert.equal(readOnly.data.permissions.configure,false);
assert.equal(readOnly.data.sections.find((item:{section:string})=>item.section==="fiscal")?.approved?.method,"cash");
assert.equal(readOnly.data.sections.find((item:{section:string})=>item.section==="fiscal")?.draft,undefined);
console.log("Finance setup read-only view: PASS (approved configuration visible; draft hidden)");
