"use client";
import { useEffect, useState } from "react";
import { api } from "./operations-client";
import { rupees } from "@/domain/finance";
import styles from "./ledger-review.module.css";
type Balance = { id: string; code: string; name: string; class: string; group_name: string | null; purpose: string | null; opening_paise: string; debit_paise: string; credit_paise: string };
type Entry = { id: string; entry_date: string; narration: string; memo?: string; status: string; kind?: string; period_code?: string; debit_paise: string; credit_paise: string; running_paise?: string; line_number?: number };
type Report = { basis: string; balances: Balance[]; rows: Entry[]; hasMore: boolean };
const signed = (paise: bigint) => `${rupees(Number(paise < BigInt(0) ? -paise : paise))} ${paise < BigInt(0) ? "Cr" : paise > BigInt(0) ? "Dr" : ""}`;
export function LedgerReviewWorkspace({ accounts, periods, revision = 0 }: { accounts: { id: string; code: string; name: string }[]; periods: { id: string; code: string }[]; revision?: number }) {
  const [mode, setMode] = useState("balances"), [filters, setFilters] = useState({ from: "", to: "", periodId: "", accountId: "", status: "posted" });
  const [applied, setApplied] = useState(filters), [page, setPage] = useState(0), [loaded, setLoaded] = useState<{ key: string; data?: Report; error?: string }>(), [retry, setRetry] = useState(0), [query, setQuery] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [downloadFailure, setDownloadFailure] = useState<{ key: string; message: string }>();
  const params = new URLSearchParams({ mode, ...applied, page: String(page) }).toString();
  const requestKey = `${params}|${revision}|${retry}`;
  const data = loaded?.key === requestKey ? loaded.data : undefined;
  const error = (loaded?.key === requestKey ? loaded.error : "") || (downloadFailure?.key === requestKey ? downloadFailure.message : "");
  useEffect(() => {
    let active = true;
    if (mode === "statement" && !applied.accountId) return;
    api<Report>(`/api/staff/accounting/reports?${params}`).then(result => { if (active) setLoaded({ key: requestKey, data: result }); }).catch(cause => { if (active) setLoaded({ key: requestKey, error: cause.message }); });
    return () => { active = false; };
  }, [params, requestKey, mode, applied.accountId]);
  async function download() {
    setDownloading(true); setDownloadFailure(undefined);
    try {
      const response = await fetch(`/api/staff/accounting/reports?${params}&format=xlsx&q=${encodeURIComponent(mode === "balances" ? query : "")}`);
      if (!response.ok) { const result = await response.json(); throw Error(result.error || "Report download failed."); }
      const url = URL.createObjectURL(await response.blob()), link = document.createElement("a");
      link.href = url; link.download = `TPA-${mode}-${applied.from || "all"}-${applied.to || "all"}.xlsx`; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) { setDownloadFailure({ key: requestKey, message: (cause as Error).message }); }
    finally { setDownloading(false); }
  }
  return <section className={styles.panel} aria-label="Ledger and daybook review"><header className={styles.heading}><div><h3>Ledger and daybook review</h3><p>Inspect posted balances, open an account statement or review vouchers by date and status.</p></div></header>
    <div className={styles.tabs} role="group" aria-label="Ledger report type">{[["balances", "Ledger balances"], ["statement", "Account statement"], ["daybook", "Daybook"]].map(([key, name]) => <button key={key} aria-pressed={mode === key} onClick={() => { setMode(key); setPage(0); }}>{name}</button>)}</div>
    <form onSubmit={event => { event.preventDefault(); setApplied(filters); setPage(0); setRetry(value => value + 1); }}><div className={styles.formGrid}>
      <label>Report from<input type="date" value={filters.from} onChange={event => setFilters({ ...filters, from: event.target.value })} /></label>
      <label>Report to<input type="date" value={filters.to} onChange={event => setFilters({ ...filters, to: event.target.value })} /></label>
      <label>Report period<select value={filters.periodId} onChange={event => setFilters({ ...filters, periodId: event.target.value })}><option value="">All accounting periods</option>{periods.map(period => <option key={period.id} value={period.id}>{period.code}</option>)}</select></label>
      {mode !== "daybook" && <label>Report account<select value={filters.accountId} onChange={event => setFilters({ ...filters, accountId: event.target.value })}><option value="">{mode === "statement" ? "Choose an account" : "All ledger accounts"}</option>{accounts.map(account => <option value={account.id} key={account.id}>{account.code} · {account.name}</option>)}</select></label>}
      {mode === "daybook" && <label>Voucher status<select aria-label="Voucher status" value={filters.status} onChange={event => setFilters({ ...filters, status: event.target.value })}>{["posted", "all", "draft", "submitted", "returned", "approved", "rejected"].map(status => <option key={status} value={status}>{status === "all" ? "All statuses, including proposals" : status}</option>)}</select></label>}
      {mode === "balances" && <label>Find a ledger or group<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>}
    </div><button className={styles.primary}>Apply report filters</button></form>
    {error && <p role="alert" className={styles.error}>{error} <button onClick={() => setRetry(value => value + 1)}>Retry report</button></p>}
    {mode === "statement" && !applied.accountId ? <p>Choose a ledger account and apply the report filters.</p> : !data && !error ? <p role="status">Loading ledger report…</p> : null}
    {data && <><p>{data.basis}</p><button disabled={downloading} onClick={() => void download()}>{downloading ? "Preparing Excel…" : "Download this report as Excel"}</button>
      <div className={styles.tableWrap}><table><thead><tr>{(mode === "balances" ? ["Ledger", "Group / purpose", "Opening", "Debit", "Credit", "Closing"] : mode === "statement" ? ["Date / journal", "Narration / memo", "Debit", "Credit", "Running balance"] : ["Date / journal", "Voucher / narration", "Status", "Debit", "Credit"]).map(header => <th key={header}>{header}</th>)}</tr></thead>
        <tbody>{mode === "balances" ? data.balances.filter(row => `${row.code} ${row.name} ${row.group_name ?? ""} ${row.purpose ?? ""}`.toLowerCase().includes(query.toLowerCase())).map(row => <tr key={row.id}><td><b>{row.code}</b> {row.name}<br />{row.class}</td><td>{row.group_name || "Ungrouped"}{row.purpose && <><br />{row.purpose}</>}</td><td className={styles.amount}>{signed(BigInt(row.opening_paise))}</td><td className={styles.amount}>{rupees(Number(row.debit_paise))}</td><td className={styles.amount}>{rupees(Number(row.credit_paise))}</td><td className={styles.amount}>{signed(BigInt(row.opening_paise) + BigInt(row.debit_paise) - BigInt(row.credit_paise))}</td></tr>)
          : data.rows.map(row => <tr key={`${row.id}:${row.line_number ?? 0}`}><td>{row.entry_date}<br /><small>{row.id.slice(0, 8)}</small></td><td>{row.kind && <b>{row.kind} · </b>}{row.narration}{row.memo && <><br />{row.memo}</>}</td>{mode === "daybook" && <td>{row.status}</td>}<td className={styles.amount}>{rupees(Number(row.debit_paise))}</td><td className={styles.amount}>{rupees(Number(row.credit_paise))}</td>{mode === "statement" && <td className={styles.amount}>{signed(BigInt(row.running_paise!))}</td>}</tr>)}</tbody></table></div>
      {(mode === "balances" ? !data.balances.length : !data.rows.length) && <p>No records match these filters.</p>}
      {mode !== "balances" && <div className={styles.actions}><button disabled={page === 0} onClick={() => setPage(value => value - 1)}>Previous page</button><span>Page {page + 1}</span><button disabled={!data.hasMore} onClick={() => setPage(value => value + 1)}>Next page</button></div>}
    </>}
  </section>;
}
