"use client";
import { useEffect, useState } from "react";
import { api } from "./operations-client";
import { ledgerAmount, type LedgerBook } from "@/domain/ledger-system";
import styles from "./unified-ledger-workspace.module.css";
type Period = {
  id: string;
  code: string;
  starts_on: string;
  ends_on: string;
  status: string;
  version: number;
  created_by: string;
  requested_by: string;
  close_snapshot?: {
    totals: { vouchers: number; debit_paise: string; credit_paise: string };
    balances: { code: string; name: string; balance_paise: string }[];
  };
};
type Data = {
  periods: Period[];
  actorId: string;
  permissions: { configure: boolean; review: boolean };
  history: {
    period_id: string;
    action: string;
    reason: string;
    recorded_at: string;
  }[];
};
export function LedgerPeriods({
  book,
  onDirty,
}: {
  book: LedgerBook;
  onDirty: (dirty: boolean) => void;
}) {
  const path = "/api/staff/ledger/periods?book=" + book;
  const [data, setData] = useState<Data>(),
    [form, setForm] = useState({ code: "", startsOn: "", endsOn: "" }),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const dirty = !!(form.code || form.startsOn || form.endsOn || reason);
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);
  useEffect(() => {
    let active = true;
    api<Data>(path)
      .then((d) => {
        if (active) setData(d);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [path]);
  async function run(action: string, row?: Period) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(path, {
        action,
        id: row?.id,
        version: row?.version,
        ...form,
        reason,
      });
      setData(await api<Data>(path));
      setReason("");
      if (action === "create") setForm({ code: "", startsOn: "", endsOn: "" });
      setNotice(
        "Period decision saved. Current controls and history have refreshed.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className={styles.panel}
      aria-label="Financial periods and closing"
    >
      <h3>Periods & closing</h3>
      <p className={styles.note}>
        Open a reviewed period before preparing vouchers. Closing first resolves
        pending vouchers, owned posting-required sources and documents. A
        different reviewer approves closing or reopening; closed balances remain
        in the audit snapshot.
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
      {!data && !error && <p role="status">Loading financial periods…</p>}
      {data?.permissions.configure && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run("create");
          }}
        >
          <fieldset disabled={busy}>
            <div className={styles.fields}>
              <label>
                Period code
                <input
                  required
                  value={form.code}
                  maxLength={60}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                />
              </label>
              <label>
                Starts on
                <input
                  required
                  type="date"
                  value={form.startsOn}
                  onChange={(e) =>
                    setForm({ ...form, startsOn: e.target.value })
                  }
                />
              </label>
              <label>
                Ends on
                <input
                  required
                  type="date"
                  value={form.endsOn}
                  onChange={(e) => setForm({ ...form, endsOn: e.target.value })}
                />
              </label>
            </div>
            <button>Create period draft</button>
          </fieldset>
        </form>
      )}
      {data && (
        <label>
          Period decision reason
          <input
            value={reason}
            maxLength={1000}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
      )}
      <div className={styles.queue}>
        {data?.periods.map((row) => (
          <article key={row.id}>
            <h4>{row.code}</h4>
            <p>
              {row.starts_on} to {row.ends_on} ·{" "}
              {row.status.replaceAll("_", " ")} · version {row.version}
            </p>
            <div className={styles.actions}>
              {data.permissions.configure &&
                ["draft", "returned"].includes(row.status) &&
                row.created_by === data.actorId && (
                  <button
                    disabled={busy}
                    onClick={() => void run("submit", row)}
                  >
                    Submit period
                  </button>
                )}
              {data.permissions.review &&
                row.status === "submitted" &&
                row.requested_by !== data.actorId && (
                  <>
                    <button
                      disabled={busy}
                      onClick={() => void run("approve", row)}
                    >
                      Open period
                    </button>
                    <button
                      disabled={busy || reason.trim().length < 3}
                      onClick={() => void run("return", row)}
                    >
                      Return period
                    </button>
                    <button
                      disabled={busy || reason.trim().length < 3}
                      onClick={() => void run("reject", row)}
                    >
                      Reject period
                    </button>
                  </>
                )}
              {data.permissions.configure && row.status === "open" && (
                <button
                  disabled={busy || reason.trim().length < 3}
                  onClick={() => void run("close.request", row)}
                >
                  Request closing
                </button>
              )}
              {data.permissions.configure && row.status === "closed" && (
                <button
                  disabled={busy || reason.trim().length < 3}
                  onClick={() => void run("reopen.request", row)}
                >
                  Request reopening
                </button>
              )}
              {data.permissions.review &&
                row.requested_by !== data.actorId &&
                row.status === "close_requested" && (
                  <>
                    <button
                      disabled={busy}
                      onClick={() => void run("close.approve", row)}
                    >
                      Approve closing
                    </button>
                    <button
                      disabled={busy || reason.trim().length < 3}
                      onClick={() => void run("close.return", row)}
                    >
                      Return closing request
                    </button>
                  </>
                )}
              {data.permissions.review &&
                row.requested_by !== data.actorId &&
                row.status === "reopen_requested" && (
                  <>
                    <button
                      disabled={busy || reason.trim().length < 3}
                      onClick={() => void run("reopen.approve", row)}
                    >
                      Approve reopening
                    </button>
                    <button
                      disabled={busy || reason.trim().length < 3}
                      onClick={() => void run("reopen.return", row)}
                    >
                      Keep period closed
                    </button>
                  </>
                )}
            </div>
            {row.close_snapshot && (
              <details>
                <summary>Closing snapshot</summary>
                <p>
                  {row.close_snapshot.totals.vouchers} posted vouchers; debit
                  INR {ledgerAmount(row.close_snapshot.totals.debit_paise)},
                  credit INR{" "}
                  {ledgerAmount(row.close_snapshot.totals.credit_paise)}.
                </p>
                <div className={styles.table}>
                  <table>
                    <thead>
                      <tr>
                        <th>Account</th>
                        <th>Closing INR</th>
                      </tr>
                    </thead>
                    <tbody>
                      {row.close_snapshot.balances.map((b) => (
                        <tr key={b.code}>
                          <td>
                            {b.code} · {b.name}
                          </td>
                          <td className={styles.amount}>
                            {ledgerAmount(b.balance_paise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
            <details>
              <summary>Period review history</summary>
              <ol>
                {data.history
                  .filter((h) => h.period_id === row.id)
                  .map((h, i) => (
                    <li key={i}>
                      {h.action} ·{" "}
                      {new Date(h.recorded_at).toLocaleString("en-IN")}{" "}
                      {h.reason}
                    </li>
                  ))}
              </ol>
            </details>
          </article>
        ))}
      </div>
      {data && !data.periods.length && (
        <p>No periods yet. Create a draft and have another reviewer open it.</p>
      )}
    </section>
  );
}
