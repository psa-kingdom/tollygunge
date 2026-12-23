"use client";

import { useEffect, useState } from "react";
import { calculateVoucher, rupeesToPaise, percentageToBps, type VoucherInput } from "@/domain/accounting-voucher";
import { rupees } from "@/domain/finance";
import { api } from "./operations-client";
import { useUnsavedProfile } from "./use-unsaved-profile";
import styles from "./ledger-review.module.css";

type Account = { id: string; code: string; name: string; class: string; active: boolean };
type Period = { id: string; code: string; status: string };
type Editing = { id: string; version: number; period_id: string; entry_date: string; narration: string; voucher: VoucherInput };
type Item = { accountId: string; description: string; amount: string; rate: string };
const blankItem = (): Item => ({ accountId: "", description: "", amount: "", rate: "0" });
const blank = { kind: "expense", periodId: "", entryDate: "", narration: "", reference: "", counterAccountId: "", taxMode: "none", inclusive: false, recoverable: undefined as boolean | undefined,
  taxOne: "", taxTwo: "", withholding: "0", withholdingAccountId: "", withholdingNote: "", rounding: "none", roundingAccountId: "", documentIds: [] as string[] };

export function AccountingVoucherBuilder({ accounts, periods, editing, onSaved, onCancel, onDirty }: {
  accounts: Account[]; periods: Period[]; editing?: Editing | null; onSaved: () => Promise<void>; onCancel: () => void; onDirty?: (dirty: boolean) => void;
}) {
  const initial = editing ? { ...blank, ...editing.voucher, periodId: editing.period_id, entryDate: editing.entry_date, narration: editing.narration,
    taxOne: editing.voucher.taxAccountIds[0] ?? "", taxTwo: editing.voucher.taxAccountIds[1] ?? "", withholding: (editing.voucher.withholdingPaise / 100).toFixed(2) } : blank;
  const initialItems = editing ? editing.voucher.items.map(item => ({ accountId: item.accountId, description: item.description, amount: (item.amountPaise / 100).toFixed(2), rate: String(item.rateBps / 100) })) : [blankItem()];
  const [form, setForm] = useState(initial), [items, setItems] = useState<Item[]>(initialItems);
  const [preview, setPreview] = useState<ReturnType<typeof calculateVoucher>>(), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [documents, setDocuments] = useState<{ id: string; narration: string; reference: string; status: string }[]>([]), [documentError, setDocumentError] = useState("");
  const [clean, setClean] = useState(JSON.stringify([initial, initialItems]));
  const dirty = JSON.stringify([form, items]) !== clean;
  const { guard, dialog } = useUnsavedProfile(dirty, !onDirty);
  useEffect(() => { onDirty?.(dirty); return () => onDirty?.(false); }, [dirty, onDirty]);
  useEffect(() => {
    let active = true;
    api<{ documents: typeof documents }>("/api/staff/finance/documents").then(data => { if (active) setDocuments(data.documents.filter(document => document.status === "approved")); })
      .catch(() => { if (active) setDocumentError("Approved supporting documents could not be loaded. Retry by reopening Accounting; the voucher can still be prepared without a document link."); });
    return () => { active = false; };
  }, []);
  function change(patch: Partial<typeof form>) { setForm(value => ({ ...value, ...patch })); setPreview(undefined); setError(""); }
  function update(index: number, patch: Partial<Item>) { setItems(value => value.map((item, i) => i === index ? { ...item, ...patch } : item)); setPreview(undefined); setError(""); }
  function input() {
    return { kind: form.kind, counterAccountId: form.counterAccountId, reference: form.reference, taxMode: form.taxMode, inclusive: form.inclusive, recoverable: form.taxMode === "none" || form.kind === "income" ? false : form.recoverable,
      taxAccountIds: form.taxMode === "none" ? [] : [form.taxOne, ...(form.taxMode === "split" ? [form.taxTwo] : [])].filter(Boolean),
      withholdingPaise: rupeesToPaise(form.withholding, true), withholdingAccountId: form.withholdingAccountId, withholdingNote: form.withholdingNote,
      rounding: form.rounding, roundingAccountId: form.roundingAccountId, documentIds: form.documentIds,
      items: items.map(item => ({ accountId: item.accountId, description: item.description, amountPaise: rupeesToPaise(item.amount), rateBps: form.taxMode === "none" ? 0 : percentageToBps(item.rate) })) };
  }
  async function run(save: boolean) {
    setBusy(true); setError("");
    try {
      const voucher = input();
      const result = await api<ReturnType<typeof calculateVoucher>>("/api/staff/accounting/vouchers", { action: save ? "save" : "preview", voucher, periodId: form.periodId, entryDate: form.entryDate, narration: form.narration, ...(editing ? { id: editing.id, version: editing.version } : {}) });
      if (!save) setPreview(result);
      else { setClean(JSON.stringify([form, items])); await onSaved(); if (!editing) { setForm(blank); setItems([blankItem()]); setClean(JSON.stringify([blank, [blankItem()]])); setPreview(undefined); } }
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  const active = accounts.filter(account => account.active);
  const options = (allowed: string[]) => <><option value="">Choose a ledger</option>{active.filter(account => allowed.includes(account.class)).map(account => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}</>;
  const taxClass = form.kind === "expense" ? "asset" : "liability";
  return <section className={styles.panel} aria-label="Voucher preparation">
    <header className={styles.heading}><div><h3>{editing ? "Revise voucher" : "Prepare a voucher"}</h3><p>Itemise an expense or income, check its account entries, then save a draft for independent review.</p></div><span>{editing ? "Revision" : "Draft first"}</span></header>
    <form onSubmit={event => { event.preventDefault(); void run(false); }}>
      <fieldset disabled={busy} className={styles.fields}>
        <div className={styles.formGrid}>
          <label>Voucher type<select value={form.kind} onChange={event => { change({ kind: event.target.value, counterAccountId: "", taxOne: "", taxTwo: "", withholdingAccountId: "" }); setItems([blankItem()]); }}><option value="expense">Expense</option><option value="income">Income</option></select></label>
          <label>Accounting period<select aria-label="Accounting period" required disabled={!!editing} value={form.periodId} onChange={event => change({ periodId: event.target.value })}><option value="">Choose an open period</option>{periods.filter(period => period.status === "open").map(period => <option key={period.id} value={period.id}>{period.code}</option>)}</select></label>
          <label>Voucher date<input aria-label="Voucher date" required type="date" value={form.entryDate} onChange={event => change({ entryDate: event.target.value })} /></label>
          <label>Invoice / external reference<input value={form.reference} maxLength={120} onChange={event => change({ reference: event.target.value })} /></label>
          <label>Counterparty / cash / bank ledger<select aria-label="Counterparty / cash / bank ledger" required value={form.counterAccountId} onChange={event => change({ counterAccountId: event.target.value })}>{options(["asset", "liability"])}</select></label>
          <label>GST treatment<select value={form.taxMode} onChange={event => change({ taxMode: event.target.value })}><option value="none">Non-GST</option><option value="split">CGST + SGST / UTGST</option><option value="igst">IGST</option></select></label>
        </div>
        {form.taxMode !== "none" && <div className={styles.formGrid}>
          <label>Item amounts<select value={String(form.inclusive)} onChange={event => change({ inclusive: event.target.value === "true" })}><option value="false">Exclude GST</option><option value="true">Include GST</option></select></label>
          {form.kind === "expense" && <label>GST treatment in accounts<select required aria-label="GST treatment in accounts" value={form.recoverable === undefined ? "" : String(form.recoverable)} onChange={event => change({ recoverable: event.target.value === "" ? undefined : event.target.value === "true" })}><option value="">Choose the reviewed treatment</option><option value="true">Input tax credit, subject to review</option><option value="false">Include tax in expense cost</option></select></label>}
          {(form.kind === "income" || form.recoverable) && <><label>{form.taxMode === "split" ? "CGST ledger" : "IGST ledger"}<select value={form.taxOne} onChange={event => change({ taxOne: event.target.value })}>{options([taxClass])}</select></label>
            {form.taxMode === "split" && <label>SGST / UTGST ledger<select value={form.taxTwo} onChange={event => change({ taxTwo: event.target.value })}>{options([taxClass])}</select></label>}</>}
        </div>}
        <div className={styles.itemHeading}><h4>Line items</h4><button type="button" disabled={items.length >= 25} onClick={() => { setItems([...items, blankItem()]); setPreview(undefined); }}>Add item</button></div>
        {items.map((item, index) => <div className={styles.item} key={index}>
          <label>Ledger {index + 1}<select aria-label={`Ledger ${index + 1}`} required value={item.accountId} onChange={event => update(index, { accountId: event.target.value })}>{options([form.kind])}</select></label>
          <label>Description {index + 1}<input aria-label={`Description ${index + 1}`} required maxLength={300} value={item.description} onChange={event => update(index, { description: event.target.value })} /></label>
          <label>Amount ₹ {index + 1}<input aria-label={`Amount ₹ ${index + 1}`} required inputMode="decimal" value={item.amount} onChange={event => update(index, { amount: event.target.value })} /></label>
          {form.taxMode !== "none" && <label>GST % {index + 1}<input inputMode="decimal" value={item.rate} onChange={event => update(index, { rate: event.target.value })} /></label>}
          <button type="button" aria-label={`Remove item ${index + 1}`} disabled={items.length === 1} onClick={() => { setItems(items.filter((_, i) => i !== index)); setPreview(undefined); }}>Remove</button>
        </div>)}
        <details className={styles.details}><summary>Rounding, withholding and supporting documents</summary>
          <div className={styles.formGrid}>
            <label>Rounding<select value={form.rounding} onChange={event => change({ rounding: event.target.value })}><option value="none">Keep invoice paise</option><option value="nearest">Nearest rupee</option><option value="up">Round up to rupee</option><option value="down">Round down to rupee</option></select></label>
            <label>Rounding ledger<select value={form.roundingAccountId} onChange={event => change({ roundingAccountId: event.target.value })}>{options(["income", "expense"])}</select></label>
            <label>Confirmed withholding ₹<input inputMode="decimal" value={form.withholding} onChange={event => change({ withholding: event.target.value })} /></label>
            <label>Withholding ledger<select value={form.withholdingAccountId} onChange={event => change({ withholdingAccountId: event.target.value })}>{options([form.kind === "expense" ? "liability" : "asset"])}</select></label>
            <label className={styles.wide}>Withholding basis / source<input value={form.withholdingNote} maxLength={300} onChange={event => change({ withholdingNote: event.target.value })} /></label>
            <label className={styles.wide}>Approved supporting documents<select multiple value={form.documentIds} onChange={event => change({ documentIds: Array.from(event.target.selectedOptions, option => option.value) })}>{documents.map(document => <option key={document.id} value={document.id}>{document.reference || document.id.slice(0, 8)} · {document.narration}</option>)}</select></label>
          </div><p>Upload bills and evidence in Finance → Documents. Only independently approved documents can be linked here. Withholding is a confirmed input; no legal thresholds or retrospective deductions are guessed.</p>
          {documentError && <p role="status">{documentError}</p>}
        </details>
        <label className={styles.narration}>Narration<input aria-label="Narration" required minLength={3} maxLength={1000} value={form.narration} onChange={event => change({ narration: event.target.value })} /></label>
        <div className={styles.actions}><button className={styles.primary} type="submit">{busy ? "Working…" : "Preview account entries"}</button>
          <button type="button" disabled={!preview || busy} onClick={() => void run(true)}>Save draft voucher</button>
          {editing && <button type="button" onClick={() => guard(onCancel)}>Cancel revision</button>}</div>
      </fieldset>
    </form>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {preview && <section className={styles.preview} aria-label="Voucher account preview"><h4>Account entry preview</h4>
      <p>Base {rupees(preview.basePaise)} · GST {rupees(preview.taxPaise)} · Rounding {rupees(preview.roundingPaise)} · Total {rupees(preview.totalPaise)} · Net settlement {rupees(preview.netPaise)}</p>
      <div className={styles.tableWrap}><table><thead><tr><th>Account</th><th>Memo</th><th>Debit ₹</th><th>Credit ₹</th></tr></thead><tbody>{preview.lines.map((line, index) => <tr key={index}><td>{accounts.find(account => account.id === line.accountId)?.name}</td><td>{line.memo}</td><td>{rupees(line.debitPaise)}</td><td>{rupees(line.creditPaise)}</td></tr>)}</tbody></table></div>
      <p>Balanced draft. Saving does not post it or move money. Taxed vouchers require a current approved tax setup before independent approval.</p>
    </section>}
    {dialog}
  </section>;
}
