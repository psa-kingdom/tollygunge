"use client";
import { useEffect, useState } from "react";
import { LedgerMasterProfile } from "./ledger-master-profile";
import { api } from "./operations-client";
import type { LedgerBook } from "@/domain/ledger-system";
import styles from "./unified-ledger-workspace.module.css";
type Master = {
  id: string;
  code: string;
  name: string;
  class: string;
  group_name: string;
  tags: string[];
  active?: boolean;
  status: string;
  details: Record<string, string>;
};
type Payload = {
  name: string;
  groupName: string;
  tags: string[];
  details: Record<string, string>;
  active: boolean;
};
type Revision = {
  id: string;
  account_id: string;
  code: string;
  payload: Payload;
  status: string;
  version: number;
  created_by: string;
  base_version: number;
};
export function LedgerMasterAmendments({
  book,
  accounts,
  actorId,
  permissions,
  onChanged,
  onDirty,
}: {
  book: LedgerBook;
  accounts: Master[];
  actorId: string;
  permissions: { prepare: boolean; review: boolean };
  onChanged: () => Promise<void>;
  onDirty: (value: boolean) => void;
}) {
  const [rows, setRows] = useState<Revision[]>([]),
    [editing, setEditing] = useState<Revision>(),
    [accountId, setAccount] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false);
  const blank = {
    name: "",
    groupName: "",
    tags: "",
    address: "",
    gstin: "",
    pan: "",
    active: true,
  };
  const [form, setForm] = useState(blank),
    [changed, setChanged] = useState(false);
  const [profile, setProfile] = useState<Record<string, string>>({});
  const path = "/api/staff/ledger/account-revisions?book=" + book;
  useEffect(() => {
    let active = true;
    api<{ revisions: Revision[] }>(path)
      .then((r) => {
        if (active) setRows(r.revisions);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [path]);
  useEffect(() => {
    onDirty(changed);
    return () => onDirty(false);
  }, [changed, onDirty]);
  function load(id: string, p: Payload) {
    setAccount(id);
    setProfile(p.details);
    setForm({
      name: p.name,
      groupName: p.groupName,
      tags: p.tags.join(", "),
      active: p.active,
      address: p.details.address || "",
      gstin: p.details.gstin || "",
      pan: p.details.pan || "",
    });
    setChanged(true);
  }
  async function run(action: string, row?: Revision) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(path, {
        action,
        id: row?.id ?? editing?.id,
        version: row?.version ?? editing?.version ?? 0,
        accountId,
        payload: {
          name: form.name,
          groupName: form.groupName,
          tags: form.tags
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean),
          active: form.active,
          details: {
            ...profile,
            address: form.address,
            gstin: form.gstin,
            pan: form.pan,
          },
        },
        reason,
      });
      setRows((await api<{ revisions: Revision[] }>(path)).revisions);
      await onChanged();
      if (action === "save") {
        setEditing(undefined);
        setAccount("");
        setForm(blank);
        setProfile({});
        setChanged(false);
      }
      setNotice(
        action === "approve"
          ? "Reviewed amendment applied. Original vouchers retain their saved account details."
          : `Master amendment ${action === "save" ? "draft saved" : action === "submit" ? "submitted" : action === "return" ? "returned" : "rejected"}.`,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Reviewed master amendments" className={styles.panel}>
      <h4>Changes to approved masters</h4>
      <p className={styles.note}>
        Propose a name, tag, contact or availability change. The current master
        remains in use until a different reviewer approves. Account code and
        class stay fixed.
      </p>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className={styles.success}>
          {notice}
        </p>
      )}
      {permissions.prepare && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run("save");
          }}
        >
          <fieldset disabled={busy}>
            <div className={styles.fields}>
              <label>
                Approved master to amend
                <select
                  aria-label="Approved master to amend"
                  required
                  disabled={!!editing}
                  value={accountId}
                  onChange={(e) => {
                    setEditing(undefined);
                    const a = accounts.find((x) => x.id === e.target.value);
                    if (a)
                      load(a.id, {
                        name: a.name,
                        groupName: a.group_name,
                        tags: a.tags,
                        details: a.details,
                        active: a.active !== false,
                      });
                    else {
                      setAccount("");
                      setChanged(false);
                    }
                  }}
                >
                  <option value="">Choose a reviewed master</option>
                  {accounts
                    .filter((x) => x.status === "approved")
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} · {a.name}
                      </option>
                    ))}
                </select>
              </label>
              {(
                [
                  "name",
                  "groupName",
                  "tags",
                  "address",
                  "gstin",
                  "pan",
                ] as const
              ).map((key) => (
                <label key={key}>
                  {
                    {
                      name: "Proposed name",
                      groupName: "Proposed group / purpose",
                      tags: "Proposed tags, separated by commas",
                      address: "Proposed address",
                      gstin: "Proposed GSTIN",
                      pan: "Proposed PAN",
                    }[key]
                  }
                  <input
                    aria-label={key === "name" ? "Proposed name" : undefined}
                    required={key === "name"}
                    value={form[key]}
                    maxLength={1000}
                    onChange={(e) => {
                      setForm({ ...form, [key]: e.target.value });
                      setChanged(true);
                    }}
                  />
                </label>
              ))}
              <label>
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(e) => {
                    setForm({ ...form, active: e.target.checked });
                    setChanged(true);
                  }}
                />
                Available for new vouchers
              </label>
            </div>
            <LedgerMasterProfile
              value={profile}
              onChange={(v) => {
                setProfile(v);
                setChanged(true);
              }}
              billingAddress={form.address}
            />
            <button disabled={!accountId || !changed}>
              Save amendment draft
            </button>
          </fieldset>
        </form>
      )}
      {permissions.review && (
        <label>
          Amendment review reason
          <input value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
      )}
      {rows.map((row) => (
        <article className={styles.queueItem} key={row.id}>
          <h4>
            {row.code} · {row.payload.name}
          </h4>
          <p>
            {row.status} · based on master version {row.base_version} ·{" "}
            {row.payload.active ? "Available" : "Archived for new vouchers"}
          </p>
          <details>
            <summary>Proposed details</summary>
            <p>
              {row.payload.groupName} · {row.payload.tags.join(", ")}
            </p>
            <p>
              {Object.values(row.payload.details).filter(Boolean).join(" · ")}
            </p>
          </details>
          <div className={styles.actions}>
            {permissions.prepare &&
              row.created_by === actorId &&
              ["draft", "returned"].includes(row.status) && (
                <>
                  <button
                    disabled={busy || changed}
                    onClick={() => void run("submit", row)}
                  >
                    Submit amendment
                  </button>
                  <button
                    disabled={busy || changed}
                    onClick={() => {
                      setEditing(row);
                      load(row.account_id, row.payload);
                    }}
                  >
                    Edit amendment
                  </button>
                </>
              )}
            {permissions.review &&
              row.created_by !== actorId &&
              row.status === "submitted" && (
                <>
                  <button
                    disabled={busy || changed}
                    onClick={() => void run("approve", row)}
                  >
                    Approve amendment
                  </button>
                  <button
                    disabled={busy || changed || reason.trim().length < 3}
                    onClick={() => void run("return", row)}
                  >
                    Return amendment
                  </button>
                  <button
                    disabled={busy || changed || reason.trim().length < 3}
                    onClick={() => void run("reject", row)}
                  >
                    Reject amendment
                  </button>
                </>
              )}
          </div>
        </article>
      ))}
    </section>
  );
}
