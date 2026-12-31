"use client";
import { useEffect, useState } from "react";
import type { LedgerBook } from "@/domain/ledger-system";
import type { LedgerDestination } from "@/domain/ledger-overview";
import { api } from "./operations-client";
import { MasterSearch, type Account } from "./ledger-master-search";
import type { GstStage } from "@/lib/ledger-gst-workpaper";
import styles from "./unified-ledger-workspace.module.css";
type Paper = {
  id: string;
  version: number;
  created_by: string;
  narration: string;
  facts: {
    basePaise: number;
    rateBps: number;
    taxMode: string;
    amounts: number[];
    itcEligible: boolean;
    reason: string;
  };
  stages: Record<string, GstStage>;
  stage_status: Record<string, string>;
};
type Data = {
  actorId: string;
  canPrepare: boolean;
  accounts: Account[];
  invoices: { id: string; number: string; narration: string }[];
  workpapers: Paper[];
};
export function LedgerGstWorkpapers({
  book,
  onDirty,
  onOpen,
}: {
  book: LedgerBook;
  onDirty: (dirty: boolean) => void;
  onOpen: (destination: LedgerDestination) => void;
}) {
  const path = `/api/staff/ledger/gst-workpapers?book=${book}`,
    [data, setData] = useState<Data>(),
    [paper, setPaper] = useState<Paper>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [dirty, setDirty] = useState(false);
  const [form, setForm] = useState({
      sourceVoucherId: "",
      rate: "18",
      taxMode: "split",
      supplierState: "",
      placeOfSupply: "",
      itcEligible: false,
      reason: "",
    }),
    [date, setDate] = useState(""),
    [stage, setStage] = useState("accrual"),
    [debit, setDebit] = useState<string[]>(["", ""]),
    [credit, setCredit] = useState<string[]>(["", ""]),
    [paymentReference, setPaymentReference] = useState("");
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
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [path]);
  async function run(action: string) {
    setBusy(true);
    setError("");
    try {
      const saved = await api<Paper>(
        path,
        action === "create"
          ? {
              action,
              sourceVoucherId: form.sourceVoucherId,
              rateBps: Math.round(Number(form.rate) * 100),
              taxMode: form.taxMode,
              gstSupply: {
                supplierState: form.supplierState,
                placeOfSupply: form.placeOfSupply,
                supplyType: "domestic",
              },
              itcEligible: form.itcEligible,
              reason: form.reason,
            }
          : {
              action,
              id: paper?.id,
              version: paper?.version,
              stage,
              entryDate: date,
              debitAccountIds: debit.slice(0, paper?.facts.amounts.length),
              creditAccountIds: credit.slice(0, paper?.facts.amounts.length),
              paymentReference,
            },
      );
      const next = await api<Data>(path);
      setData(next);
      setPaper(next.workpapers.find((p) => p.id === saved.id));
      setDirty(false);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const money = (n: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
    }).format(n / 100);
  return (
    <section aria-label="GST workpapers">
      <h2>RCM & input tax credit</h2>
      <p className={styles.note}>
        Keep the supplier invoice separate from recipient tax liability. Accrue
        RCM, record actual tax payment, then claim eligible ITC. Every stage
        prepares a balanced journal for independent review and posting.
      </p>
      {error && <p role="alert">{error}</p>}
      <label>
        Retained GST workpaper
        <select
          disabled={dirty}
          value={paper?.id ?? ""}
          onChange={(e) => {
            setPaper(data?.workpapers.find((p) => p.id === e.target.value));
            setError("");
          }}
        >
          <option value="">New RCM workpaper</option>
          {data?.workpapers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.narration} · {p.id.slice(0, 8)}
            </option>
          ))}
        </select>
      </label>
      {!paper ? (
        <>
          <div className={styles.fields}>
            <label>
              Posted supplier invoice
              <select
                value={form.sourceVoucherId}
                onChange={(e) => {
                  setForm({ ...form, sourceVoucherId: e.target.value });
                  setDirty(true);
                }}
              >
                <option value="">
                  Choose posted expense without supplier GST
                </option>
                {data?.invoices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.number} · {v.narration}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Reviewed GST rate %
              <input
                value={form.rate}
                onChange={(e) => {
                  setForm({ ...form, rate: e.target.value });
                  setDirty(true);
                }}
              />
            </label>
            <label>
              RCM components
              <select
                value={form.taxMode}
                onChange={(e) => {
                  setForm({ ...form, taxMode: e.target.value });
                  setDirty(true);
                }}
              >
                <option value="split">CGST + SGST / UTGST</option>
                <option value="igst">IGST</option>
              </select>
            </label>
            <label>
              Supplier GST state code
              <input
                value={form.supplierState}
                onChange={(e) => {
                  setForm({ ...form, supplierState: e.target.value });
                  setDirty(true);
                }}
              />
            </label>
            <label>
              Reviewed place-of-supply code
              <input
                value={form.placeOfSupply}
                onChange={(e) => {
                  setForm({ ...form, placeOfSupply: e.target.value });
                  setDirty(true);
                }}
              />
            </label>
            <label>
              RCM applicability and ITC review basis
              <textarea
                value={form.reason}
                onChange={(e) => {
                  setForm({ ...form, reason: e.target.value });
                  setDirty(true);
                }}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={form.itcEligible}
                onChange={(e) => {
                  setForm({ ...form, itcEligible: e.target.checked });
                  setDirty(true);
                }}
              />{" "}
              Reviewed eligible for ITC after tax payment
            </label>
          </div>
          <button
            disabled={busy || !data?.canPrepare}
            onClick={() => void run("create")}
          >
            Retain RCM facts
          </button>
        </>
      ) : (
        <>
          <h3>{paper.narration}</h3>
          <p>
            Base {money(paper.facts.basePaise)} · GST{" "}
            {paper.facts.rateBps / 100}% · Tax{" "}
            {money(paper.facts.amounts.reduce((s, n) => s + n, 0))}
          </p>
          <p>{paper.facts.reason}</p>
          <p>
            {paper.facts.itcEligible
              ? "ITC eligible after independently posted tax payment"
              : "ITC disallowed; tax is charged to the reviewed expense account."}
          </p>
          <div className={styles.actions}>
            {Object.entries(paper.stages).map(([key, value]) => (
              <button
                key={key}
                onClick={() =>
                  onOpen({
                    module:
                      paper.stage_status?.[key] === "posted"
                        ? "Daybook"
                        : "Pending",
                    recordId: value.voucherId,
                    search: value.voucherId,
                    filter:
                      paper.stage_status?.[key] === "posted"
                        ? "posted"
                        : "pending",
                  })
                }
              >
                Open {key} · {paper.stage_status?.[key]}
              </button>
            ))}
          </div>
          {paper.created_by === data?.actorId && (
            <>
              <div className={styles.fields}>
                <label>
                  Next stage
                  <select
                    value={stage}
                    onChange={(e) => {
                      setStage(e.target.value);
                      setDebit(["", ""]);
                      setCredit(["", ""]);
                      setDirty(true);
                    }}
                  >
                    <option value="accrual">
                      Accrue recipient tax liability
                    </option>
                    <option value="payment">
                      Record actual RCM tax payment
                    </option>
                    {paper.facts.itcEligible && (
                      <option value="claim">
                        Claim eligible ITC after payment
                      </option>
                    )}
                  </select>
                </label>
                <label>
                  Stage journal date
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => {
                      setDate(e.target.value);
                      setDirty(true);
                    }}
                  />
                </label>
                {stage === "payment" && (
                  <label>
                    Actual tax payment / challan reference
                    <input
                      value={paymentReference}
                      onChange={(e) => {
                        setPaymentReference(e.target.value);
                        setDirty(true);
                      }}
                    />
                  </label>
                )}
                {paper.facts.amounts.map((amount, i) => (
                  <div key={i}>
                    <p>
                      {paper.facts.taxMode === "igst"
                        ? "IGST"
                        : i === 0
                          ? "CGST"
                          : "SGST / UTGST"}{" "}
                      · {money(amount)}
                    </p>
                    <MasterSearch
                      book={book}
                      accounts={data?.accounts ?? []}
                      label={`Debit component ${i + 1}`}
                      classes={[
                        stage === "payment"
                          ? "liability"
                          : stage === "accrual" && !paper.facts.itcEligible
                            ? "expense"
                            : "asset",
                      ]}
                      value={debit[i] ?? ""}
                      onChange={(id) => {
                        setDebit(debit.map((v, n) => (n === i ? id : v)));
                        setDirty(true);
                      }}
                    />
                    <MasterSearch
                      book={book}
                      accounts={data?.accounts ?? []}
                      label={`Credit component ${i + 1}`}
                      classes={[stage === "accrual" ? "liability" : "asset"]}
                      value={credit[i] ?? ""}
                      onChange={(id) => {
                        setCredit(credit.map((v, n) => (n === i ? id : v)));
                        setDirty(true);
                      }}
                    />
                  </div>
                ))}
              </div>
              <p className={styles.note}>
                Accrual: debit input-credit suspense (or disallowed expense),
                credit RCM liabilities. Payment: debit the same liabilities,
                credit the actual bank. ITC claim: debit eligible input-tax
                accounts, release the same suspense accounts.
              </p>
              <button
                disabled={busy || Boolean(paper.stages[stage])}
                onClick={() => void run("prepare")}
              >
                Prepare {stage} journal
              </button>
            </>
          )}
        </>
      )}
      {dirty && (
        <button
          type="button"
          onClick={() => {
            setDirty(false);
            setPaper(undefined);
            setForm({
              sourceVoucherId: "",
              rate: "18",
              taxMode: "split",
              supplierState: "",
              placeOfSupply: "",
              itcEligible: false,
              reason: "",
            });
          }}
        >
          Discard unsaved workpaper inputs
        </button>
      )}
    </section>
  );
}
