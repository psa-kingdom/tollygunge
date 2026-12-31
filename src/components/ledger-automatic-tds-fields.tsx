"use client";
import { useEffect, useState } from "react";
import type { LedgerBook } from "@/domain/ledger-system";
import type { TdsRule } from "@/domain/ledger-tds";
import { api } from "./operations-client";
import { MasterSearch, type Account } from "./ledger-master-search";
import styles from "./unified-ledger-workspace.module.css";
export function LedgerAutomaticTdsFields({
  book,
  date,
  accounts,
  ruleId,
  payeeId,
  economicReference,
  onChange,
  onSettings,
}: {
  book: LedgerBook;
  date: string;
  accounts: Account[];
  ruleId: string;
  payeeId: string;
  economicReference: string;
  onChange: (patch: {
    tdsRuleId?: string;
    tdsPayeeId?: string;
    tdsEconomicReference?: string;
  }) => void;
  onSettings: () => void;
}) {
  const [result, setResult] = useState<{
      date: string;
      rules: TdsRule[];
      supported: boolean;
      history: { coverage_through: string } | null;
    }>(),
    [error, setError] = useState("");
  useEffect(() => {
    if (!date) return;
    let active = true;
    api<NonNullable<typeof result>>(
      `/api/staff/ledger/tds?book=${book}&date=${date}`,
    )
      .then((value) => {
        if (active) {
          setResult(value);
          setError("");
        }
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [book, date]);
  const current = result?.date === date ? result : undefined,
    rule = current?.rules.find((row) => row.id === ruleId);
  return (
    <section aria-label="Automatic TDS inputs">
      <p className={styles.note}>
        Expense credit · FY 2026–27. The server calculates against the selected
        book&apos;s own TAN, canonical payee and reviewed history. Earlier
        advances/payments must already be recorded in that history or a tax
        workpaper.
      </p>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {!date ? (
        <p>Choose the actual voucher credit date first.</p>
      ) : !current ? (
        <p role="status">
          Reading the effective TDS pack and historical coverage…
        </p>
      ) : !current.supported ? (
        <p className={styles.error}>
          Automatic TDS covers 1 April 2026 to 31 March 2027 only.
        </p>
      ) : !current.rules.length || !current.history ? (
        <div>
          <p className={styles.note}>
            Complete the CA-signed rule pack and independently reviewed
            historical coverage before automatic calculation.
          </p>
          <button type="button" onClick={onSettings}>
            Open TDS setup
          </button>
        </div>
      ) : (
        <p className={styles.note}>
          Historical coverage reviewed through{" "}
          {current.history.coverage_through}. Every posted event after that
          cutover is included once.
        </p>
      )}
      <div className={styles.fields}>
        <MasterSearch
          book={book}
          accounts={accounts}
          value={payeeId}
          label="Automatic TDS payee"
          onChange={(id) => onChange({ tdsPayeeId: id })}
        />
        <label>
          Reviewed automatic TDS rule
          <select
            value={ruleId}
            onChange={(event) => onChange({ tdsRuleId: event.target.value })}
          >
            <option value="">Choose the reviewed rule</option>
            {current?.rules.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name} · {row.section}
              </option>
            ))}
          </select>
        </label>
        <label>
          Economic / invoice reference
          <input
            value={economicReference}
            maxLength={160}
            onChange={(event) =>
              onChange({ tdsEconomicReference: event.target.value })
            }
          />
          <small>
            Use the same reference as earlier advances for this invoice. A
            separate credit cannot be recorded twice.
          </small>
        </label>
      </div>
      {rule && (
        <p className={styles.note}>
          {rule.name}: {rule.rateBps / 100}% other deductees /{" "}
          {rule.individualRateBps / 100}% individual or HUF. {rule.period}{" "}
          limits and{" "}
          {rule.treatment === "whole"
            ? "whole-base catch-up"
            : "excess-only treatment"}{" "}
          use reviewed values.{" "}
          <a href={rule.source} target="_blank" rel="noreferrer">
            Policy source
          </a>
        </p>
      )}
    </section>
  );
}
