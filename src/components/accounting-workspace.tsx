"use client";

import { useEffect, useState } from "react";
import { rupees } from "@/domain/finance";
import { api } from "./operations-client";
import styles from "./accounting-workspace.module.css";

type Account = { id: string; code: string; name: string; class: string; active: boolean };
type Period = { id: string; code: string; starts_on: string; ends_on: string; status: string };
type Journal = { id: string; entry_date: string; narration: string; status: string; version: number; created_by: string; approved_by: string | null; period_code: string; debit_paise: string; credit_paise: string };
type JournalLine = { journal_id: string; line_number: number; account_code: string; account_name: string; debit_paise: string; credit_paise: string; memo: string };
type TrialRow = { id: string; code: string; name: string; class: string; debit_paise: string; credit_paise: string };
type ReportRow = { period_id:string; account_id:string; code:string; name:string; class:"income"|"expense"; debit_paise:string; credit_paise:string };
type Data = { accounts: Account[]; periods: Period[]; journals: Journal[]; lines: JournalLine[]; trial: TrialRow[]; reportRows:ReportRow[]; actorId: string; permissions: { prepare: boolean; review: boolean; post: boolean; configure: boolean } };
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

export function AccountingWorkspace() {
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [account, setAccount] = useState({ code: "", name: "", class: "asset" });
  const [period, setPeriod] = useState({ code: "", startsOn: "", endsOn: "" });
  const [draft, setDraft] = useState({ periodId: "", entryDate: "", narration: "" });
  const [lines, setLines] = useState<Line[]>([newLine("debit"), newLine("credit")]);
  const [reportPeriod,setReportPeriod]=useState("");
  async function reload() { setData(await api<Data>("/api/staff/accounting")); }
  useEffect(() => { let active = true; api<Data>("/api/staff/accounting")
    .then(result => { if (active) setData(result); })
    .catch(cause => { if (active) setError((cause as Error).message); });
    return () => { active = false; }; }, []);
  async function run(body: Record<string, unknown>, success: string) {
    setBusy(true); setError(""); setMessage("");
    try { await api("/api/staff/accounting", body); await reload(); setMessage(success); }
    catch (cause) { setError((cause as Error).message); }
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
    <p className={styles.note}>Operational payment records are not automatically posted. Opening balances and source mappings need accountant approval.</p>
    {message && <p className={styles.success} role="status">{message}</p>}
    {error && <p className={styles.error} role="alert">{error}</p>}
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
          <small>{journal.entry_date} · {journal.period_code} · {money(journal.debit_paise)} debit / {money(journal.credit_paise)} credit</small>
          <details className={styles.detail}><summary>Review account lines</summary><div className={styles.tableWrap}><table><thead><tr><th>Account</th><th>Memo</th><th>Debit</th><th>Credit</th></tr></thead><tbody>
            {data.lines.filter(line => line.journal_id === journal.id).map(line => <tr key={line.line_number}><td><b>{line.account_code}</b> {line.account_name}</td><td>{line.memo || "—"}</td><td>{money(line.debit_paise)}</td><td>{money(line.credit_paise)}</td></tr>)}
          </tbody></table></div></details>
          <div className={styles.actions}>
            {data.permissions.prepare && journal.created_by === data.actorId && journal.status === "draft" && <button disabled={busy} onClick={() => run({action:"journal.submit",id:journal.id,version:journal.version},"Journal submitted for independent review.")}>Submit</button>}
            {data.permissions.review && journal.created_by !== data.actorId && journal.status === "submitted" && <button disabled={busy} onClick={() => run({action:"journal.approve",id:journal.id,version:journal.version},"Journal approved.")}>Approve</button>}
            {data.permissions.post && journal.status === "approved" && <button disabled={busy} onClick={() => run({action:"journal.post",id:journal.id,version:journal.version},"Journal posted to the ledger.")}>Post</button>}
          </div>
        </article>)}</div> : <p className={styles.empty}>No manual journals have been prepared.</p>}
      </section>
    </div>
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
    {data.permissions.prepare && <section className={styles.panel}><h3>Prepare a manual journal</h3><p>Amounts are stored in paise. Every entry must balance before it can be saved.</p>
      <div className={styles.formGrid}><label>Accounting period<select value={draft.periodId} onChange={event => setDraft({...draft,periodId:event.target.value})}><option value="">Choose an open period</option>{openPeriods.map(item => <option key={item.id} value={item.id}>{item.code} · {item.starts_on} to {item.ends_on}</option>)}</select></label>
        <label>Entry date<input type="date" value={draft.entryDate} onChange={event => setDraft({...draft,entryDate:event.target.value})} /></label>
        <label className={styles.wide}>Narration<input value={draft.narration} maxLength={1000} onChange={event => setDraft({...draft,narration:event.target.value})} placeholder="Purpose and reference" /></label></div>
      <div className={styles.lines}><div className={styles.lineHead}><b>Journal lines</b><button type="button" onClick={() => setLines([...lines,newLine("debit")])} disabled={lines.length >= 30}>Add line</button></div>
        {lines.map((line,index) => <div className={styles.line} key={index}>
          <select aria-label={`Account for line ${index+1}`} value={line.accountId} onChange={event => setLines(lines.map((item,i) => i === index ? {...item,accountId:event.target.value} : item))}><option value="">Select account</option>{activeAccounts.map(item => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</select>
          <select aria-label={`Side for line ${index+1}`} value={line.side} onChange={event => setLines(lines.map((item,i) => i === index ? {...item,side:event.target.value as Line["side"]} : item))}><option value="debit">Debit</option><option value="credit">Credit</option></select>
          <input aria-label={`Amount for line ${index+1} in rupees`} inputMode="decimal" placeholder="₹ amount" value={line.amount} onChange={event => setLines(lines.map((item,i) => i === index ? {...item,amount:event.target.value} : item))} />
          <input aria-label={`Memo for line ${index+1}`} placeholder="Memo" value={line.memo} maxLength={300} onChange={event => setLines(lines.map((item,i) => i === index ? {...item,memo:event.target.value} : item))} />
          <button type="button" aria-label={`Remove line ${index+1}`} disabled={lines.length <= 2} onClick={() => setLines(lines.filter((_,i) => i !== index))}>×</button>
        </div>)}</div>
      <button className={styles.primary} disabled={busy || !openPeriods.length || activeAccounts.length < 2} onClick={() => {
        try { const prepared = lines.map(line => { const amount = toPaise(line.amount); return { accountId:line.accountId,debitPaise:line.side === "debit" ? amount : 0,creditPaise:line.side === "credit" ? amount : 0,memo:line.memo }; });
          run({action:"journal.create",periodId:draft.periodId,entryDate:draft.entryDate,narration:draft.narration,lines:prepared},"Draft journal saved."); }
        catch (cause) { setError((cause as Error).message); }
      }}>Save draft journal</button>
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
