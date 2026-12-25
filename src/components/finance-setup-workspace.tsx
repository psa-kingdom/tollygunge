"use client";

import { useEffect, useState } from "react";
import { financeSetupAccountClass, financeSetupDraft, financeSetupSections, type FinanceSetupSection } from "@/domain/finance-setup";
import { api } from "./operations-client";
import { useUnsavedProfile } from "./use-unsaved-profile";
import styles from "./finance-setup-workspace.module.css";

type SetupRow = { section: FinanceSetupSection; status: "draft" | "submitted" | "approved"; version: number;
  preparedBy: string | null; approvedBy: string | null; draft?: Record<string,unknown>; approved?: Record<string,unknown> | null };
type SetupData = { sections: SetupRow[]; actorId: string; readiness: {approved:number;required:number;ready:boolean;missing:string[]};
  permissions: {configure:boolean;review:boolean} };
type AccountsData = { accounts: {id:string;code:string;name:string;class:string;active:boolean}[]; periods: {id:string;code:string;status:string}[] };
type Field = { key: string; label: string; kind?: "text" | "date" | "number" | "select" | "account" | "boolean" | "role" | "lines"; options?: string[]; accountClass?: string };
const roleOptions = ["administrator","super_administrator","finance_operator","finance_approver"];
const fields: Record<FinanceSetupSection,Field[]> = {
  fiscal: [{key:"yearStartMonth",label:"Financial year starts in month",kind:"select",options:["1","2","3","4","5","6","7","8","9","10","11","12"]},
    {key:"method",label:"Accounting method",kind:"select",options:["cash","accrual"]},
    {key:"currency",label:"Currency",kind:"select",options:["INR"]},{key:"timezone",label:"Timezone",kind:"select",options:["Asia/Kolkata"]}],
  opening: [{key:"asOf",label:"Opening position date",kind:"date"},{key:"confirmedZero",label:"Confirm zero opening balances",kind:"boolean"}],
  mapping: ["membershipIncome","eventIncome","otherIncome","expense","refund","settlement"].map(key => ({key,label:key.replace(/([A-Z])/g," $1"),kind:"account"})),
  tax: [{key:"gstApplicable",label:"GST applies",kind:"boolean"},{key:"gstin",label:"GSTIN"},{key:"homeStateCode",label:"Home state code"},
    {key:"cgstRateBps",label:"CGST rate (basis points)",kind:"number"},{key:"sgstRateBps",label:"SGST rate (basis points)",kind:"number"},
    {key:"igstRateBps",label:"IGST rate (basis points)",kind:"number"},{key:"tdsApplicable",label:"TDS applies",kind:"boolean"},
    {key:"tdsRateBps",label:"TDS rate (basis points)",kind:"number"},{key:"voucherGstRates",label:"Additional voucher GST rates (%) · separated by commas"},{key:"withholdingPolicyNote",label:"Reviewed withholding policy / source (optional)"}],
  banking: [],
  numbering: [...["invoicePrefix","billPrefix","receiptPrefix","voucherPrefix"].map(key => ({key,label:key.replace(/([A-Z])/g," $1")})),{key:"startNumber",label:"Starting sequence",kind:"number"}],
  approvals: [{key:"prepareRoles",label:"Preparation role",kind:"role"},{key:"reviewRoles",label:"Review role",kind:"role"},
    {key:"postRoles",label:"Posting role",kind:"role"},{key:"thresholdPaise",label:"Approval threshold (paise)",kind:"number"}],
  cost_centres: [{key:"confirmedNone",label:"Confirm no cost centres yet",kind:"boolean"}],
  budgets: [{key:"confirmedNone",label:"Confirm no budget yet",kind:"boolean"}],
  parties: [{key:"confirmedNone",label:"Confirm no suppliers or customers yet",kind:"boolean"}],
  categories: [{key:"income",label:"Income categories · one per line",kind:"lines"},{key:"expense",label:"Expense categories · one per line",kind:"lines"}],
  reporting: [{key:"entityLabel",label:"Entity / reporting label (optional)"},{key:"layout",label:"Report layout",kind:"select",options:["association","commercial"]},
    {key:"showDraftPreview",label:"Show clearly labelled draft previews",kind:"boolean"},
    {key:"defaultExport",label:"Preferred export",kind:"select",options:["pdf","xlsx"]}],
};
const repeaters: Partial<Record<FinanceSetupSection,{key:string;title:string;columns:Field[]}>> = {
  reporting: {key:"policies",title:"Custom accounting policies · reviewed notes, not automatic calculations",columns:[{key:"name",label:"Policy name"},{key:"detail",label:"Treatment, source and review notes"}]},
  opening: {key:"lines",title:"Opening journal lines",columns:[{key:"accountId",label:"Ledger account",kind:"account"},
    {key:"debitPaise",label:"Debit (paise)",kind:"number"},{key:"creditPaise",label:"Credit (paise)",kind:"number"}]},
  banking: {key:"accounts",title:"Bank and cash accounts",columns:[{key:"name",label:"Account label"},
    {key:"kind",label:"Kind",kind:"select",options:["bank","cash"]},{key:"ledgerAccountId",label:"Ledger asset",kind:"account"},
    {key:"last4",label:"Last four digits"},{key:"ifsc",label:"IFSC (optional)"}]},
  cost_centres: {key:"centres",title:"Cost centres",columns:[{key:"code",label:"Code"},{key:"name",label:"Name"},
    {key:"kind",label:"Kind",kind:"select",options:["event","department"]}]},
  budgets: {key:"budgets",title:"Budget lines",columns:[{key:"code",label:"Budget code"},
    {key:"incomePaise",label:"Planned income (paise)",kind:"number"},{key:"expensePaise",label:"Planned expense (paise)",kind:"number"}]},
  parties: {key:"parties",title:"Initial suppliers and customers",columns:[{key:"name",label:"Name"},
    {key:"kind",label:"Kind",kind:"select",options:["supplier","customer"]}]},
};

