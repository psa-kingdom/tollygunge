"use client";
import { useEffect, useState } from "react";
import type { LedgerBook } from "@/domain/ledger-system";
import {
  ledgerOverviewMoney,
  type LedgerDestination,
} from "@/domain/ledger-overview";
import type { AutomaticTdsSnapshot } from "@/lib/ledger-automatic-tds";
import { rupeesToPaise } from "@/domain/accounting-voucher";
import { MasterSearch, type Account } from "./ledger-master-search";
import { LedgerAutomaticTdsFields } from "./ledger-automatic-tds-fields";
import { api } from "./operations-client";
import { useUnsavedProfile } from "./use-unsaved-profile";
import styles from "./unified-ledger-workspace.module.css";
type Paper = {
  id: string;
  version: number;
  status: string;
  created_by: string;
  treatment: string;
  treatment_note: string;
  recovery_account_id: string;
  tds_account_id: string;
  bank_account_id: string;
  journal_id: string;
  original_voucher_id: string;
  journal_status: string;
  original_status: string;
  proposal: { entryDate: string; narration: string; allocationKind?: string };
  calculation: AutomaticTdsSnapshot;
};
type Data = {
  workpapers: Paper[];
  accounts: Account[];
  actorId: string;
  permissions: { prepare: boolean; review: boolean };
};
export function LedgerTdsWorkpapers({
  book,
  onDirty,
  onOpen,
}: {
  book: LedgerBook;
  onDirty: (dirty: boolean) => void;
  onOpen: (destination: LedgerDestination) => void;
}) {
  const [data, setData] = useState<Data>(),
    [paper, setPaper] = useState<Paper>(),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [treatment, setTreatment] = useState("separate-recovery"),
    [note, setNote] = useState(""),
    [recovery, setRecovery] = useState(""),
    [tax, setTax] = useState(""),
    [bank, setBank] = useState(""),
    [clean, setClean] = useState(
      JSON.stringify(["separate-recovery", "", "", "", ""]),
    );
  const [advanceEventKey, setAdvanceEventKey] = useState("");
  const [allocation, setAllocation] = useState(false),
    [form, setForm] = useState({
      date: "",
      narration: "",
      kind: "advance",
      amount: "",
      tdsRuleId: "",
      tdsPayeeId: "",
      tdsEconomicReference: "",
      account: "",
    });
  const dirty =
    allocation ||
    JSON.stringify([treatment, note, recovery, tax, bank]) !== clean;
  const { guard, dialog } = useUnsavedProfile(dirty, false),
    path = `/api/staff/ledger/tds-workpapers?book=${book}`;
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);
  useEffect(() => {
    let active = true;
    api<Data>(path)
      .then((value) => {
        if (active) setData(value);
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [path]);
  function load(next?: Paper) {
    setPaper(next);
    setAllocation(false);
    const values = [
      next?.treatment ?? "separate-recovery",
      next?.treatment_note ?? "",
      next?.recovery_account_id ?? "",
      next?.tds_account_id ?? "",
      next?.bank_account_id ?? "",
    ];
    setTreatment(values[0]);
    setNote(values[1]);
    setRecovery(values[2]);
    setTax(values[3]);
    setBank(values[4]);
    setClean(JSON.stringify(values));
    setNotice("");
    setError("");
  }
  async function act(action: string) {
    setBusy(true);
    setError("");
    try {
      const result = await api<{ id: string; voucherId?: string }>(path, {
        action,
        id: paper?.id,
        version: paper?.version,
        treatment,
        treatmentNote: note,
        recoveryAccountId: recovery,
        tdsAccountId: tax,
        bankAccountId: bank,
        reason: note,
      });
      const next = await api<Data>(path);
      setData(next);
      load(next.workpapers.find((row) => row.id === result.id));
      setNotice(
        action === "resume"
          ? "Original voucher resumed with its retained tax treatment."
          : "Tax workpaper updated.",
      );
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const owns = paper?.created_by === data?.actorId,
    editable = owns && paper?.status === "draft" && data?.permissions.prepare,
    amount = (value: number | string) => ledgerOverviewMoney(String(value));
  return (
    <section aria-label="TDS workpapers">
      <header className={styles.sectionHeading}>
        <div>
          <h2>TDS workpapers</h2>
          <p className={styles.note}>
            Retain advances, earlier payments and reviewed recovery treatments.
            Every financial journal uses independent voucher review and posting.
          </p>
        </div>
        {data?.permissions.prepare && (
          <button
            type="button"
            onClick={() =>
              guard(() => {
                load();
                setAdvanceEventKey(crypto.randomUUID());
                setForm({
                  date: "",
                  narration: "",
                  kind: "advance",
                  amount: "",
                  tdsRuleId: "",
                  tdsPayeeId: "",
                  tdsEconomicReference: "",
                  account: "",
                });
                setAllocation(true);
              })
            }
          >
            New advance / payment
          </button>
        )}
      </header>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <div className={styles.workpaperLayout}>
        <aside aria-label="Retained tax workpapers">
          {data?.workpapers.length === 0 && (
            <p>No tax workpapers in this book.</p>
          )}
          {data?.workpapers.map((row) => (
            <button
              key={row.id}
              type="button"
              aria-pressed={paper?.id === row.id}
              onClick={() => guard(() => load(row))}
            >
              {row.proposal.narration} · {row.status}
              {row.journal_status ? ` / journal ${row.journal_status}` : ""}
            </button>
          ))}
        </aside>
        <div>
          {allocation ? (
            <form
              onSubmit={async (event) => {
                event.preventDefault();
                setBusy(true);
                setError("");
                try {
                  const result = await api<{ id: string }>(path, {
                    action: "create",
                    allocationKind: form.kind,
                    entryDate: form.date,
                    narration: form.narration,
                    voucher: {
                      kind: "expense",
                      taxMode: "none",
                      inclusive: false,
                      recoverable: false,
                      counterAccountId: form.tdsPayeeId,
                      withholdingPaise: 0,
                      rounding: "none",
                      documentIds: [],
                      items: [
                        {
                          accountId: form.account,
                          description: form.narration,
                          amountPaise: rupeesToPaise(form.amount),
                          rateBps: 0,
                        },
                      ],
                      automaticTds: {
                        enabled: true,
                        ruleId: form.tdsRuleId,
                        payeeAccountId: form.tdsPayeeId,
                        economicKey: form.tdsEconomicReference,
                        eventKey: advanceEventKey,
                        triggerDate: form.date,
                        triggerKind: form.kind,
                      },
                    },
                  });
                  const next = await api<Data>(path);
                  setData(next);
                  load(next.workpapers.find((row) => row.id === result.id));
                } catch (cause) {
                  setError((cause as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <h3>Advance / payment tax event</h3>
              <div className={styles.fields}>
                <label>
                  Trigger date
                  <input
                    required
                    type="date"
                    value={form.date}
                    onChange={(event) =>
                      setForm({ ...form, date: event.target.value })
                    }
                  />
                </label>
                <label>
                  Event type
                  <select
                    value={form.kind}
                    onChange={(event) =>
                      setForm({ ...form, kind: event.target.value })
                    }
                  >
                    <option value="advance">Advance</option>
                    <option value="payment">Payment allocation</option>
                  </select>
                </label>
                <label>
                  Narration
                  <input
                    required
                    value={form.narration}
                    onChange={(event) =>
                      setForm({ ...form, narration: event.target.value })
                    }
                  />
                </label>
                <label>
                  Gross base paid (₹)
                  <input
                    required
                    inputMode="decimal"
                    value={form.amount}
                    onChange={(event) =>
                      setForm({ ...form, amount: event.target.value })
                    }
                  />
                </label>
                <MasterSearch
                  book={book}
                  accounts={data?.accounts ?? []}
                  label="Related expense master"
                  classes={["expense"]}
                  value={form.account}
                  onChange={(account) => setForm({ ...form, account })}
                />
              </div>
              <LedgerAutomaticTdsFields
                book={book}
                date={form.date}
                accounts={data?.accounts ?? []}
                ruleId={form.tdsRuleId}
                payeeId={form.tdsPayeeId}
                economicReference={form.tdsEconomicReference}
                onChange={(patch) => setForm({ ...form, ...patch })}
                onSettings={() => onOpen({ module: "Settings", area: "tds" })}
              />
              <p className={styles.note}>
                Use the same economic reference when the invoice is credited.
                Allocate only the actual tax base; do not add invoice GST again.
              </p>
              <button disabled={busy} type="submit">
                Calculate and retain proposal
              </button>
            </form>
          ) : paper ? (
            <>
              <h3>{paper.proposal.narration}</h3>
              <p>
                {paper.proposal.entryDate} · {paper.calculation.payee.name} ·{" "}
                {paper.calculation.section}
              </p>
              <dl>
                <dt>Calculated withholding</dt>
                <dd>{amount(paper.calculation.withholdingPaise)}</dd>
                <dt>Earlier actual deductions</dt>
                <dd>{amount(paper.calculation.previousDeductedPaise)}</dd>
                <dt>Period tax base</dt>
                <dd>{amount(paper.calculation.periodBasePaise)}</dd>
              </dl>
              <details>
                <summary>Retained calculation and reviewed source</summary>
                <p className={styles.note}>{paper.calculation.basis}</p>
              </details>
              {paper.calculation.adjustmentReasons.map((reason) => (
                <p key={reason}>{reason}</p>
              ))}
              <fieldset disabled={!editable || busy}>
                <label>
                  Treatment
                  <select
                    value={treatment}
                    onChange={(event) => setTreatment(event.target.value)}
                  >
                    {paper.proposal.allocationKind ? (
                      <option value={paper.proposal.allocationKind}>
                        {paper.proposal.allocationKind}
                      </option>
                    ) : (
                      <>
                        <option value="separate-recovery">
                          Separate balanced recovery journal
                        </option>
                        <option value="reviewed-current-deduction">
                          Independent current-deduction exception
                        </option>
                      </>
                    )}
                  </select>
                </label>
                <label>
                  Treatment / recovery note
                  <textarea
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    minLength={20}
                  />
                </label>
                <MasterSearch
                  book={book}
                  accounts={data?.accounts ?? []}
                  classes={["asset", "liability"]}
                  label="Recovery / advance / settlement account"
                  value={recovery}
                  onChange={setRecovery}
                />
                <MasterSearch
                  book={book}
                  accounts={data?.accounts ?? []}
                  classes={["liability"]}
                  label="TDS payable account"
                  value={tax}
                  onChange={setTax}
                />
                {paper.proposal.allocationKind && (
                  <MasterSearch
                    book={book}
                    accounts={data?.accounts ?? []}
                    classes={["asset"]}
                    label="Actual bank account"
                    value={bank}
                    onChange={setBank}
                  />
                )}
              </fieldset>
              <div className={styles.actions}>
                {editable && (
                  <>
                    <button disabled={busy} onClick={() => act("save")}>
                      Save treatment
                    </button>
                    <button
                      disabled={busy || dirty}
                      onClick={() =>
                        act(
                          treatment === "reviewed-current-deduction"
                            ? "submit"
                            : "prepare",
                        )
                      }
                    >
                      {treatment === "reviewed-current-deduction"
                        ? "Submit exception for review"
                        : "Prepare balanced journal"}
                    </button>
                  </>
                )}
                {paper.status === "submitted" &&
                  data?.permissions.review &&
                  !owns && (
                    <>
                      <button disabled={busy} onClick={() => act("approve")}>
                        Approve exception
                      </button>
                      <button disabled={busy} onClick={() => act("return")}>
                        Return with reason
                      </button>
                      <label>
                        Return reason
                        <input
                          value={note}
                          onChange={(event) => setNote(event.target.value)}
                        />
                      </label>
                    </>
                  )}
                {paper.journal_id && (
                  <button
                    onClick={() =>
                      onOpen({
                        module:
                          paper.journal_status === "posted"
                            ? "Daybook"
                            : "Pending",
                        recordId: paper.journal_id,
                        search: paper.journal_id,
                        filter:
                          paper.journal_status === "posted"
                            ? "posted"
                            : "pending",
                      })
                    }
                  >
                    Open treatment journal
                  </button>
                )}
                {owns &&
                  !paper.proposal.allocationKind &&
                  (paper.status === "approved" ||
                    (paper.status === "prepared" &&
                      paper.journal_status === "posted")) && (
                    <button disabled={busy} onClick={() => act("resume")}>
                      Resume original voucher
                    </button>
                  )}
                {paper.status === "resumed" && paper.original_voucher_id && (
                  <button
                    onClick={() =>
                      onOpen({
                        module: "Pending",
                        recordId: paper.original_voucher_id,
                        search: paper.original_voucher_id,
                      })
                    }
                  >
                    Open resumed voucher
                  </button>
                )}
                {owns &&
                  paper.status !== "superseded" &&
                  paper.journal_status !== "posted" &&
                  paper.original_status !== "posted" && (
                    <button disabled={busy} onClick={() => act("supersede")}>
                      Supersede withdrawn proposal
                    </button>
                  )}
              </div>
            </>
          ) : (
            <p>
              Select a retained workpaper. Blocked invoice calculations can
              create a linked recovery proposal directly from New voucher.
            </p>
          )}
        </div>
      </div>
      {dialog}
    </section>
  );
}
