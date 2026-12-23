"use client";

import { useEffect, useState } from "react";
import { rupees } from "@/domain/finance";
import { api } from "./operations-client";
import { SourcePostingWorkspace } from "./source-posting-workspace";
import styles from "./accounting-workspace.module.css";
import { AccountingVoucherBuilder } from "./accounting-voucher-builder";
import { LedgerGroupWorkspace } from "./ledger-group-workspace";
import { LedgerReviewWorkspace } from "./ledger-review-workspace";
import type { VoucherInput } from "@/domain/accounting-voucher";

type Account = { id: string; code: string; name: string; class: string; active: boolean };
type Period = { id: string; code: string; starts_on: string; ends_on: string; status: string };
type Journal = { voucher?: VoucherInput; id: string; period_id:string; entry_date: string; narration: string; status: string; version: number; created_by: string; approved_by: string | null; reversal_of:string|null; source_kind:string|null; period_code: string; debit_paise: string; credit_paise: string };
type JournalLine = { journal_id: string; line_number: number; account_id:string; account_code: string; account_name: string; debit_paise: string; credit_paise: string; memo: string };
type ReviewNote = {journal_id:string;action:string;actor_id:string;note:string;recorded_at:string};
type TrialRow = { id: string; code: string; name: string; class: string; debit_paise: string; credit_paise: string };
type ReportRow = { period_id:string; account_id:string; code:string; name:string; class:"income"|"expense"; debit_paise:string; credit_paise:string };
type Data = { accounts: Account[]; periods: Period[]; journals: Journal[]; lines: JournalLine[]; trial: TrialRow[]; reportRows:ReportRow[]; reviewNotes:ReviewNote[]; actorId: string; permissions: { prepare: boolean; review: boolean; post: boolean; configure: boolean } };
type Line = { accountId: string; side: "debit" | "credit"; amount: string; memo: string };
const newLine = (side: Line["side"]): Line => ({ accountId: "", side, amount: "", memo: "" });
const money = (value: string) => rupees(Number(value));
function toPaise(value: string) {
  const normalized = value.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) throw new Error("Enter amounts as rupees with up to two decimal places.");
  const [rupee, fraction = ""] = normalized.split(".");
  const amount = Number(rupee) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("Journal amounts must be positive and within the supported range.");
  return amount;
}

