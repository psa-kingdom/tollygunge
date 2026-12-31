"use client";
import { useEffect, useState } from "react";
import { ledgerAmount, type LedgerBook } from "@/domain/ledger-system";
import { api } from "./operations-client";
import styles from "./unified-ledger-workspace.module.css";
type Summary = {
  book: LedgerBook;
  masters: { total: number; approved: number; pending: number };
  opening: { debit: string; credit: string; vouchers: number };
  difference: string;
  period: { code: string; status: string } | null;
};
export function LedgerBookSummary({
  book,
  from,
  to,
}: {
  book: LedgerBook;
  from: string;
  to: string;
}) {
  const [result, setResult] = useState<Summary>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const refresh = () =>
      api<Summary>(
        `/api/staff/ledger/summary?book=${book}&from=${from}&to=${to}`,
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
    void refresh();
    // Refresh after successful finance writes, including changes in child workspaces.
    window.addEventListener("ledger:updated", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("ledger:updated", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [book, from, to]);
  return (
    <footer className={styles.bookSummary} aria-label="Book position">
      {error ? (
        <p role="alert">Book position unavailable. {error}</p>
      ) : !result ? (
        <p role="status">Reading book position…</p>
      ) : (
        <>
          <dl>
            <div>
              <dt>Total masters</dt>
              <dd>
                {result.masters.total}
                <small>
                  {result.masters.approved} active approved ·{" "}
                  {result.masters.pending} awaiting completion
                </small>
              </dd>
            </div>
            <div>
              <dt>Opening debit</dt>
              <dd>₹{ledgerAmount(result.opening.debit, "rupees", 2)}</dd>
            </div>
            <div>
              <dt>Opening credit</dt>
              <dd>₹{ledgerAmount(result.opening.credit, "rupees", 2)}</dd>
            </div>
            <div>
              <dt>Ledger difference</dt>
              <dd>₹{ledgerAmount(result.difference, "rupees", 2)}</dd>
            </div>
          </dl>
          <p>
            <strong>
              {result.period
                ? `${result.period.code} · ${result.period.status.replaceAll("_", " ")}`
                : "No managed period at report end"}
            </strong>
            <small>
              {result.opening.vouchers
                ? `${result.opening.vouchers} posted opening journal(s) in selected range`
                : "No posted opening journals in selected range"}{" "}
              ·{" "}
              {result.difference === "0"
                ? "Posted ledger balanced"
                : "Review ledger difference"}
              . Opening positions include earlier carry and reviewed
              adjustments. Reconciliation requires separate review.
            </small>
          </p>
        </>
      )}
    </footer>
  );
}
