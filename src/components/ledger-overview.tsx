"use client";

import { useEffect, useState } from "react";
import type { LedgerBook } from "@/domain/ledger-system";
import { ledgerOverviewMoney as money } from "@/domain/ledger-overview";
import type {
  LedgerDestination,
  LedgerOverviewData,
} from "@/domain/ledger-overview";
import { api } from "./operations-client";
import { PortalIcon } from "./portal-icon";
import styles from "./ledger-overview.module.css";

const monthName = (month: string) =>
  new Intl.DateTimeFormat("en-IN", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
const rangeName = (from: string, to: string) =>
  `${from === "0001-01-01" ? "Beginning of records" : from} to ${to}`;

export function LedgerOverview({
  book,
  from,
  to,
  onOpen,
  eventsOnly = false,
}: {
  book: LedgerBook;
  from: string;
  to: string;
  onOpen: (destination: LedgerDestination) => void;
  eventsOnly?: boolean;
}) {
  const [data, setData] = useState<LedgerOverviewData>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [table, setTable] = useState(false);
  const path = `/api/staff/ledger/overview?book=${book}&from=${from}&to=${to}`;
  useEffect(() => {
    let active = true;
    api<LedgerOverviewData>(path)
      .then((value) => {
        if (value.book !== book)
          throw Error(
            "The response does not match the selected book. Please retry.",
          );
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
  }, [path, book, retry]);

  if (error)
    return (
      <section
        className={styles.state}
        aria-label="Finance overview unavailable"
      >
        <PortalIcon name="shield" />
        <h3>Overview unavailable</h3>
        <p role="alert">{error}</p>
        <p>No balance is shown until the selected book can be read.</p>
        <button
          type="button"
          onClick={() => {
            setError("");
            setRetry((value) => value + 1);
          }}
        >
          Try again
        </button>
      </section>
    );
  if (!data || data.book !== book)
    return (
      <section
        className={styles.state}
        role="status"
        aria-label="Loading finance overview"
      >
        <PortalIcon name="wallet" />
        <h3>Reading these books</h3>
        <p>Loading posted figures, outstanding work and setup status.</p>
      </section>
    );

  const ready = data.readiness.filter((item) => item.complete).length;
  const open = (destination: LedgerDestination) => onOpen(destination);
  const queue = [
    ...(data.permissions.review
      ? [
          {
            label: "Needs review",
            count: data.queue.review,
            detail: "Submitted by another preparer",
            module: "Pending" as const,
            filter: "submitted",
          },
        ]
      : []),
    ...(data.permissions.post
      ? [
          {
            label: "Ready to post",
            count: data.queue.approved,
            detail: "Approved; outside posted figures",
            module: "Daybook" as const,
            filter: "approved",
          },
        ]
      : []),
    ...(data.permissions.prepare
      ? [
          {
            label: "Your drafts",
            count: data.queue.drafts,
            detail: "Continue preparing",
            module: "Pending" as const,
            filter: "draft",
          },
          {
            label: "Returned to you",
            count: data.queue.returned,
            detail: "Review the reason and correct",
            module: "Pending" as const,
            filter: "returned",
          },
        ]
      : []),
  ];
  const peak = Math.max(
    1,
    ...data.trend.flatMap((row) => [
      Math.abs(Number(row.income_paise)),
      Math.abs(Number(row.expense_paise)),
    ]),
  );
  const exactPeak = data.trend
    .flatMap((row) => [row.income_paise, row.expense_paise])
    .reduce((max, value) => {
      const amount = BigInt(value);
      const absolute = amount < BigInt(0) ? -amount : amount;
      return absolute > max ? absolute : max;
    }, BigInt(0));
  const hasTrend = data.trend.some(
    (row) =>
      BigInt(row.income_paise) !== BigInt(0) ||
      BigInt(row.expense_paise) !== BigInt(0),
  );
  const events = (
    <section className={styles.events} aria-label="Book event finances">
      <header className={styles.sectionHeading}>
        <div>
          <h3>Event finances</h3>
          <p>Posted entries with a retained event source</p>
        </div>
        <button
          type="button"
          onClick={() =>
            open({ module: "Vouchers", area: "Sources & ownership" })
          }
        >
          Review website sources <PortalIcon name="arrow" />
        </button>
      </header>
      {data.events.length ? (
        <div
          className={styles.scroll}
          tabIndex={0}
          role="region"
          aria-label="Event finance table"
        >
          <table>
            <thead>
              <tr>
                <th>Event</th>
                <th>Posted income</th>
                <th>Posted expenditure</th>
                <th>Trail</th>
              </tr>
            </thead>
            <tbody>
              {data.events.map((event) => (
                <tr key={event.id}>
                  <td>
                    <strong>{event.name}</strong>
                    <small>
                      {event.vouchers} posted voucher
                      {event.vouchers === 1 ? "" : "s"}
                    </small>
                  </td>
                  <td>{money(event.income_paise)}</td>
                  <td>{money(event.expense_paise)}</td>
                  <td>
                    <button
                      type="button"
                      onClick={() =>
                        open({
                          module: "Vouchers",
                          area: "Sources & ownership",
                          search: event.id,
                        })
                      }
                      aria-label={`View source trail for ${event.name}`}
                    >
                      View source trail <PortalIcon name="arrow" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={styles.empty}>
          <PortalIcon name="calendar" />
          <div>
            <h4>No event-linked postings in this period</h4>
            <p>
              Assign website records through ownership review, then prepare and
              post their vouchers.
            </p>
          </div>
        </div>
      )}
      <p className={styles.footnote}>
        {data.coverage.linked} event-linked posted voucher
        {data.coverage.linked === 1 ? "" : "s"}; {data.coverage.unlinked}{" "}
        without an event link.{" "}
        {data.coverage.eventCount > 6
          ? `Showing 6 of ${data.coverage.eventCount} events. `
          : ""}
        Unassigned records and unlinked vouchers are not allocated by organiser.
      </p>
    </section>
  );

  if (eventsOnly)
    return (
      <div className={styles.overview}>
        {events}
        <p className={styles.footnote}>
          {rangeName(data.from, data.to)} · Selected book only
        </p>
      </div>
    );
  return (
    <div
      className={styles.overview}
      aria-label="Book finance overview"
      role="region"
    >
      <header className={styles.introduction}>
        <div>
          <h2>Financial overview</h2>
          <p>
            {rangeName(data.from, data.to)}
            <span className={styles.basis}>Posted ledger</span>
          </p>
        </div>
        <span className={styles.readState}>
          <span />
          {data.closedPeriod
            ? `Closed snapshot · ${data.closedPeriod}`
            : "Book read complete"}
        </span>
      </header>
      <div className={styles.composition}>
        <div className={styles.analysis}>
          <dl className={styles.figures} aria-label="Posted financial measures">
            <div>
              <dt>Income</dt>
              <dd data-testid="posted-income">
                {money(data.totals.incomePaise)}
              </dd>
              <small>Posted in this period</small>
            </div>
            <div>
              <dt>Expenditure</dt>
              <dd data-testid="posted-expenditure">
                {money(data.totals.expensePaise)}
              </dd>
              <small>Posted in this period</small>
            </div>
            <div className={styles.result}>
              <dt>Surplus / deficit</dt>
              <dd data-testid="posted-surplus">
                {money(data.totals.surplusPaise)}
              </dd>
              <small>Income less expenditure</small>
            </div>
          </dl>
          <section
            className={styles.chartSection}
            aria-label="Monthly posted activity"
          >
            <header className={styles.sectionHeading}>
              <div>
                <h3>Income & expenditure</h3>
                <p>{rangeName(data.trendFrom, data.to)} · Up to 12 months</p>
              </div>
              <button
                type="button"
                aria-pressed={table}
                onClick={() => setTable((value) => !value)}
              >
                {table ? "Show chart" : "Show data table"}
              </button>
            </header>
            {table ? (
              <div
                className={styles.scroll}
                tabIndex={0}
                role="region"
                aria-label="Monthly activity data"
              >
                <table>
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th>Income</th>
                      <th>Expenditure</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.trend.map((row) => (
                      <tr key={row.month}>
                        <td>{monthName(row.month)}</td>
                        <td>{money(row.income_paise)}</td>
                        <td>{money(row.expense_paise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : hasTrend ? (
              <>
                <div className={styles.legend}>
                  <span>
                    <i />
                    Income
                  </span>
                  <span>
                    <i />
                    Expenditure
                  </span>
                  <span className={styles.chartScale}>
                    Peak {money(String(exactPeak))}
                  </span>
                </div>
                <div
                  className={styles.chartScroll}
                  tabIndex={0}
                  role="region"
                  aria-label="Monthly activity chart; use Show data table for exact figures"
                >
                  <div className={styles.chart}>
                    {data.trend.map((row) => (
                      <div className={styles.month} key={row.month}>
                        <div
                          className={styles.bars}
                          aria-label={`${monthName(row.month)}: income ${money(row.income_paise)}, expenditure ${money(row.expense_paise)}`}
                        >
                          <div
                            className={styles.incomeBar}
                            style={{
                              height: `${(Math.abs(Number(row.income_paise)) / peak) * 100}%`,
                            }}
                            title={`Income ${money(row.income_paise)}`}
                          />
                          <div
                            className={styles.expenseBar}
                            style={{
                              height: `${(Math.abs(Number(row.expense_paise)) / peak) * 100}%`,
                            }}
                            title={`Expenditure ${money(row.expense_paise)}`}
                          />
                        </div>
                        <span>{monthName(row.month)}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <p className={styles.chartNote}>
                  Bar height shows magnitude; the data table retains any
                  negative adjustments.
                </p>
              </>
            ) : (
              <div className={styles.chartEmpty}>
                <PortalIcon name="chart" />
                <h4>No posted movement yet</h4>
                <p>Reviewed vouchers appear here after posting.</p>
              </div>
            )}
            <button
              type="button"
              className={styles.reportLink}
              onClick={() => open({ module: "Reports" })}
            >
              Open financial reports <PortalIcon name="arrow" />
            </button>
          </section>
        </div>
        <aside className={styles.work} aria-label="Your finance work">
          <header>
            <h3>Your work</h3>
            <p>Outstanding across all dates</p>
          </header>
          <div className={styles.workRows}>
            {queue.map((item) => (
              <button
                type="button"
                key={item.label}
                className={styles.workRow}
                onClick={() =>
                  open({
                    module: item.module,
                    filter: item.filter,
                    allDates: true,
                  })
                }
              >
                <span>
                  <strong>{item.label}</strong>
                  <small>{item.detail}</small>
                </span>
                <b className={item.count ? styles.attention : undefined}>
                  {item.count}
                </b>
                <PortalIcon name="chevron" />
              </button>
            ))}
          </div>
          {!queue.length && (
            <p className={styles.footnote}>
              You have read access. Review and posting actions require the
              corresponding staff permission.
            </p>
          )}
          <section className={styles.readiness} aria-label="Book readiness">
            <details open={ready < data.readiness.length}>
              <summary>
                <h4>Book setup</h4>
                <span>
                  {ready} of {data.readiness.length} reviewed
                </span>
              </summary>
              {data.readiness.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => open(item.destination)}
                >
                  <span
                    className={
                      item.complete ? styles.complete : styles.incomplete
                    }
                  >
                    <PortalIcon name={item.complete ? "check" : "chevron"} />
                  </span>
                  <span>{item.label}</span>
                  <small>{item.complete ? "Reviewed" : "Needs setup"}</small>
                </button>
              ))}
              <p>
                Opening balances still need accountant reconciliation. A
                reviewed setup item does not post an opening journal.
              </p>
            </details>
          </section>
        </aside>
      </div>
      {data.sources === null ? (
        <p className={styles.bridgeNote} role="status">
          Website source status is unavailable. Posted figures above remain from
          this book; retry before transferring a source.
        </p>
      ) : (
        data.sources.pendingOwnership +
          data.sources.awaitingTransfer +
          data.sources.inTransit >
          0 && (
          <div className={styles.sourceStrip}>
            <PortalIcon name="file" />
            <p>
              <strong>Website sources</strong> {data.sources.pendingOwnership}{" "}
              ownership decisions to review · {data.sources.awaitingTransfer}{" "}
              awaiting transfer · {data.sources.inTransit} transfer
              acknowledgements pending
              <span>
                Bridge status is read separately from the book. Unposted source
                amounts stay outside the figures above.
              </span>
            </p>
            <button
              type="button"
              onClick={() =>
                open({ module: "Vouchers", area: "Sources & ownership" })
              }
            >
              Open sources <PortalIcon name="arrow" />
            </button>
          </div>
        )
      )}
      {events}
      <section className={styles.recent} aria-label="Recent posted entries">
        <header className={styles.sectionHeading}>
          <div>
            <h3>Recent posted entries</h3>
            <p>The latest six entries in this period</p>
          </div>
          <button
            type="button"
            onClick={() => open({ module: "Daybook", filter: "posted" })}
          >
            View posted register <PortalIcon name="arrow" />
          </button>
        </header>
        {data.recent.length ? (
          <div
            className={styles.scroll}
            tabIndex={0}
            role="region"
            aria-label="Recent posted entries table"
          >
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Reference / narration</th>
                  <th>Type</th>
                  <th>Voucher total</th>
                </tr>
              </thead>
              <tbody>
                {data.recent.map((row) => (
                  <tr key={row.id}>
                    <td>{row.entry_date}</td>
                    <td>
                      <button
                        type="button"
                        onClick={() =>
                          open({
                            module: "Daybook",
                            filter: "posted",
                            search: row.number,
                          })
                        }
                      >
                        {row.number}
                      </button>
                      <small>{row.narration}</small>
                    </td>
                    <td>{row.kind}</td>
                    <td>{money(row.total_paise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={styles.emptyText}>
            No posted entries in this period. Draft and approved vouchers remain
            in Your work.
          </p>
        )}
      </section>
      <footer className={styles.footer}>
        <span>
          Only posted vouchers affect these figures. This is not an available
          bank balance.
        </span>
        <time dateTime={data.asOf}>
          Read{" "}
          {new Intl.DateTimeFormat("en-IN", {
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "Asia/Kolkata",
          }).format(new Date(data.asOf))}{" "}
          IST
        </time>
      </footer>
    </div>
  );
}
