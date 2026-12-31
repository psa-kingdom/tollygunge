"use client";

import { useEffect, useState } from "react";
import type { LedgerBook } from "@/domain/ledger-system";
import type { LedgerDestination } from "@/domain/ledger-overview";
import { ledgerOverviewMoney } from "@/domain/ledger-overview";
import { api } from "./operations-client";
import styles from "./unified-ledger-workspace.module.css";

type Source = {
  id: string;
  event_id?: string;
  event_title?: string;
  source_kind: string;
  source_date: string;
  label: string;
  amount_paise: string;
  status: string;
};
type Sources = {
  candidates: Source[];
  requests: { source_id: string; status: string }[];
};

/** Operational amounts stay separate from posted event balances below. */
export function LedgerEventSources({
  book,
  onOpen,
}: {
  book: LedgerBook;
  onOpen: (destination: LedgerDestination) => void;
}) {
  const [data, setData] = useState<Sources>();
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    api<Sources>(`/api/staff/ledger/sources?book=${book}`)
      .then((value) => {
        if (active) {
          setData(value);
          setError("");
        }
      })
      .catch((cause) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [book, attempt]);
  const rows = data?.candidates.filter(
    (source) =>
      source.event_id &&
      `${source.event_title} ${source.label}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  return (
    <section className={styles.panel} aria-label="Event source register">
      <header className={styles.sectionHeading}>
        <div>
          <p className={styles.eyebrow}>Before the ledger</p>
          <h3>Event source register</h3>
        </div>
        <label>
          Find an event or source
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </header>
      <p className={styles.note}>
        Website activity awaiting ownership or voucher preparation. These are
        source amounts, not book balances. An event organiser does not establish
        ownership; an independent review does. Posted event balances appear
        separately below.
      </p>
      {error ? (
        <p role="alert">
          {error}{" "}
          <button onClick={() => setAttempt((value) => value + 1)}>
            Retry event sources
          </button>
        </p>
      ) : !data ? (
        <p role="status">Loading event sources…</p>
      ) : (
        <>
          <div className={styles.table}>
            <table>
              <thead>
                <tr>
                  <th>Event / source</th>
                  <th>Date</th>
                  <th>Source amount</th>
                  <th>Ownership</th>
                  <th>Continue</th>
                </tr>
              </thead>
              <tbody>
                {rows?.map((source) => (
                  <tr key={source.id}>
                    <td>
                      <strong>{source.event_title}</strong>
                      <br />
                      {source.label}
                      <small className={styles.recordCaption}>
                        Website status · {source.status}
                      </small>
                    </td>
                    <td>{source.source_date}</td>
                    <td className={styles.amount}>
                      {ledgerOverviewMoney(source.amount_paise)}
                    </td>
                    <td>
                      {data.requests.find(
                        (request) => request.source_id === source.id,
                      )?.status || "Unassigned"}
                    </td>
                    <td>
                      <button
                        type="button"
                        aria-label={`Continue source ${source.label}`}
                        onClick={() =>
                          onOpen({
                            module: "Vouchers",
                            area: "Sources & ownership",
                            search: source.event_id,
                            recordId: source.id,
                          })
                        }
                      >
                        Source trail →
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!rows?.length && (
            <p>
              No matching event sources available in this book. Sources assigned
              to the other book are excluded.
            </p>
          )}
          <p className={styles.note}>
            Most recent 500 available website sources. For an older event, open
            its retained source trail from the posted event register below.
            Manual and historical vouchers without an event link remain in the
            voucher register.
          </p>
        </>
      )}
    </section>
  );
}