export function FinanceSetupWorkspace({ onDirty }: { onDirty?: (dirty: boolean) => void } = {}) {
  const [data,setData] = useState<SetupData>();
  const [accountData,setAccountData] = useState<AccountsData>();
  const [selected,setSelected] = useState<FinanceSetupSection>("fiscal");
  const [form,setForm] = useState<Record<string,unknown>>({});
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [busy,setBusy] = useState(false);
  const [revising,setRevising] = useState(false);
  const [account,setAccount] = useState({code:"",name:"",class:"income"});
  const [creatingAccount,setCreatingAccount] = useState(false);
  async function reload() { const [setup,accounting] = await Promise.all([api<SetupData>("/api/staff/finance/setup"),api<AccountsData>("/api/staff/accounting")]);
    setData(setup); setAccountData(accounting); return setup; }
  useEffect(() => { let active=true; Promise.all([api<SetupData>("/api/staff/finance/setup"),api<AccountsData>("/api/staff/accounting")])
    .then(([setup,accounting]) => { if(active){setData(setup);setAccountData(accounting);const first=setup.sections.find(row=>row.section==="fiscal");setForm(first?.draft||first?.approved||{});} })
    .catch(cause => {if(active)setError((cause as Error).message);}); return()=>{active=false;}; },[]);
  const row = data?.sections.find(item=>item.section===selected);
  const editable = Boolean(data?.permissions.configure && (row?.status !== "approved" || revising) && (row?.status !== "submitted" || row.preparedBy === data.actorId));
  const sectionDirty = Boolean(row && JSON.stringify(form) !== JSON.stringify(row.draft || row.approved || {}));
  const accountDirty = Boolean(account.code || account.name);
  const dirty = sectionDirty || accountDirty;
  const { guard, dialog } = useUnsavedProfile(dirty, !onDirty);
  useEffect(() => { onDirty?.(dirty); return () => onDirty?.(false); }, [dirty,onDirty]);
  function choose(section:FinanceSetupSection){if(section===selected||busy)return;guard(()=>{setSelected(section);setRevising(false);const item=data?.sections.find(row=>row.section===section);setForm(item?.draft||item?.approved||{});setAccount({code:"",name:"",class:"income"});setCreatingAccount(false);setError("");setNotice("");});}
  const update = (key:string,value:unknown)=>setForm(current=>({...current,[key]:value}));
  function array(key:string){return Array.isArray(form[key])?form[key] as Record<string,unknown>[]:[];}
  async function run(action:"save"|"submit"|"approve"){
    if(!row)return;
    if(action!=="save"&&dirty){setError("Save your latest changes before submitting or approving this section.");return;}
    setBusy(true);setError("");setNotice("");
    try {await api("/api/staff/finance/setup",{action,section:selected,version:row.version,...(action==="save"?{payload:financeSetupDraft(selected,form)}:{})});
      const setup=await reload();setForm(setup.sections.find(item=>item.section===selected)?.draft||{});
      setRevising(false);
      setNotice(action==="save"?"Draft saved. Submit when the section is complete.":action==="submit"?"Submitted for independent review.":"Configuration section approved.");}
    catch(cause){setError((cause as Error).message);}finally{setBusy(false);}
  }
  async function createAccount(){
    setBusy(true);setError("");setNotice("");
    try{await api("/api/staff/accounting",{action:"account.create",...account});
      setAccountData(await api<AccountsData>("/api/staff/accounting"));
      setAccount({code:"",name:"",class:account.class});setCreatingAccount(false);
      setNotice("Account created. Choose it in the setup fields below; your section edits are retained.");
    }catch(cause){setError((cause as Error).message);}finally{setBusy(false);}
  }
  function control(field:Field,value:unknown,onChange:(value:unknown)=>void){
    const id=`setup-${selected}-${field.key}`;
    const kind=field.kind||"text";
    const expectedClass=field.accountClass ?? financeSetupAccountClass(selected,field.key);
    const accountOptions=accountData?.accounts.filter(item=>item.active&&(!expectedClass||item.class===expectedClass))||[];
    return <label key={id} htmlFor={id} className={styles.field}><span>{field.label}</span>
      {kind==="boolean"?<select id={id} aria-label={field.label} disabled={!editable||busy} value={typeof value==="boolean"?String(value):""} onChange={event=>onChange(event.target.value===""?undefined:event.target.value==="true")}><option value="">Choose</option><option value="true">Yes</option><option value="false">No</option></select>
      :kind==="role"?<select id={id} aria-label={field.label} disabled={!editable||busy} value={Array.isArray(value)?String(value[0]||""):""} onChange={event=>onChange(event.target.value?[event.target.value]:[])}><option value="">Choose a role</option>{roleOptions.map(option=><option key={option} value={option}>{option.replaceAll("_"," ")}</option>)}</select>
      :kind==="account"?<select id={id} aria-label={field.label} disabled={!editable||busy||!accountOptions.length} value={String(value||"")} onChange={event=>onChange(event.target.value)}><option value="">{accountOptions.length?"Choose an account":`No active ${expectedClass||"ledger"} accounts — add one first`}</option>{accountOptions.map(item=><option value={item.id} key={item.id}>{item.code} · {item.name} ({item.class})</option>)}</select>
      :kind==="select"?<select id={id} aria-label={field.label} disabled={!editable||busy} value={String(value??"")} onChange={event=>onChange(field.key==="yearStartMonth"?(event.target.value?Number(event.target.value):undefined):event.target.value)}><option value="">Choose</option>{field.options?.map(option=><option key={option} value={option}>{field.key==="yearStartMonth"?new Intl.DateTimeFormat("en-IN",{month:"long"}).format(new Date(2000,Number(option)-1,1)):option}</option>)}</select>
      :kind==="lines"?<textarea id={id} aria-label={field.label} disabled={!editable||busy} rows={4} value={Array.isArray(value)?value.join("\n"):""} onChange={event=>onChange(event.target.value.split("\n").map(item=>item.trim()).filter(Boolean))} />
      :<input id={id} aria-label={field.label} disabled={!editable||busy} type={kind==="date"?"date":kind==="number"?"number":"text"} min={kind==="number"?0:undefined}
        value={typeof value==="string"||typeof value==="number"?value:""}
        onChange={event=>onChange(kind==="number"?(event.target.value===""?undefined:Number(event.target.value)):event.target.value)} />}</label>;
  }
  if(!data||!accountData)return <div className={styles.state} role={error?"alert":"status"}>{error||"Loading finance setup…"}{error&&<button type="button" onClick={()=>{setError("");reload().catch(cause=>setError((cause as Error).message));}}>Try again</button>}</div>;
  const definition=financeSetupSections.find(item=>item.key===selected)!;
  const repeater=repeaters[selected];
  return <section className={styles.setup} data-finance-setup aria-label="Finance setup">
    <header className={styles.header}><div><p className={styles.eyebrow}>First-time finance setup</p><h2>Configure the association</h2>
      <p>Create your accounting periods and ledger accounts in Accounting first. Then save each section, submit it, and have another authorized person approve it.</p></div>
      <div className={styles.progress}><strong>{data.readiness.approved} / {data.readiness.required}</strong><span>sections approved</span></div></header>
    <p className={styles.gate}><b>Saving all 12 sections does not activate finance.</b> Each section needs independent approval. Then use Accounting → Source-to-ledger control to request a separate activation review. Eligible sources become draft journals and still need approval and posting. Report previews need accountant review before official use.</p>
    <div className={styles.grid}><nav className={styles.steps} aria-label="Finance setup sections">
      {financeSetupSections.map((item,index)=>{const status=data.sections.find(row=>row.section===item.key)?.status||"draft";
        return <button type="button" key={item.key} aria-current={selected===item.key?"step":undefined} onClick={()=>choose(item.key)}>
          <span className={styles.stepNumber}>{String(index+1).padStart(2,"0")}</span><span><b>{item.title}</b><small>{status}</small></span></button>;})}
    </nav><section className={styles.panel}><div className={styles.panelHead}><div><p className={styles.eyebrow}>Section {financeSetupSections.findIndex(item=>item.key===selected)+1} of {financeSetupSections.length}</p>
      <h3>{definition.title}</h3><p>{definition.description}</p></div><span className={styles.status}>{row?.status}</span></div>
      {notice&&<p role="status" className={styles.success}>{notice}</p>}{error&&<p role="alert" className={styles.error}>{error}</p>}
      {(["opening","mapping","banking"] as FinanceSetupSection[]).includes(selected)&&<section className={styles.repeater} aria-label="Setup ledger accounts">
        <h4>Ledger accounts for this section</h4>
        <p className={styles.hint}>{accountData.accounts.some(item=>item.active)?"Choose active accounts below. Mappings show only the account class that can be used.":"No active ledger accounts exist yet. Create the accounts approved by your accountant before completing this section."} Membership, event, other income and refunds use income accounts; expenses use expense accounts; bank, cash and settlement use asset accounts.</p>
        {data.permissions.configure?<><button type="button" disabled={busy} onClick={()=>setCreatingAccount(true)}>Add ledger account</button>
          {creatingAccount&&<div className={styles.fields}>
            <label className={styles.field}>Account code<input disabled={busy} maxLength={32} value={account.code} onChange={event=>setAccount({...account,code:event.target.value})}/></label>
            <label className={styles.field}>Account name<input disabled={busy} maxLength={160} value={account.name} onChange={event=>setAccount({...account,name:event.target.value})}/></label>
            <label className={styles.field}>Account class<select disabled={busy} value={account.class} onChange={event=>setAccount({...account,class:event.target.value})}>{["asset","liability","fund","income","expense"].map(kind=><option key={kind}>{kind}</option>)}</select></label>
            <div><button type="button" disabled={busy||!account.code.trim()||!account.name.trim()} onClick={createAccount}>Create ledger account</button></div>
          </div>}</>:<p className={styles.hint}>Ask a finance administrator with accounting configuration access to create the missing ledger accounts.</p>}
      </section>}
      {selected==="fiscal"&&<p className={styles.hint}>Create matching accounting periods in the Accounting tab before submitting this section.</p>}
      {selected==="tax"&&<p className={styles.hint}>Rates are basis points: 900 = 9%. GST component rates are validated together. Additional voucher rates use percentages, such as a rate confirmed by your accountant; no sample rates are prefilled. Withholding is entered as a confirmed amount and basis, not inferred from sample thresholds. This setting does not certify tax applicability.</p>}
      {selected==="approvals"&&<p className={styles.hint}>This records the proposed hierarchy. Current server permissions stay enforced until a separate approved activation step.</p>}
      {selected==="opening"&&<p className={styles.hint}>Opening lines are a reviewed configuration proposal. They are not posted to the ledger automatically.</p>}
      <div className={styles.fields}>{fields[selected].filter(field=>!(selected==="tax"&&(((field.key==="gstin"||field.key==="homeStateCode"||field.key.endsWith("RateBps")&&field.key!=="tdsRateBps")&&form.gstApplicable!==true)||(field.key==="tdsRateBps"&&form.tdsApplicable!==true))))
        .map(field=>control(field,form[field.key],value=>update(field.key,value)))}</div>
      {repeater&&<section className={styles.repeater}><div className={styles.repeatHead}><h4>{repeater.title}</h4><button type="button" disabled={!editable||busy} onClick={()=>update(repeater.key,[...array(repeater.key),{}])}>Add row</button></div>
        {array(repeater.key).length===0?<p className={styles.hint}>No rows added.</p>:array(repeater.key).map((item,index)=><div className={styles.repeatRow} key={index}>
          <div className={styles.repeatFields}>{repeater.columns.filter(field=>!(selected==="banking"&&item.kind!=="bank"&&(field.key==="last4"||field.key==="ifsc")))
            .map(field=>control({...field,key:`${index}-${field.key}`},item[field.key],value=>update(repeater.key,array(repeater.key).map((row,i)=>i===index?{...row,[field.key]:value}:row))))}</div>
          <button type="button" disabled={!editable||busy} onClick={()=>update(repeater.key,array(repeater.key).filter((_,i)=>i!==index))}>Remove row</button></div>)}</section>}
      <div className={styles.actions}>
        {dirty&&<p className={styles.hint} role="status">Unsaved changes. Save the section before submitting. Create any unfinished ledger account first.</p>}
        {data.permissions.configure&&row?.status==="approved"&&!revising&&<button type="button" onClick={()=>setRevising(true)}>Revise approved section</button>}
        {editable&&<button type="button" disabled={busy} onClick={()=>run("save")}>Save draft</button>}
        {data.permissions.configure&&row?.status==="draft"&&row.preparedBy===data.actorId&&<button type="button" disabled={busy||dirty} onClick={()=>run("submit")}>Submit for review</button>}
        {data.permissions.review&&row?.status==="submitted"&&row.preparedBy!==data.actorId&&<button type="button" disabled={busy} onClick={()=>run("approve")}>Approve section</button>}
      </div>
      {row?.approved&&<p className={styles.hint}>An earlier approved version is retained for audit. Saving a revision changes this section back to draft and locks its readiness until another review.</p>}
    </section></div>{dialog}
  </section>;
}
