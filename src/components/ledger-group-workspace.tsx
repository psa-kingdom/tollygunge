"use client";
import { useEffect, useState } from "react";
import { api } from "./operations-client";
import styles from "./ledger-review.module.css";
type Account = { id: string; code: string; name: string; class: string };
type Group = { id: string; name: string; class: string; parent_id: string | null; description: string; active: boolean; version: number };
type Profile = { account_id: string; group_id: string | null; purpose: string; version: number };
type Data = { groups: Group[]; profiles: Profile[] };
const blank = { name: "", class: "expense", description: "", parentId: "", active: true };
export function LedgerGroupWorkspace({ accounts, configure, onChanged, onDirty }: { accounts: Account[]; configure: boolean; onChanged: () => void; onDirty?: (dirty: boolean) => void }) {
  const [data, setData] = useState<Data>(), [error, setError] = useState(""), [message, setMessage] = useState(""), [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Group | null>(null), [form, setForm] = useState(blank);
  const [selected, setSelected] = useState(""), [profile, setProfile] = useState({ groupId: "", purpose: "", version: 0 });
  const savedProfile = data?.profiles.find(item => item.account_id === selected);
  const dirty = JSON.stringify(form) !== JSON.stringify(editing ? { name: editing.name, class: editing.class, description: editing.description, parentId: editing.parent_id ?? "", active: editing.active } : blank) ||
    !!selected && (profile.groupId !== (savedProfile?.group_id ?? "") || profile.purpose !== (savedProfile?.purpose ?? ""));
  useEffect(() => { onDirty?.(dirty); return () => onDirty?.(false); }, [dirty, onDirty]);
  async function reload() { const result = await api<Data>("/api/staff/accounting/groups"); setData(result); return result; }
  useEffect(() => { let active = true; api<Data>("/api/staff/accounting/groups").then(result => { if (active) setData(result); }).catch(cause => { if (active) setError(cause.message); }); return () => { active = false; }; }, []);
  async function save(body: object, message: string) {
    setBusy(true); setError(""); setMessage("");
    try { await api("/api/staff/accounting/groups", body); const result = await reload();
      if (selected) { const saved = result.profiles.find(item => item.account_id === selected); setProfile({ groupId: saved?.group_id ?? "", purpose: saved?.purpose ?? "", version: saved?.version ?? 0 }); }
      setEditing(null); setForm(blank); setMessage(message); onChanged();
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  const account = accounts.find(account => account.id === selected);
  return <section className={styles.panel} aria-label="Ledger groups and purposes"><header className={styles.heading}><div><h3>Ledger groups and purposes</h3><p>Create the groups your accounts need. Existing account classes and posted amounts stay intact.</p></div></header>
    {error && <p role="alert" className={styles.error}>{error} {!data && <button onClick={() => void reload().catch(cause => setError(cause.message))}>Retry</button>}</p>}
    {message && <p role="status">{message}</p>}
    {!data && !error && <p role="status">Loading ledger groups…</p>}
    {data && <>
      <div className={styles.stack}>{data.groups.map(group => <div className={styles.groupRow} key={group.id}><div><b>{group.name}</b><p>{group.class}{group.parent_id ? ` / ${data.groups.find(parent => parent.id === group.parent_id)?.name}` : ""}{!group.active ? " · archived" : ""}</p></div>{configure && <button disabled={busy} onClick={() => { setEditing(group); setForm({ name: group.name, class: group.class, description: group.description, parentId: group.parent_id ?? "", active: group.active }); }}>Edit {group.name}</button>}</div>)}</div>
      {!data.groups.length && <p>No custom groups yet. Existing accounts remain available without reassignment.</p>}
      {configure && <>
        <h4>{editing ? "Edit ledger group" : "New ledger group"}</h4><form onSubmit={event => { event.preventDefault(); void save({ action: "group.save", ...form, ...(editing ? { id: editing.id, version: editing.version } : {}) }, "Ledger group saved."); }}>
          <fieldset disabled={busy} className={styles.fields}><div className={styles.formGrid}>
            <label>Group name<input aria-label="Group name" required maxLength={120} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></label>
            <label>Underlying account class<select disabled={!!editing} value={form.class} onChange={event => setForm({ ...form, class: event.target.value, parentId: "" })}>{["asset", "liability", "fund", "income", "expense"].map(item => <option key={item}>{item}</option>)}</select></label>
            <label>Parent group (optional)<select value={form.parentId} onChange={event => setForm({ ...form, parentId: event.target.value })}><option value="">Top-level group</option>{data.groups.filter(group => group.active && group.class === form.class && group.id !== editing?.id).map(group => <option key={group.id} value={group.id}>{group.name}</option>)}</select></label>
            <label className={styles.wide}>Description<input maxLength={500} value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} /></label>
            {editing && <label>Group status<select value={String(form.active)} onChange={event => setForm({ ...form, active: event.target.value === "true" })}><option value="true">Active</option><option value="false">Archived</option></select></label>}
          </div><div className={styles.actions}><button className={styles.primary}>Save ledger group</button>{editing && <button type="button" onClick={() => { setEditing(null); setForm(blank); }}>Cancel group editing</button>}</div></fieldset>
        </form>
        <h4>Classify an existing account</h4><form onSubmit={event => { event.preventDefault(); void save({ action: "profile.save", accountId: selected, ...profile }, "Account group and purpose saved. Posted balances are unchanged."); }}>
          <fieldset disabled={busy} className={styles.fields}><div className={styles.formGrid}>
            <label>Ledger account<select aria-label="Ledger account" required value={selected} onChange={event => { setSelected(event.target.value); const saved = data.profiles.find(item => item.account_id === event.target.value); setProfile({ groupId: saved?.group_id ?? "", purpose: saved?.purpose ?? "", version: saved?.version ?? 0 }); }}><option value="">Choose an account</option>{accounts.map(account => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}</select></label>
            <label>Account group<select disabled={!account} value={profile.groupId} onChange={event => setProfile({ ...profile, groupId: event.target.value })}><option value="">Ungrouped</option>{data.groups.filter(group => group.active && group.class === account?.class).map(group => <option key={group.id} value={group.id}>{group.name}</option>)}</select></label>
            <label>Purpose / reporting label<input maxLength={160} value={profile.purpose} onChange={event => setProfile({ ...profile, purpose: event.target.value })} /></label>
          </div><button disabled={!selected} className={styles.primary}>Save account classification</button></fieldset>
        </form>
      </>}
    </>}
  </section>;
}