export function AccountingWorkspace({ onDirty }: { onDirty?: (dirty: boolean) => void } = {}) {
  const [data, setData] = useState<Data>();
  const [voucherEditing, setVoucherEditing] = useState<(Journal & { voucher: VoucherInput }) | null>(null);
  const [revision, setRevision] = useState(0), [voucherDirty, setVoucherDirty] = useState(false), [groupDirty, setGroupDirty] = useState(false);
  useEffect(() => { onDirty?.(voucherDirty || groupDirty); return () => onDirty?.(false); }, [voucherDirty, groupDirty, onDirty]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [account, setAccount] = useState({ code: "", name: "", class: "asset" });
  const [period, setPeriod] = useState({ code: "", startsOn: "", endsOn: "" });
  const [draft, setDraft] = useState({ periodId: "", entryDate: "", narration: "" });
  const [lines, setLines] = useState<Line[]>([newLine("debit"), newLine("credit")]);
  const [editing,setEditing]=useState<Journal|null>(null);
  const [reversalTarget,setReversalTarget]=useState<Journal|null>(null);
  const [reversal,setReversal]=useState({periodId:"",entryDate:"",narration:""});
  const [reviewReasons,setReviewReasons]=useState<Record<string,string>>({});
  const [reportPeriod,setReportPeriod]=useState("");
  async function reload() { setData(await api<Data>("/api/staff/accounting")); setRevision(value => value + 1); }
  useEffect(() => { let active = true; api<Data>("/api/staff/accounting")
    .then(result => { if (active) setData(result); })
    .catch(cause => { if (active) setError((cause as Error).message); });
    return () => { active = false; }; }, []);
  async function run(body: Record<string, unknown>, success: string) {
    setBusy(true); setError(""); setMessage("");
    try { await api("/api/staff/accounting", body); await reload(); setMessage(success); return true; }
    catch (cause) { setError((cause as Error).message); return false; }
    finally { setBusy(false); }
  }
  if (!data && !error) return <p className={styles.state} role="status">Loading accounting workspace…</p>;
  if (!data) return <div className={styles.state} role="alert"><strong>Accounting is unavailable.</strong><p>{error}</p><button onClick={() => { setError(""); reload().catch(cause => setError((cause as Error).message)); }}>Try again</button></div>;
  const openPeriods = data.periods.filter(item => item.status === "open");
  const activeAccounts = data.accounts.filter(item => item.active);
  const postedTrial = data.trial.filter(row => row.debit_paise !== "0" || row.credit_paise !== "0");
  const trialDebit = postedTrial.reduce((sum, row) => sum + BigInt(row.debit_paise), BigInt(0));
  const trialCredit = postedTrial.reduce((sum, row) => sum + BigInt(row.credit_paise), BigInt(0));
  const selectedPeriod=reportPeriod || data.periods[0]?.id || "";
  const reportRows=data.reportRows.filter(row => row.period_id===selectedPeriod);
  const income=reportRows.filter(row => row.class==="income");
  const expenditure=reportRows.filter(row => row.class==="expense");
  const incomeTotal=income.reduce((sum,row) => sum+BigInt(row.credit_paise)-BigInt(row.debit_paise),BigInt(0));
  const expenseTotal=expenditure.reduce((sum,row) => sum+BigInt(row.debit_paise)-BigInt(row.credit_paise),BigInt(0));
  return <section className={styles.workspace} data-accounting-workspace aria-label="Accounting workspace">
    <header className={styles.header}><div><p className={styles.eyebrow}>Accounting · posted basis</p><h2>Ledger workspace</h2>
      <p>Prepare balanced manual journals, review them independently, then post to the ledger.</p></div></header>
    <p className={styles.note}>Operational records enter the ledger only through the reviewed source posting control and an independently approved journal. Reports here remain analytical previews.</p>
    {message && <p className={styles.success} role="status">{message}</p>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    <nav className="workspace-section-nav" aria-label="Accounting tools">{data.permissions.prepare && <a href="#voucher-preparation">Vouchers</a>}<a href="#ledger-review">Ledger &amp; daybook</a><a href="#ledger-groups">Groups &amp; purposes</a>{data.permissions.prepare && <a href="#manual-journals">Manual journals</a>}</nav>
    {data.permissions.prepare && <div id="voucher-preparation" className={styles.tool}><AccountingVoucherBuilder key={voucherEditing?.id ?? "new"} accounts={data.accounts} periods={data.periods} editing={voucherEditing} onDirty={setVoucherDirty}
      onCancel={() => setVoucherEditing(null)} onSaved={async () => { await reload(); setVoucherEditing(null); setMessage("Draft voucher saved. Submit it from the journal queue for independent review."); }} /></div>}
    <div id="ledger-review" className={styles.tool}><LedgerReviewWorkspace accounts={data.accounts} periods={data.periods} revision={revision} /></div>
    <div id="ledger-groups" className={styles.tool}><LedgerGroupWorkspace accounts={data.accounts} configure={data.permissions.configure} onDirty={setGroupDirty} onChanged={() => setRevision(value => value + 1)} /></div>
    <div className={styles.grid}>
      <section className={styles.panel}>
        <h3>Trial balance</h3><p>Posted journal lines only · debit and credit in INR</p>
        {postedTrial.length ? <div className={styles.tableWrap}><table><thead><tr><th>Account</th><th>Class</th><th>Debit</th><th>Credit</th></tr></thead><tbody>
          {postedTrial.map(row => <tr key={row.id}><td><b>{row.code}</b> {row.name}</td><td>{row.class}</td><td>{money(row.debit_paise)}</td><td>{money(row.credit_paise)}</td></tr>)}
          <tr className={styles.total}><td colSpan={2}>Total</td><td>{money(String(trialDebit))}</td><td>{money(String(trialCredit))}</td></tr>
        </tbody></table></div> : <p className={styles.empty}>No posted journals yet. The trial balance will appear after review and posting.</p>}
      </section>
      <section className={styles.panel}><h3>Journal queue</h3><p>Maker and checker actions remain distinct.</p>
        {data.journals.length ? <div className={styles.queue}>{data.journals.map(journal => <article key={journal.id} className={styles.journal}>
          <div><b>{journal.narration}</b><span className={styles.status}>{journal.status}</span></div>
          <small>{journal.entry_date} · {journal.period_code} · {money(journal.debit_paise)} debit / {money(journal.credit_paise)} credit{journal.reversal_of ? " · linked reversal" : ""}{journal.source_kind ? ` · ${journal.source_kind.replaceAll("_"," ")} link` : ""}</small>
          <details className={styles.detail}><summary>Review account lines</summary><div className={styles.tableWrap}><table><thead><tr><th>Account</th><th>Memo</th><th>Debit</th><th>Credit</th></tr></thead><tbody>
            {data.lines.filter(line => line.journal_id === journal.id).map(line => <tr key={line.line_number}><td><b>{line.account_code}</b> {line.account_name}</td><td>{line.memo || "—"}</td><td>{money(line.debit_paise)}</td><td>{money(line.credit_paise)}</td></tr>)}
          </tbody></table></div>{data.reviewNotes.filter(note => note.journal_id===journal.id).map((note,index) => <p key={index}><b>{note.action}:</b> {note.note}</p>)}</details>
          {journal.voucher && <p>{journal.voucher.kind} voucher · {journal.voucher.reference || "No external reference"} · GST: {journal.voucher.taxMode} · {journal.voucher.inclusive ? "Tax-inclusive items" : "Tax-exclusive items"}</p>}
          <div className={styles.actions}>
            {data.permissions.prepare && journal.created_by === data.actorId && ["draft","returned"].includes(journal.status) && <><button disabled={busy} onClick={() => run({action:"journal.submit",id:journal.id,version:journal.version},"Journal submitted for independent review.")}>Submit</button>
              {journal.voucher && <button disabled={busy} onClick={() => { setVoucherEditing({ ...journal, voucher: journal.voucher! }); document.getElementById("voucher-preparation")?.scrollIntoView(); }}>Revise voucher</button>}
              {!journal.source_kind && !journal.voucher && <button disabled={busy} onClick={() => {setEditing(journal);setDraft({periodId:journal.period_id,entryDate:journal.entry_date,narration:journal.narration});
                setLines(data.lines.filter(line => line.journal_id===journal.id).map(line => ({accountId:line.account_id,side:BigInt(line.debit_paise)>0?"debit":"credit",amount:(Number(BigInt(line.debit_paise)>0?line.debit_paise:line.credit_paise)/100).toFixed(2),memo:line.memo})));}}>Revise</button>}</>}
            {data.permissions.review && journal.created_by !== data.actorId && journal.status === "submitted" && <button disabled={busy} onClick={() => run({action:"journal.approve",id:journal.id,version:journal.version},"Journal approved.")}>Approve</button>}
            {data.permissions.review && journal.created_by !== data.actorId && journal.status === "submitted" && <><input aria-label={`Review reason for ${journal.narration}`} placeholder="Reason for return or rejection" maxLength={1000} value={reviewReasons[journal.id] || ""} onChange={event => setReviewReasons({...reviewReasons,[journal.id]:event.target.value})} />
              <button disabled={busy || (reviewReasons[journal.id] || "").trim().length<3} onClick={() => run({action:"journal.return",id:journal.id,version:journal.version,note:reviewReasons[journal.id]},"Journal returned for revision.")}>Return</button>
              <button disabled={busy || (reviewReasons[journal.id] || "").trim().length<3} onClick={() => run({action:"journal.reject",id:journal.id,version:journal.version,note:reviewReasons[journal.id]},"Journal rejected with a recorded reason.")}>Reject</button></>}
            {data.permissions.post && journal.status === "approved" && <button disabled={busy} onClick={() => run({action:"journal.post",id:journal.id,version:journal.version},"Journal posted to the ledger.")}>Post</button>}
            {data.permissions.prepare && journal.status === "posted" && !journal.reversal_of && !data.journals.some(item => item.reversal_of===journal.id) && <button disabled={busy} onClick={() => {setReversalTarget(journal);setReversal({periodId:openPeriods[0]?.id || "",entryDate:"",narration:`Reversal of ${journal.narration}`});}}>Prepare reversal</button>}
          </div>
        </article>)}</div> : <p className={styles.empty}>No manual journals have been prepared.</p>}
      </section>
    </div>
    {reversalTarget && data.permissions.prepare && <section className={styles.panel} aria-label="Prepare linked reversal">
      <h3>Prepare linked reversal</h3><p>Reverses every debit and credit of the posted journal. Account lines are fixed; an independent reviewer must approve this draft before posting.</p>
      <p className={styles.caption}>Original: {reversalTarget.narration} · {money(reversalTarget.debit_paise)}</p>
      <div className={styles.formGrid}><label>Open period<select value={reversal.periodId} onChange={event => setReversal({...reversal,periodId:event.target.value})}>
        <option value="">Choose an open period</option>{openPeriods.map(item => <option key={item.id} value={item.id}>{item.code} · {item.starts_on} to {item.ends_on}</option>)}</select></label>
        <label>Reversal date<input type="date" value={reversal.entryDate} onChange={event => setReversal({...reversal,entryDate:event.target.value})} /></label>
        <label className={styles.wide}>Narration<input maxLength={1000} value={reversal.narration} onChange={event => setReversal({...reversal,narration:event.target.value})} /></label></div>
      <div className={styles.actions}><button className={styles.primary} disabled={busy || !reversal.periodId || !reversal.entryDate} onClick={() => run({action:"journal.reverse",id:reversalTarget.id,version:reversalTarget.version,...reversal},"Linked reversal draft prepared.").then(saved => {if(saved)setReversalTarget(null);})}>Save reversal draft</button>
        <button type="button" disabled={busy} onClick={() => setReversalTarget(null)}>Cancel</button></div>
    </section>}
    <section className={styles.panel} aria-label="Income and expenditure preview">
      <h3>Income &amp; expenditure preview</h3><p>Posted journal movements only. This is an analytical preview, not an approved financial statement.</p>
      <div className={styles.formGrid}><label>Accounting period<select value={selectedPeriod} onChange={event => setReportPeriod(event.target.value)}>
        {!data.periods.length && <option value="">No accounting period yet</option>}
        {data.periods.map(item => <option key={item.id} value={item.id}>{item.code} · {item.starts_on} to {item.ends_on}</option>)}
      </select></label></div>
      {reportRows.length ? <div className={styles.tableWrap}><table><thead><tr><th>Account</th><th>Type</th><th>Net movement</th></tr></thead><tbody>
        {reportRows.map(row => <tr key={row.account_id}><td><b>{row.code}</b> {row.name}</td><td>{row.class}</td><td>{money(String(row.class==="income" ? BigInt(row.credit_paise)-BigInt(row.debit_paise) : BigInt(row.debit_paise)-BigInt(row.credit_paise)))}</td></tr>)}
        <tr className={styles.total}><td>Income</td><td></td><td>{money(String(incomeTotal))}</td></tr>
        <tr className={styles.total}><td>Expenditure</td><td></td><td>{money(String(expenseTotal))}</td></tr>
        <tr className={styles.total}><td>Movement surplus / (deficit)</td><td></td><td>{money(String(incomeTotal-expenseTotal))}</td></tr>
      </tbody></table></div> : <p className={styles.empty}>No posted income or expense lines for this period. Draft journals and operational documents are excluded.</p>}
    </section>
    <SourcePostingWorkspace periods={data.periods} onChange={reload} />
    {data.permissions.prepare && <section id="manual-journals" className={styles.panel}><h3>{editing ? "Revise journal" : "Prepare a manual journal"}</h3><p>Amounts are entered as rupees and stored as paise. Every entry must balance before it can be saved.</p>
      <div className={styles.formGrid}><label>Accounting period<select disabled={!!editing} value={draft.periodId} onChange={event => setDraft({...draft,periodId:event.target.value})}><option value="">Choose an open period</option>{openPeriods.map(item => <option key={item.id} value={item.id}>{item.code} · {item.starts_on} to {item.ends_on}</option>)}</select></label>
        <label>Entry date<input type="date" value={draft.entryDate} onChange={event => setDraft({...draft,entryDate:event.target.value})} /></label>
        <label className={styles.wide}>Narration<input value={draft.narration} maxLength={1000} onChange={event => setDraft({...draft,narration:event.target.value})} placeholder="Purpose and reference" /></label></div>
      {editing?.reversal_of ? <p className={styles.note}>Linked reversal lines are fixed to the original posted journal. You can revise its date and narration only.</p> : <div className={styles.lines}><div className={styles.lineHead}><b>Journal lines</b><button type="button" onClick={() => setLines([...lines,newLine("debit")])} disabled={lines.length >= 30}>Add line</button></div>
        {lines.map((line,index) => <div className={styles.line} key={index}>
          <select aria-label={`Account for line ${index+1}`} value={line.accountId} onChange={event => setLines(lines.map((item,i) => i === index ? {...item,accountId:event.target.value} : item))}><option value="">Select account</option>{activeAccounts.map(item => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select>
          <select aria-label={`Side for line ${index+1}`} value={line.side} onChange={event => setLines(lines.map((item,i) => i === index ? {...item,side:event.target.value as Line["side"]} : item))}><option value="debit">Debit</option><option value="credit">Credit</option></select>
          <input aria-label={`Amount for line ${index+1} in rupees`} inputMode="decimal" placeholder="₹ amount" value={line.amount} onChange={event => setLines(lines.map((item,i) => i === index ? {...item,amount:event.target.value} : item))} />
          <input aria-label={`Memo for line ${index+1}`} placeholder="Memo" value={line.memo} maxLength={300} onChange={event => setLines(lines.map((item,i) => i === index ? {...item,memo:event.target.value} : item))} />
          <button type="button" aria-label={`Remove line ${index+1}`} disabled={lines.length <= 2} onClick={() => setLines(lines.filter((_,i) => i !== index))}>×</button>
        </div>)}</div>}
      <button className={styles.primary} disabled={busy || !openPeriods.length || activeAccounts.length < 2} onClick={() => {
        try { const prepared = editing?.reversal_of ? [] : lines.map(line => { const amount = toPaise(line.amount); return { accountId:line.accountId,debitPaise:line.side === "debit" ? amount : 0,creditPaise:line.side === "credit" ? amount : 0,memo:line.memo }; });
          run({action:editing?"journal.update":"journal.create",...(editing?{id:editing.id,version:editing.version}:{}),periodId:draft.periodId,entryDate:draft.entryDate,narration:draft.narration,lines:prepared},"Draft journal saved.").then(saved => {if(saved){setEditing(null);setDraft({periodId:"",entryDate:"",narration:""});setLines([newLine("debit"),newLine("credit")]);}}); }
        catch (cause) { setError((cause as Error).message); }
      }}>{editing ? "Save revision" : "Save draft journal"}</button>
      {editing && <button type="button" disabled={busy} onClick={() => {setEditing(null);setDraft({periodId:"",entryDate:"",narration:""});setLines([newLine("debit"),newLine("credit")]);}}>Cancel revision</button>}
    </section>}
    {data.permissions.configure && <div className={styles.grid}>
      <section className={styles.panel}><h3>Chart of accounts</h3><p>Create accounts after the association approves its coding structure.</p>
        <div className={styles.formGrid}><label>Code<input value={account.code} maxLength={32} onChange={event => setAccount({...account,code:event.target.value})} /></label>
          <label>Name<input value={account.name} maxLength={160} onChange={event => setAccount({...account,name:event.target.value})} /></label>
          <label>Class<select value={account.class} onChange={event => setAccount({...account,class:event.target.value})}>{["asset","liability","fund","income","expense"].map(item => <option key={item}>{item}</option>)}</select></label></div>
        <button disabled={busy} onClick={() => run({action:"account.create",...account},"Account created.")}>Create account</button>
        <p className={styles.caption}>{data.accounts.length} accounts configured</p>
      </section>
      <section className={styles.panel}><h3>Financial periods</h3><p>Period boundaries cannot be edited after creation.</p>
        <div className={styles.formGrid}><label>Code<input value={period.code} maxLength={32} onChange={event => setPeriod({...period,code:event.target.value})} /></label>
          <label>Start<input type="date" value={period.startsOn} onChange={event => setPeriod({...period,startsOn:event.target.value})} /></label>
          <label>End<input type="date" value={period.endsOn} onChange={event => setPeriod({...period,endsOn:event.target.value})} /></label></div>
        <button disabled={busy} onClick={() => run({action:"period.create",...period},"Accounting period created.")}>Create period</button>
        <p className={styles.caption}>{data.periods.map(item => `${item.code} (${item.status})`).join(" · ") || "No periods configured"}</p>
      </section>
    </div>}
  </section>;
}
