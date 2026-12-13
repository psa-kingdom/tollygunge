"use client";

import { useEffect, useState } from "react";
import { rupees } from "@/domain/finance";
import { api } from "./operations-client";
import styles from "./accounting-workspace.module.css";

type Source = {id:string;source_kind:"finance_entry"|"membership_payment";kind:string;source_date:string;label:string;amount_paise:string;event_id:string|null};
type Control = {state:"disabled"|"pending"|"enabled";prepared_by:string|null;approved_by:string|null;version:number};
type PostingData = {control:Control;readiness:{approved:number;required:number;ready:boolean;active:boolean};sources:Source[];actorId:string;
  permissions:{configure:boolean;review:boolean;prepare:boolean}};
type Period = {id:string;code:string;starts_on:string;ends_on:string;status:string};

export function SourcePostingWorkspace({periods,onChange}:{periods:Period[];onChange:()=>Promise<void>}) {
  const [data,setData]=useState<PostingData>();
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [reason,setReason]=useState("");
  const [query,setQuery]=useState("");
  async function reload(){setData(await api<PostingData>("/api/staff/accounting/posting"));}
  useEffect(()=>{let active=true;api<PostingData>("/api/staff/accounting/posting")
    .then(value=>{if(active)setData(value);}).catch(cause=>{if(active)setError((cause as Error).message);});
    return()=>{active=false;};},[]);
  async function run(body:Record<string,unknown>,success:string){
    setBusy(true);setError("");setMessage("");
    try{await api("/api/staff/accounting/posting",body);await Promise.all([reload(),onChange()]);setMessage(success);}
    catch(cause){setError((cause as Error).message);}
    finally{setBusy(false);}
  }
  if(!data)return <section className={styles.panel} aria-label="Source posting control"><h3>Source posting</h3>
    <p role={error?"alert":"status"}>{error||"Loading source posting control…"}</p>{error&&<button onClick={()=>{setError("");reload().catch(cause=>setError((cause as Error).message));}}>Try again</button>}</section>;
  const active=data.readiness.active;
  const sources=data.sources.filter(source=>`${source.label} ${source.kind} ${source.source_date}`.toLowerCase().includes(query.toLowerCase()));
  return <section className={styles.panel} aria-label="Source posting control">
    <h3>Source-to-ledger control</h3><p>Approved operational sources can become linked draft journals only after reviewed setup is independently activated. They still require journal approval and posting.</p>
    <p className={styles.note}>Control: <b>{active?"Active":data.control.state==="enabled"?"Locked after setup changed":data.control.state}</b> · {data.readiness.approved}/{data.readiness.required} sections approved.
      {data.control.state==="enabled"&&!active&&" A setup revision closed the gate; disable and request review again."}</p>
    {message&&<p className={styles.success} role="status">{message}</p>}{error&&<p className={styles.error} role="alert">{error}</p>}
    <div className={styles.actions}>
      {data.permissions.configure&&data.control.state==="disabled"&&<button disabled={busy||!data.readiness.ready} onClick={()=>run({action:"activation.request",version:data.control.version},"Activation requested for independent review.")}>Request activation</button>}
      {data.permissions.review&&data.control.state==="pending"&&data.control.prepared_by!==data.actorId&&<button disabled={busy} onClick={()=>run({action:"activation.approve",version:data.control.version},"Source posting activated for the reviewed setup versions.")}>Approve activation</button>}
      {(data.permissions.configure||data.permissions.review)&&data.control.state!=="disabled"&&<><input aria-label="Reason to disable source posting" placeholder="Reason to disable" maxLength={1000} value={reason} onChange={event=>setReason(event.target.value)} />
        <button disabled={busy||reason.trim().length<3} onClick={()=>run({action:"activation.disable",version:data.control.version,note:reason},"Source posting disabled.")}>Disable posting</button></>}
    </div>
    <h3>Eligible sources</h3><p>Approved, nonlegacy event and other entries plus confirmed membership payments. Existing active and posted links are excluded.</p>
    <div className={styles.formGrid}><label>Search sources<input value={query} onChange={event=>setQuery(event.target.value)} placeholder="Name, type or date" /></label></div>
    {sources.length?<div className={styles.tableWrap}><table><thead><tr><th>Source</th><th>Date</th><th>Type</th><th>Amount</th><th>Period</th><th>Action</th></tr></thead><tbody>{sources.map(source=>{
      const period=periods.find(item=>item.status==="open"&&source.source_date>=item.starts_on&&source.source_date<=item.ends_on);
      return <tr key={`${source.source_kind}:${source.id}`}><td><b>{source.label}</b></td><td>{source.source_date}</td>
        <td>{source.source_kind==="membership_payment"?"Membership":source.event_id?"Event":"Other"} · {source.kind}</td>
        <td>{rupees(Number(source.amount_paise))}</td><td>{period?.code||"No open period"}</td>
        <td>{data.permissions.prepare?<button disabled={busy||!active||!period} onClick={()=>run({action:"source.prepare",sourceKind:source.source_kind,sourceId:source.id,periodId:period!.id},"Linked journal draft prepared. Review it in the queue above.")}>Prepare journal</button>:"—"}</td></tr>;
    })}</tbody></table></div>:<p className={styles.empty}>No eligible source records match this search. Approved sources appear here when available.</p>}
  </section>;
}
