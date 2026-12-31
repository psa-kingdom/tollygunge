"use client";
import { BackLink } from "@/components/back-link";
import { canReviewFinanceEntry, type financeReviewScope } from "@/domain/access";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "./operations-client";
import { WorkspaceEmptyState, WorkspacePanel } from "./workspace-ui";
import {
  balanceLabel,
  financeTotals,
  financeEventPeriod,
  financeMonths,
  financeToday,
  financePeriodLabel,
  matchesFinanceEvent,
  rupees,
  type FinanceLine,
} from "@/domain/finance";
import styles from "./finance.module.css";
import { ExportPreview } from "./export-preview";
import { ProfileInspector } from "./profile-preview";
import { PaymentReceiptActions } from "./payment-receipt-actions";
import { MembershipPaymentList } from "./membership-payment-list";
import { FinanceCommandCentre } from "./finance-command-centre";
import { AccountingWorkspace } from "./accounting-workspace";
import { FinanceSetupWorkspace } from "./finance-setup-workspace";
import { FinanceDocumentsWorkspace } from "./finance-documents-workspace";
import { useUnsavedProfile } from "./use-unsaved-profile";
import { UnifiedLedgerWorkspace } from "./unified-ledger-workspace";
type Entry = {
  id: string;
  event_id: string | null;
  event_title: string;
  kind: string;
  source: string;
  registration_id: string | null;
  label: string;
  amount_paise: number;
  entry_date: string;
  method: string;
  reference: string;
  note: string;
  status: string;
  version: number;
  created_by: string;
  created_at: string;
  reviewed_at: string | null;
  creator_name: string;
  reviewer_name: string;
  review_note: string;
  replaces_id: string | null;
  proof_id: string | null;
  proof_type: string | null;
  lines: FinanceLine[];
  allLines?: FinanceLine[];
  participant_name: string | null;
  manual_participant_name: string | null;
  participant_email?: string | null;
  payment_at?: string | null;
  history: {
    action: string;
    created_at: string;
    actor: string;
    details: { reason?: string };
  }[];
};
const approvalDateFormat = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});

function submissionDates(entry: Entry) {
  const submitted =
    entry.history.filter((item) => item.action === "submitted").at(-1)
      ?.created_at ??
    (entry.source !== "legacy" ? entry.created_at : undefined);
  const approved = entry.status === "approved" ? entry.reviewed_at : null;
  return { submitted, approved };
}

function approvalStatus(entry: Entry) {
  if (entry.status === "submitted") return "Pending approval";
  if (entry.status === "approved") return "Approved";
  if (entry.status === "returned")
    return entry.source === "member" ? "Rejected" : "Returned";
  return entry.status;
}

type Data = {
  filters: { eventId: string | null };
  categories: {kind: string; name: string}[];
  suppliers: string[];
  entries: Entry[];
  events: {
    id: string;
    title: string;
    starts_at: string;
    ends_at: string;
    location: string;
    status: string;
    participant_count: number;
    completed_at: string | null;
    archived_at: string | null;
  }[];
  registrations: {
    id: string;
    name: string;
    email: string;
    fee_paise: number;
    payment_status: string;
    status: string;
  }[];
  actorId: string;
  reviewer: boolean;
  canWriteExpenses: boolean;
  canEditSubmittedSheets: boolean;
  reviewScope: ReturnType<typeof financeReviewScope>;
  totals: {
    received: number;
    refunded: number;
    expenses: number;
    netResult: number;
    pendingReceipts: number;
    pendingExpenses: number;
  };
};
type ExpenseLineDraft = Pick<FinanceLine, "header" | "amountPaise"> & Partial<FinanceLine>;
const emptyLine = (): ExpenseLineDraft => ({ header: "", amountPaise: 0 });
export function PaymentsWorkspace() {
  return <UnifiedLedgerWorkspace legacy={<LegacyPaymentsWorkspace />} />;
}
function LegacyPaymentsWorkspace() {
  const [view, setView] = useState("Overview");
  const [accountingDirty, setAccountingDirty] = useState(false);
  const [setupDirty, setSetupDirty] = useState(false);
  const { guard, dialog } = useUnsavedProfile(accountingDirty || setupDirty);
  const views = ["Overview", "Events", "Memberships", "Others", "Documents", "Accounting", "Setup"];
  return (
    <section>
      <nav className={styles.tabs} aria-label="Payment categories" role="tablist">
        {views.map((label, index) => <button type="button" key={label} role="tab"
          id={`payment-category-${index}`} aria-controls="payment-category-panel"
          aria-selected={view === label} tabIndex={view === label ? 0 : -1}
          onClick={() => guard(() => setView(label))}
          onKeyDown={event => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === "Home" ? 0 : event.key === "End" ? views.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + views.length) % views.length;
            guard(() => { setView(views[next]); document.getElementById(`payment-category-${next}`)?.focus(); });
          }}>{label === "Others" ? "Expenses" : label}</button>)}
      </nav>
      <div role="tabpanel" id="payment-category-panel" aria-labelledby={`payment-category-${views.indexOf(view)}`}>
        {view === "Overview" ? <FinanceCommandCentre onOpen={setView} /> : view === "Events" ? <FinanceWorkspace key="events" /> : view === "Others" ? <FinanceWorkspace key="others" general /> : view === "Documents" ? <FinanceDocumentsWorkspace /> : view === "Accounting" ? <AccountingWorkspace onDirty={setAccountingDirty} /> : view === "Setup" ? <FinanceSetupWorkspace onDirty={setSetupDirty} /> : <MembershipPaymentList />}
      </div>
      {dialog}
    </section>
  );
}
export function FinanceWorkspace({
  eventId: fixedEventId,
  general = false,
  initialIncome = false,
  onSaved,
}: {
  eventId?: string;
  general?: boolean;
  initialIncome?: boolean;
  onSaved?: () => Promise<void>;
}) {
  const eventId = fixedEventId;
  const [exportRequest,setExportRequest] = useState<{format:string;query:string}>();
  const [exportPreview,setExportPreview] = useState<{href:string;filename:string}>();
  const [exportSelection,setExportSelection] = useState("both");
  const detailView = Boolean(fixedEventId || general);
  const [incomeView, setIncomeView] = useState("Participant income");
  const [manualIncome, setManualIncome] = useState(false);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [lineFiles, setLineFiles] = useState<Record<number, File>>({});
  const [categoryName, setCategoryName] = useState("");

  const [tab, setTab] = useState(detailView ? initialIncome ? "Income" : "Expenses" : "Overview"),
    [eventQuery, setEventQuery] = useState(""),
    [eventMonths, setEventMonths] = useState<string[]>([]),
    [eventYear, setEventYear] = useState(""),
    [eventView, setEventView] = useState<"cards" | "list">("cards"),
    [data, setData] = useState<Data>(),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [sheet, setSheet] = useState<Entry | null>(),
    [lines, setLines] = useState<ExpenseLineDraft[]>([emptyLine()]),
    [editReceipt, setEditReceipt] = useState<Entry | null>(null),
    [review, setReview] = useState<Entry | null>(null),
    [showCollection, setShowCollection] = useState(false),
    [collectionKind, setCollectionKind] = useState("receipt"),
    [collectionParticipant, setCollectionParticipant] = useState("");
  const incomeSheet = tab === "Income" && (general || incomeView === "Other income");
  const params = new URLSearchParams(
      fixedEventId ? { eventId: fixedEventId } : {scope:general ? "others" : "events"},
    ),
    path = "/api/staff/finance?" + params;
  async function reload() {
    setData(await api<Data>(path));
  }
  useEffect(() => {
    let active = true;
    api<Data>(path)
      .then((d) => {
        if (active) {
          setData(d);
          setMessage("");
        }
      })
      .catch((e) => {
        if (active) setMessage(e.message);
      });
    return () => {
      active = false;
    };
  }, [path]);
  const run = async (
    action: () => Promise<unknown>,
    success = "Saved. Entries awaiting approval are shown separately from approved totals.",
  ) => {
    setBusy(true);
    setMessage("");
    try {
      await action();
      await reload();
      await onSaved?.();
      setMessage(success);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const tabs = detailView
    ? general ? ["Expenses", "Income", "Approvals"] : ["Expenses", "Income"]
    : ["Overview", "Approvals"];
  const event = data?.events.find((e) => e.id === eventId),
    closed = !!(
      event?.completed_at ||
      event?.archived_at ||
      event?.status === "cancelled"
    );
  const expenseWriter = !!data?.canWriteExpenses && !closed;
  const writer = !!data && !data.reviewer && !closed,
    formData = data,
    formReady = formData?.filters.eventId === eventId;
  const submissions =
    data?.entries.filter(
      (entry) =>
        ["submitted", "approved", "returned"].includes(entry.status) &&
        canReviewFinanceEntry(data.reviewScope, entry),
    ) ?? [];
  const pending = submissions.filter((entry) => entry.status === "submitted");
  const reviewed = submissions.filter((entry) => entry.status !== "submitted");
  const reviewDialog = useRef<HTMLDialogElement>(null);
  const reviewHeadingId = useId();
  const reviewEvent = data?.events.find(
    (event) => event.id === review?.event_id,
  );
  const reviewClosed = !!(
    reviewEvent?.completed_at ||
    reviewEvent?.archived_at ||
    reviewEvent?.status === "cancelled"
  );
  useEffect(() => {
    const dialog = reviewDialog.current;
    if (!review || !dialog) return;
    const trigger = document.activeElement;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLElement>("h2")?.focus();
    return () => {
      if (dialog.open) dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, [review]);
  function openReview(entry: Entry) {
    setMessage("");
    setReview(entry);
  }
  const receipts = data?.entries.filter((e) => e.kind === "receipt" || e.kind === "refund") ?? [],
    sheets = data?.entries.filter((e) => e.kind === (incomeSheet ? "income" : "expenses")) ?? [];
  const paidRegistrations = data?.registrations.filter(row => row.payment_status === "paid" && row.fee_paise > 0) ?? [];
  const participantReceipts = receipts.filter(entry => entry.kind === "receipt" && entry.manual_participant_name && !entry.registration_id && entry.status !== "superseded");
  const participantHistory = receipts.filter(entry => entry.registration_id || entry.manual_participant_name);
  const moneyCell = (value: number) => (
    <span className={styles.amount}>{rupees(Number(value))}</span>
  );
  const eventFilters = { q: eventQuery, months: eventMonths, year: eventYear };
  const visibleEvents =
    data?.events.filter((event) => matchesFinanceEvent(event, eventFilters)) ??
    [];
  const eventYears = [
    ...new Set(
      data?.events.map((event) => financeEventPeriod(event.starts_at).year),
    ),
  ]
    .sort()
    .reverse();
  function openExport(format: string, query: URLSearchParams) {
    setExportSelection("both");
    setExportRequest({format,query:query.toString()});
  }
  const selectedRegistration = formData?.registrations.find(
    (r) => r.id === collectionParticipant,
  );
  const newSheetId = useRef<string>(null);
  function beginSheet(e?: Entry, income = e?.kind === "income" || incomeSheet) {
    setLineFiles({});
    newSheetId.current = crypto.randomUUID();
    setMessage("");
    setShowCollection(false);
    setReview(null);
    setSheet(e ?? null);
    setLines(
      e
        ? (e.allLines ?? e.lines).map((l) => ({ ...emptyLine(), ...l, amountPaise: l.baseAmountPaise ?? l.amountPaise }))
        : [emptyLine()],
    );
    setTab(income ? "Income" : "Expenses");
    if (income) setIncomeView("Other income");
  }
  const receiptTable = (entries: Entry[]) => (
    <div
      className="table-scroll"
      tabIndex={0}
      role="region"
      aria-label="Event receipts"
    >
      <table className="operations-table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Event / participant or source</th>
            <th>Reference</th>
            <th>Origin / status</th>
            <th className={styles.number}>Amount</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id}>
              <td>{String(e.entry_date).slice(0, 10)}</td>
              <td>
                {e.event_title}
                <small>
                  {e.participant_name ?? e.label} ·{" "}
                  {e.kind === "refund"
                    ? "Refund"
                    : e.participant_name
                      ? "Participant fee"
                      : "Other funds"}
                </small>
              </td>
              <td>
                {e.reference}
                <small>{e.method}</small>
              </td>
              <td>
                {e.source === "legacy" ? "Legacy approved" : e.source}
                <small>{e.status}</small>
              </td>
              <td className={styles.number}>{moneyCell(e.amount_paise)}</td>
              <td>
                <button className="link-button" onClick={() => openReview(e)}>
                  {e.status === "submitted" ? "Review payment" : "View payment"}
                </button>
                {writer &&
                  e.source !== "member" &&
                  e.status === "returned" &&
                  e.created_by === data?.actorId && (
                    <button
                      onClick={() => {
                        setEditReceipt(e);
                        setShowCollection(true);
                      }}
                    >
                      Revise
                    </button>
                  )}
                {writer && e.status === "approved" && (
                  <button
                    onClick={() => {
                      setEditReceipt(e);
                      setShowCollection(true);
                    }}
                  >
                    Correct
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th colSpan={4}>Approved receipts net of refunds</th>
            <td className={styles.number}>
              {moneyCell(financeTotals(entries).netCollected)}
            </td>
            <td />
          </tr>
        </tfoot>
      </table>
      {!entries.length && <p>No receipts in this selection.</p>}
    </div>
  );
  return (
    <div className={styles.finance}>
      {exportRequest && <ProfileInspector modal label="Choose export data" barLabel="Choose export data" onClose={() => setExportRequest(undefined)}>
        <form className="member-settings" onSubmit={event => {
          event.preventDefault();
          const query = new URLSearchParams(exportRequest.query);
          query.set("format",exportRequest.format);
          query.set("selection",exportSelection);
          setExportPreview({href:"/api/staff/finance/export?"+query,filename:`tpa-${exportSelection}.${exportRequest.format}`});
          setExportRequest(undefined);
        }}>
          <fieldset><legend>What should the export include?</legend>
            {[["expenses","Expenses only"],["income","Income only"],["both","Income and expenses"]].map(([value,label]) =>
              <label key={value}><input type="radio" name="selection" value={value}
                checked={exportSelection === value} onChange={() => setExportSelection(value)} /> {label}</label>)}
          </fieldset>
          <button className="button">Preview export</button>
        </form>
      </ProfileInspector>}
      {exportPreview && <ExportPreview {...exportPreview} onClose={() => setExportPreview(undefined)} />}
      {fixedEventId && (
        <header className={styles.eventHeading}>
          <div className={styles.eventIdentity}>
            <BackLink href="/admin/workspaces/payments">Back to Finance</BackLink>
            <h1>{event?.title ?? "Event finance"}</h1>
            {event && (
              <p>
                {new Date(event.starts_at).toLocaleDateString("en-IN", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                  timeZone: "Asia/Kolkata",
                })}{" "}
                ·{" "}
                {event.participant_count}{" "}
                {event.participant_count === 1 ? "participant" : "participants"}
              </p>
            )}
          </div>
          {data && (
            <dl
              className={styles.eventTotals}
              aria-label="Event financial summary"
            >
              <div>
                <dt>Total collected</dt>
                <dd>{rupees(data.totals.received)}</dd>
              </div>
              <div>
                <dt>Total expenses</dt>
                <dd>{rupees(data.totals.expenses)}</dd>
              </div>
              <div>
                <dt>Net approved entries</dt>
                <dd>{balanceLabel(data.totals.netResult)}</dd>
              </div>
            </dl>
          )}
        </header>
      )}
      {general && data && <header className={styles.eventHeading}><div className={styles.eventIdentity}><h1>Other finances</h1></div>
        <dl className={styles.eventTotals} aria-label="Other financial summary">
          <div><dt>Total income</dt><dd>{rupees(data.totals.received)}</dd></div>
          <div><dt>Total expenses</dt><dd>{rupees(data.totals.expenses)}</dd></div>
          <div><dt>Net approved entries</dt><dd>{data.totals.netResult > 0 ? "+" : data.totals.netResult < 0 ? "−" : ""}{rupees(Math.abs(data.totals.netResult))}</dd></div>
        </dl>
      </header>}
      <div className={styles.navigationRow}>
        <div
          className="workspace-tabs"
          role="tablist"
          aria-label={fixedEventId ? "Event finance views" : "Finance views"}
        >
          {tabs.map((t, index) => (
            <button
              key={t}
              id={`finance-${fixedEventId ?? "all"}-${index}`}
              aria-controls={`finance-panel-${fixedEventId ?? "all"}`}
              role="tab"
              aria-selected={tab === t}
              tabIndex={tab === t ? 0 : -1}
              onClick={() => {
                setTab(t);
                setReview(null);
              }}
              onKeyDown={(e) => {
                if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key))
                  return;
                e.preventDefault();
                const n =
                  e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? tabs.length - 1
                      : (index +
                          (e.key === "ArrowRight" ? 1 : -1) +
                          tabs.length) %
                        tabs.length;
                setTab(tabs[n]);
                document
                  .getElementById(`finance-${fixedEventId ?? "all"}-${n}`)
                  ?.focus();
              }}
            >
              {t}
              {t === "Approvals" && pending.length
                ? ` (${pending.length})`
                : ""}
            </button>
          ))}
        </div>
        {data && detailView && (
          <div className={styles.headerActions}>
            {data.canWriteExpenses && tab !== "Approvals" && (
              <button
                className="button"
                onClick={() => {
                  if (closed) {
                    setTab("Expenses");
                    setMessage("Reopen this event before adding expenses.");
                    return;
                  }
                  if (sheet === undefined) beginSheet(undefined, incomeSheet);
                  else setTab(incomeSheet ? "Income" : "Expenses");
                }}
              >
                {incomeSheet ? "Add income" : "Add expense"}
              </button>
            )}
            {fixedEventId && !data.reviewer && tab === "Income" && !incomeSheet && (
              <button
                className="button"
                disabled={busy || closed}
                onClick={() => setManualIncome(true)}
              >
                Add participant income
              </button>
            )}
            {detailView &&
              ["pdf", "xlsx"].map((format) => (
                <button
                  key={format}
                  className="button secondary"
                  disabled={busy}
                  onClick={() => openExport(format, params)}
                >
                  Export {format === "xlsx" ? "Excel" : "PDF"}
                </button>
              ))}
          </div>
        )}
      </div>
      {message && !review && (tab !== "Expenses" || sheet === undefined) && <p role="status">{message}</p>}
      {!data && <p>Loading finance…</p>}
      {closed && (
        <p className="notice">
          This event is closed. Reopen it before adding or correcting financial
          records.
        </p>
      )}
      <div
        role="tabpanel"
        id={`finance-panel-${fixedEventId ?? "all"}`}
        aria-labelledby={`finance-${fixedEventId ?? "all"}-${tabs.indexOf(tab)}`}
      >
        {data && !fixedEventId && tab === "Overview" && (
          <>
            <div className={styles.overviewHeading}>
              <div>
                <p className={styles.overline}>Operational finance</p>
                <h2>{general ? "Other entries" : "Event collections"}</h2>
                <p>Approved source records, with items awaiting review kept separate.</p>
              </div>
              {pending.length > 0 && (
                <button type="button" className={styles.reviewShortcut} onClick={() => setTab("Approvals")}
                  aria-label={`Review ${pending.length} finance ${pending.length === 1 ? "submission" : "submissions"}`}>
                  <span>{pending.length} awaiting review</span><span aria-hidden="true">↗</span>
                </button>
              )}
            </div>
            <div className={styles.totals}>
              {[
                [
                  fixedEventId ? "Total collected" : "Total collected till now",
                  data.totals.received,
                ],
                [
                  fixedEventId ? "Total expenses" : "Total expenses till now",
                  data.totals.expenses,
                ],
                [
                  fixedEventId ? "Total refunds" : "Total refunds till now",
                  data.totals.refunded,
                ],
              ].map(([label, value]) => (
                <div key={label}>
                  <span>{label}</span>
                  <strong>{rupees(Number(value))}</strong>
                </div>
              ))}
              <div>
                <span>
                  {fixedEventId
                    ? "Net approved entries"
                    : "Net approved entries till now"}
                </span>
                <strong>{balanceLabel(data.totals.netResult)}</strong>
              </div>
            </div>
            <p className={styles.basis}>
              Approved entries only. Awaiting approval: collections{" "}
              {rupees(data.totals.pendingReceipts)} · expenses{" "}
              {rupees(data.totals.pendingExpenses)}.
            </p>
          </>
        )}
        {showCollection && writer && eventId && formReady && (
          <WorkspacePanel
            title={
              editReceipt ? "Revise receipt / refund" : "Add fee collection"
            }
          >
            <form
              key={editReceipt?.id ?? eventId}
              className="member-settings"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget),
                  refund = f.get("kind") === "refund";
                const body = {
                  id: crypto.randomUUID(),
                  eventId,
                  registrationId: f.get("registrationId") || undefined,
                  label:
                    f.get("label") || editReceipt?.label || "Participant fee",
                  participantName: f.get("participantName") ?? undefined,
                  amountPaise: Math.round(Number(f.get("amount")) * 100),
                  date: f.get("date"),
                  method: f.get("method"),
                  reference: f.get("reference"),
                  note: f.get("note"),
                };
                void run(async () => {
                  if (editReceipt) {
                    await api("/api/staff/finance", {
                      ...body,
                      action:
                        editReceipt.status === "returned"
                          ? "entry.resubmit"
                          : editReceipt.kind === "refund"
                            ? "refund.correct"
                            : "receipt.correct",
                      existingId:
                        editReceipt.status === "returned"
                          ? editReceipt.id
                          : undefined,
                      replacesId: editReceipt.id,
                      void: editReceipt.amount_paise === 0,
                      version: editReceipt.version,
                    });
                    setEditReceipt(null);
                  } else if (refund) {
                    await api("/api/staff/finance", {
                      ...body,
                      action: "refund.create",
                    });
                  } else {
                    const form = new FormData();
                    form.set("details", JSON.stringify(body));
                    const file = f.get("file");
                    if (file instanceof File && file.size)
                      form.set("file", file);
                    const r = await fetch("/api/staff/finance/receipts", {
                        method: "POST",
                        body: form,
                      }),
                      result = await r.json();
                    if (!r.ok) throw Error(result.error);
                  }
                  setShowCollection(false);
                  setEditReceipt(null);
                });
              }}
            >
              <fieldset className={styles.collectionFields} disabled={busy}>
                {!editReceipt && (
                  <>
                    <label>
                      Entry type
                      <select
                        name="kind"
                        value={collectionKind}
                        onChange={(e) => {
                          setCollectionKind(e.target.value);
                          setCollectionParticipant("");
                        }}
                      >
                        <option value="receipt">Participant fee</option>
                        <option value="registered">
                          Registered participant fee
                        </option>
                        <option value="other">Other funds</option>
                        <option value="refund">Full refund already paid</option>
                      </select>
                    </label>
                    {(collectionKind === "registered" ||
                      collectionKind === "refund") && (
                      <label>
                        Participant
                        <select
                          name="registrationId"
                          aria-label="Participant"
                          required
                          value={collectionParticipant}
                          onChange={(e) =>
                            setCollectionParticipant(e.target.value)
                          }
                        >
                          <option value="">Select participant</option>
                          {formData?.registrations
                            .filter(
                              (r) =>
                                r.fee_paise > 0 &&
                                (collectionKind === "refund"
                                  ? r.payment_status === "paid"
                                  : r.status === "registered" &&
                                    ["pending", "failed"].includes(
                                      r.payment_status,
                                    ) &&
                                    !formData.entries.some(
                                      (e) =>
                                        e.registration_id === r.id &&
                                        e.kind === "receipt" &&
                                        e.status === "submitted",
                                    )),
                            )
                            .map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name} · {rupees(r.fee_paise)} ·{" "}
                                {r.payment_status}
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                  </>
                )}
                {((!editReceipt && collectionKind === "receipt") ||
                  editReceipt?.manual_participant_name) && (
                  <label>
                    Participant name
                    <input
                      name="participantName"
                      required
                      maxLength={160}
                      defaultValue={editReceipt?.manual_participant_name ?? ""}
                    />
                  </label>
                )}
                {(collectionKind === "other" ||
                  (editReceipt && !editReceipt.participant_name)) && (
                  <label>
                    Source of other funds
                    <input
                      name="label"
                      defaultValue={editReceipt?.label}
                      required={collectionKind === "other"}
                      maxLength={160}
                    />
                  </label>
                )}
                <label>
                  {collectionKind === "refund"
                    ? "Full refund amount (₹)"
                    : "Amount (₹)"}
                  <input
                    key={
                      editReceipt?.id ??
                      `${collectionKind}-${collectionParticipant}`
                    }
                    type="number"
                    name="amount"
                    required
                    min={
                      editReceipt?.amount_paise === 0 ||
                      collectionKind === "refund"
                        ? "0"
                        : "0.01"
                    }
                    step="0.01"
                    max="1000000"
                    readOnly={collectionKind === "refund" && !editReceipt}
                    defaultValue={
                      editReceipt
                        ? editReceipt.amount_paise / 100
                        : selectedRegistration
                          ? selectedRegistration.fee_paise / 100
                          : undefined
                    }
                  />
                </label>
                <label>
                  Transaction date
                  <input
                    name="date"
                    type="date"
                    required
                    defaultValue={
                      editReceipt
                        ? String(editReceipt.entry_date).slice(0, 10)
                        : undefined
                    }
                  />
                </label>
                <label>
                  Method
                  <input
                    name="method"
                    required
                    maxLength={80}
                    defaultValue={editReceipt?.method}
                  />
                </label>
                <label>
                  Reference
                  <input
                    name="reference"
                    required
                    minLength={3}
                    maxLength={200}
                    defaultValue={editReceipt?.reference}
                  />
                </label>
                <label>
                  Note / correction reason
                  <textarea
                    name="note"
                    required
                    minLength={3}
                    maxLength={1000}
                    defaultValue={editReceipt?.note}
                  />
                </label>
                {!editReceipt && (
                  <label>
                    Payment proof
                    <input
                      name="file"
                      type="file"
                      accept="image/png,image/jpeg,application/pdf"
                    />
                  </label>
                )}
                <div className={styles.collectionActions}>
                  <button className="button">Submit for approval</button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowCollection(false);
                      setEditReceipt(null);
                    }}
                  >
                    Close collection form
                  </button>
                  {editReceipt && (
                    <button type="button" onClick={() => setEditReceipt(null)}>
                      Cancel edit
                    </button>
                  )}
                </div>
              </fieldset>
            </form>
          </WorkspacePanel>
        )}

        {!fixedEventId && tab === "Overview" && data && (
          <section aria-labelledby="finance-events-title">
            <div className={styles.sectionHeading}>
              <h2 id="finance-events-title">Events</h2>
              <div className={styles.eventTools}>
                <input
                  type="search"
                  aria-label="Search events by name"
                  placeholder="Search events by name"
                  maxLength={160}
                  value={eventQuery}
                  onChange={(event) => setEventQuery(event.target.value)}
                />
                <details className={styles.eventMenu}>
                  <summary>
                    Filter{(eventMonths.length > 0 || eventYear) && " •"}
                  </summary>
                  <div className={styles.eventPopup}>
                    <fieldset className={styles.monthChoices}>
                      <legend>Months</legend>
                      {financeMonths.map((month) => (
                        <label key={month.value}>
                          <input
                            type="checkbox"
                            checked={eventMonths.includes(month.value)}
                            onChange={(event) => {
                              const checked = event.target.checked;
                              setEventMonths((previous) =>
                                checked
                                  ? [...previous, month.value]
                                  : previous.filter(
                                      (value) => value !== month.value,
                                    ),
                              );
                            }}
                          />
                          {month.label}
                        </label>
                      ))}
                    </fieldset>
                    <label>
                      Year
                      <select
                        value={eventYear}
                        onChange={(event) => setEventYear(event.target.value)}
                      >
                        <option value="">All years</option>
                        {eventYears.map((year) => (
                          <option key={year} value={year}>
                            {year}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setEventMonths([]);
                        setEventYear("");
                      }}
                    >
                      Clear date filters
                    </button>
                  </div>
                </details>
                <details className={styles.eventMenu}>
                  <summary
                    aria-label="Export filtered events"
                    title="Export filtered events"
                  >
                    <svg
                      aria-hidden="true"
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                    >
                      <path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" />
                    </svg>
                  </summary>
                  <div className={styles.eventPopup}>
                    {["pdf", "xlsx"].map((format) => (
                      <button
                        key={format}
                        disabled={busy || !visibleEvents.length}
                        onClick={(event) => {
                          event.currentTarget
                            .closest("details")
                            ?.removeAttribute("open");
                          openExport(format,new URLSearchParams({
                            scope:"events",q:eventQuery,year:eventYear,months:eventMonths.join(","),
                          }));
                        }}
                      >
                        {format === "pdf" ? "Export PDF" : "Export Excel"}
                      </button>
                    ))}
                  </div>
                </details>
              </div>
              <div
                className={`segmented ${styles.viewSwitch}`}
                role="group"
                aria-label="Event view"
              >
                <button
                  aria-pressed={eventView === "cards"}
                  onClick={() => setEventView("cards")}
                >
                  Card view
                </button>
                <button
                  aria-pressed={eventView === "list"}
                  onClick={() => setEventView("list")}
                >
                  List view
                </button>
              </div>
              <span>
                {visibleEvents.length}{" "}
                {visibleEvents.length === 1 ? "event" : "events"}
              </span>
            </div>
            {(eventMonths.length > 0 || eventYear) &&
              (() => {
                const eventIds = new Set(
                  visibleEvents.map((event) => event.id),
                );
                const totals = financeTotals(
                  data.entries.filter((entry) => entry.event_id !== null && eventIds.has(entry.event_id)),
                );
                return (
                  <p className={styles.basis}>
                    <strong>{financePeriodLabel(eventFilters)}</strong> ·
                    Collected {rupees(totals.received)} · Spent{" "}
                    {rupees(totals.expenses)} · {balanceLabel(totals.netResult)}
                  </p>
                );
              })()}
            {visibleEvents.length ? (
              eventView === "cards" ? (
                <div className={styles.eventGrid}>
                  {visibleEvents.map((e) => {
                    const totals = financeTotals(
                      data.entries.filter((r) => r.event_id === e.id),
                    );
                    return (
                      <Link
                        key={e.id}
                        href={`/admin/workspaces/payments/events/${e.id}`}
                        className={styles.eventCard}
                      >
                        <div className={styles.cardDate}>
                          {new Date(e.starts_at).toLocaleDateString("en-IN", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                            timeZone: "Asia/Kolkata",
                          })}
                          <span>
                            {e.status === "historical"
                              ? "Past"
                              : e.archived_at
                                ? "Archived"
                                : e.completed_at
                                  ? "Completed"
                                  : e.status === "draft"
                                    ? "Draft"
                                    : e.status === "cancelled"
                                      ? "Cancelled"
                                      : "Event"}
                          </span>
                        </div>
                        <h3>{e.title}</h3>
                        <p className={styles.cardMeta}>
                          {e.location || "Venue not specified"} ·{" "}
                          {e.participant_count}{" "}
                          {e.participant_count === 1
                            ? "participant"
                            : "participants"}
                        </p>
                        <dl className={styles.cardMoney}>
                          <div>
                            <dt>Total collected</dt>
                            <dd>{rupees(totals.received)}</dd>
                          </div>
                          <div>
                            <dt>Total spent</dt>
                            <dd>{rupees(totals.expenses)}</dd>
                          </div>
                        </dl>
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <div
                  className="table-scroll"
                  tabIndex={0}
                  role="region"
                  aria-label="Event finance list"
                >
                  <table className="operations-table">
                    <thead>
                      <tr>
                        <th>Event</th>
                        <th>Date</th>
                        <th>Venue</th>
                        <th>Participants</th>
                        <th className={styles.number}>Total collected</th>
                        <th className={styles.number}>Total spent</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleEvents.map((e) => {
                        const totals = financeTotals(
                          data.entries.filter((r) => r.event_id === e.id),
                        );
                        return (
                          <tr key={e.id}>
                            <td>
                              <Link
                                href={`/admin/workspaces/payments/events/${e.id}`}
                              >
                                {e.title}
                              </Link>
                            </td>
                            <td>
                              {new Date(e.starts_at).toLocaleDateString(
                                "en-IN",
                                {
                                  day: "numeric",
                                  month: "short",
                                  year: "numeric",
                                  timeZone: "Asia/Kolkata",
                                },
                              )}
                            </td>
                            <td>{e.location || "Venue not specified"}</td>
                            <td>{e.participant_count}</td>
                            <td className={styles.number}>
                              {rupees(totals.received)}
                            </td>
                            <td className={styles.number}>
                              {rupees(totals.expenses)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : (
              <p>
                {data.events.length
                  ? "No events match your search and filters."
                  : "No events yet."}
              </p>
            )}
          </section>
        )}
        {fixedEventId && tab === "Income" && <div className={styles.tabs} role="group" aria-label="Income categories">
          {["Participant income", "Other income"].map(view => <button type="button" key={view}
            aria-pressed={incomeView === view} onClick={() => {setIncomeView(view);setSheet(undefined);}}>{view}</button>)}
        </div>}
        {fixedEventId && tab === "Income" && !incomeSheet && data && (
          <WorkspacePanel title="Participant income">
            {writer && <form className="action-row" onSubmit={event => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              form.set("details", JSON.stringify({action:"participant.import",eventId}));
              void run(async () => {
                const response = await fetch("/api/staff/finance",{method:"POST",body:form});
                const result = await response.json();
                if (!response.ok) throw Error(result.error);
              },"Payment rows imported for approval.");
            }}>
              <label>Upload payment spreadsheet<input name="file" type="file" accept=".xlsx,.csv" required /></label>
              <button className="button secondary" disabled={busy}>Import payments</button>
              <a download="participant-income.csv" href={"data:text/csv;charset=utf-8,"+encodeURIComponent("Participant name,Email,Amount,Collection mode,Payment timestamp\r\n")}>Download template</a>
            </form>}
            {!paidRegistrations.length && !participantReceipts.length ? <WorkspaceEmptyState icon="wallet"
              title="No participant payments recorded"
              description={writer ? "Record a payment or import a spreadsheet. Paid event registrations will appear here automatically." : "Confirmed participant payments will appear here when they are recorded."}
              actionLabel={writer ? "Add participant income" : undefined} onAction={() => setManualIncome(true)} /> :
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Participant income">
              <table className="operations-table">
                <thead><tr><th>Participant</th><th>Email</th><th>Amount</th><th>Collection mode</th><th>Payment time</th><th>Status</th><th>Receipt</th></tr></thead>
                <tbody>
                  {paidRegistrations.map(row => {
                    const receipt = receipts.find(entry => entry.registration_id === row.id && entry.kind === "receipt" && entry.status === "approved");
                    return <tr key={row.id}><td>{row.name}</td><td>{row.email}</td><td>{moneyCell(receipt?.amount_paise ?? row.fee_paise)}</td>
                      <td>{receipt?.method || "—"}</td><td>{receipt?.payment_at ? approvalDateFormat.format(new Date(receipt.payment_at)) : receipt?.entry_date ?? "—"}</td><td>Paid</td><td><PaymentReceiptActions registration={row.id} email={row.email} /></td></tr>;
                  })}
                  {participantReceipts.map(entry =>
                    <tr key={entry.id}><td><button className="link-button" type="button" onClick={() => openReview(entry)}>{entry.manual_participant_name}</button></td>
                      <td>{entry.participant_email ?? "—"}</td><td>{moneyCell(entry.amount_paise)}</td><td>{entry.method}</td>
                      <td>{entry.payment_at ? new Date(entry.payment_at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"}) : "—"}</td><td>{approvalStatus(entry)}</td><td>{entry.status === "approved" && <PaymentReceiptActions entry={entry.id} email={entry.participant_email} />}</td></tr>
                  )}
                </tbody>
              </table>
            </div>}
            {participantHistory.length > 0 && <details open={initialIncome || undefined}><summary className="button secondary">Payment history, refunds and corrections{participantHistory.some(entry => entry.status === "submitted") ? " · Review pending" : ""}</summary>{receiptTable(participantHistory)}</details>}
          </WorkspacePanel>
        )}
        {manualIncome && writer && <ProfileInspector modal label="Add participant income" barLabel="Add participant income" onClose={() => setManualIncome(false)} closeDisabled={busy}>
          <form className="member-settings" onSubmit={event => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const paymentAt = form.get("timestamp") ? String(form.get("timestamp")) + "+05:30" : "";
            void run(async () => {
              await api("/api/staff/finance",{action:"receipt.create",id:crypto.randomUUID(),eventId,
                participantName:form.get("name"),participantEmail:form.get("email"),amountPaise:Math.round(Number(form.get("amount"))*100),
                date:form.get("date") || (paymentAt ? paymentAt.slice(0,10) : financeToday()), method:form.get("method"),paymentAt});
              setManualIncome(false);
            },"Participant income submitted for approval.");
          }}>
            <fieldset disabled={busy} className="form-grid">
              <label>Participant name<input name="name" required maxLength={160} /></label>
              <label>Email<input name="email" type="email" required /></label>
              <label>Amount (₹)<input name="amount" type="number" min="0.01" max="1000000" step="0.01" required /></label>
              <label>Collection mode<input name="method" required maxLength={80} /></label>
              <label>Income date<input name="date" type="date" /></label>
              <label>Payment timestamp (IST)<input name="timestamp" type="datetime-local" /></label>
              <button className="button">Submit for approval</button>
            </fieldset>
            {message && <p role="alert">{message}</p>}
          </form>
        </ProfileInspector>}
        {fixedEventId && incomeSheet && receipts.some(entry => !entry.registration_id && !entry.manual_participant_name) && (
          <WorkspacePanel title="Other income history">
            {receiptTable(receipts.filter(entry => !entry.registration_id && !entry.manual_participant_name))}
          </WorkspacePanel>
        )}
        {detailView && (tab === "Expenses" || incomeSheet) && data && (
          <WorkspacePanel>
            {!sheets.length && sheet === undefined && (
              <WorkspaceEmptyState
                icon="wallet"
                title={incomeSheet ? "No other income yet" : "No expenses yet"}
                description={
                  expenseWriter
                    ? incomeSheet ? "Add an income entry and submit it for approval." : "Add the first expense and submit it for approval."
                    : incomeSheet ? "Income submissions will appear here once an admin adds them." : "Expense submissions will appear here once an admin adds them."
                }
                actionLabel={expenseWriter ? (incomeSheet ? "Add first income" : "Add first expense") : undefined}
                onAction={() => beginSheet()}
              />
            )}

            {sheets.some((s) => s.status === "superseded") && (
              <details>
                <summary>{incomeSheet ? "Previous income sheets" : "Previous expense sheets"}</summary>
                {sheets
                  .filter((s) => s.status === "superseded")
                  .map((s) => (
                    <p key={s.id}>
                      {s.label} · {rupees(s.amount_paise)}{" "}
                      <span className={styles.sheetStatus}>
                        {approvalStatus(s)}
                      </span>
                    </p>
                  ))}
              </details>
            )}
            {sheets
              .filter((s) => s.status !== "superseded")
              .map((s) => (
                <section key={s.id} className={styles.sheet}>
                  <div
                    className="table-scroll"
                    role="region"
                    tabIndex={0}
                    aria-label={incomeSheet ? "Income sheet lines" : "Expense sheet lines"}
                  >
                    <table className="operations-table">
                      <thead>
                        <tr>
                          <th>Header</th>
                          <th>Description / vendor</th>
                          <th>Date</th>
                          <th className={styles.number}>Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {s.lines.map((l, i) => (
                          <tr key={i}>
                            <td>{l.header}</td>
                            <td>
                              {l.description}
                              <small>
                                {[l.category, l.vendor, l.voucherNumber && `Voucher ${l.voucherNumber}`,
                                  l.taxKind && `${l.taxKind.toUpperCase()} ${(l.taxBasisPoints ?? 0) / 100}%`].filter(Boolean).join(" · ")}
                                {l.note && ` · ${l.note}`}
                                {l.attachmentId && <a href={`/api/staff/finance/attachments/${l.attachmentId}`}>Download attachment</a>}
                              </small>
                            </td>
                            <td>{l.date}</td>
                            <td className={styles.number}>
                              {moneyCell(l.amountPaise)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <th colSpan={3}>{incomeSheet ? "Total income" : "Total expenses"}</th>
                          <td className={styles.number}>
                            {moneyCell(s.amount_paise)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  <span className={styles.sheetStatus}>
                    {approvalStatus(s)}
                  </span>
                  {expenseWriter &&
                    (s.status === "approved" ||
                      (["draft", "returned", "submitted"].includes(s.status) &&
                        (s.created_by === data?.actorId || (s.status === "submitted" && data?.canEditSubmittedSheets)))) && (
                      <button onClick={() => beginSheet(s)}>
                        {s.status === "approved"
                          ? "Create revised sheet"
                          : "Edit sheet"}
                      </button>
                    )}
                </section>
              ))}
            {sheet !== undefined && expenseWriter && (
              <form
                className="member-settings"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget),
                    submit =
                      (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
                        "value",
                      ) === "submit";
                  void run(async () => {
                    const payload = {
                      action: (incomeSheet ? "income." : "sheet.") + (sheet ? "save" : "add"),
                      id: newSheetId.current,
                      eventId,
                      existingId:
                        sheet && ["draft", "returned", "submitted"].includes(sheet.status)
                          ? sheet.id
                          : undefined,
                      version: sheet?.version,
                      replacesId:
                        sheet?.status === "approved"
                          ? sheet.id
                          : sheet?.replaces_id,
                      void: lines.length === 0 && !!sheet,
                      date: lines[0]?.date || sheet?.entry_date || financeToday(),
                      lines,
                      note: f.get("note") ?? sheet?.note ?? "",
                      submit,
                    };
                    if (Object.keys(lineFiles).length) {
                      const upload = new FormData();
                      upload.set("details",JSON.stringify(payload));
                      for (const [index,file] of Object.entries(lineFiles)) upload.set("file-"+index,file);
                      const response = await fetch("/api/staff/finance",{method:"POST",body:upload});
                      if (!response.ok) throw Error((await response.json()).error);
                    } else await api("/api/staff/finance",payload);
                    setSheet(undefined);
                    setLineFiles({});
                  }, submit ? (incomeSheet ? "Income submitted for approval." : "Expenses submitted for approval.") : (incomeSheet ? "Income draft saved." : "Expense draft saved."));
                }}
              >
                <fieldset disabled={busy}>
                  <legend>
                    {sheet?.status === "approved"
                      ? "Revise approved sheet"
                      : incomeSheet ? "Draft income sheet" : "Draft expense sheet"}
                  </legend>
                  <button type="button" className="button secondary" onClick={() => setCategoryOpen(value => !value)} aria-expanded={categoryOpen}>
                    Add {incomeSheet ? "income" : "expense"} category
                  </button>
                  {categoryOpen && <div className="action-row">
                    <label>Category name<input value={categoryName} maxLength={160} onChange={event => setCategoryName(event.target.value)} /></label>
                    <button type="button" disabled={!categoryName.trim()} onClick={() => void run(async () => {
                      await api("/api/staff/finance",{action:"category.add",kind:incomeSheet ? "income" : "expenses",name:categoryName});
                      setCategoryOpen(false);setCategoryName("");
                    },"Category saved.")}>Save category</button>
                  </div>}
                  <datalist id="finance-sheet-categories">{Array.from(new Set([
                    ...(incomeSheet ? ["Sponsorship", "Donation", "Other income"] : ["Venue", "Catering", "Travel", "Printing", "Other expense"]),
                    ...data.categories.filter(category => category.kind === (incomeSheet ? "income" : "expenses")).map(category => category.name),
                  ])).map(name => <option key={name} value={name} />)}</datalist>
                  {!incomeSheet && <datalist id="finance-sheet-suppliers">{data.suppliers.map(name => <option key={name} value={name} />)}</datalist>}
                  {lines.map((l, index) => {
                    const updateLine = (changes: Partial<ExpenseLineDraft>) => setLines(rows => rows.map((row,i) => i === index ? { ...row, ...changes } : row));
                    return <div key={index} className={`${styles.line} ${styles.compactLine}`}>
                      <strong>Line {index + 1}</strong>
                      <label>{incomeSheet ? "Income date" : "Expense date"}<input type="date" value={l.date ?? ""} onChange={event => updateLine({date:event.target.value})}/></label>
                      <label>
                        {incomeSheet ? "Income header" : "Expense header"}
                        <input required maxLength={160} value={l.header}
                          onChange={(e) => {
                            const header = e.target.value;
                            setLines((rows) => rows.map((row, i) => i === index ? {
                              ...row, header, description: row.description === row.header ? header : row.description,
                            } : row));
                          }} />
                      </label>
                      <label>Remarks<input maxLength={1000} value={l.note ?? ""} onChange={event => {
                        const note = event.target.value;
                        setLines(rows => rows.map((row,i) => i === index ? {...row,note} : row));
                      }} /></label>
                      <label>Category<input list="finance-sheet-categories" maxLength={160} value={l.category ?? ""} onChange={e => updateLine({category:e.target.value})}/></label>
                      <label>
                        {l.taxKind ? "Amount before tax (₹)" : "Amount (₹)"}
                        <input type="number" required min="0.01" max="1000000" step="0.01"
                          value={l.amountPaise / 100 || ""}
                          onChange={(e) => {
                            const amountPaise = Math.round(Number(e.target.value) * 100);
                            setLines((rows) => rows.map((row, i) => i === index ? { ...row, amountPaise } : row));
                          }} />
                      </label>
                      {!incomeSheet && <>
                        <label>Supplier name<input list="finance-sheet-suppliers" maxLength={160} value={l.vendor ?? ""} onChange={e => updateLine({vendor:e.target.value})}/></label>
                        <label>Supplier voucher no.<input maxLength={100} value={l.voucherNumber ?? ""} onChange={e => updateLine({voucherNumber:e.target.value})}/></label>
                        <div className={styles.taxOptions}>
                          <span>Tax</span>
                          <div>{(["gst","cgst"] as const).map(kind => <label key={kind}>
                            <input type="checkbox" checked={l.taxKind===kind} onChange={e => updateLine({taxKind:e.target.checked?kind:undefined,taxBasisPoints:0})}/>{kind.toUpperCase()}
                          </label>)}</div>
                          {l.taxKind && <details key={l.taxKind} open>
                            <summary>Tax settings</summary>
                            <label>{l.taxKind.toUpperCase()} rate (%)<input key={l.taxKind} type="number" min="0.01" max="100" step="0.01" required
                              defaultValue={l.taxBasisPoints ? l.taxBasisPoints / 100 : ""}
                              onChange={e => updateLine({taxBasisPoints: Math.round(Number(e.target.value) * 100)})}/></label>
                          </details>}
                        </div>
                      </>}
                      <label>Attachment (optional)<input type="file" accept="application/pdf,image/jpeg,image/png" onChange={event => {
                        const file = event.target.files?.[0];
                        setLineFiles(previous => {
                          const next = {...previous};
                          if (file) next[index] = file; else delete next[index];
                          return next;
                        });
                      }} /></label>
                      {l.attachmentId && <a href={`/api/staff/finance/attachments/${l.attachmentId}`}>Download saved attachment</a>}
                      <button
                        type="button"
                        disabled={lines.length === 1}
                        onClick={() =>
                          {
                            setLines(lines.filter((_, i) => i !== index));
                            setLineFiles(previous => Object.fromEntries(Object.entries(previous)
                              .filter(([key]) => Number(key) !== index)
                              .map(([key,file]) => [Number(key) > index ? Number(key) - 1 : Number(key),file])));
                          }
                        }
                      >
                        Remove line
                      </button>
                    </div>;
                  })}
                  <button
                    type="button"
                    disabled={lines.length >= 200}
                    onClick={() => setLines([...lines, emptyLine()])}
                  >
                    {incomeSheet ? "Add income line" : "Add expense line"}
                  </button>
                  <p>
                    <strong>
                      Total:{" "}
                      {rupees(lines.reduce((n, l) => n + l.amountPaise + (l.taxKind ? Math.round(l.amountPaise * (l.taxBasisPoints ?? 0) / 10000) : 0), 0))}
                    </strong>
                  </p>
                  {(sheet?.status === "approved" || sheet?.replaces_id) && (
                    <label>
                      Correction reason
                      <textarea name="note" maxLength={1000} required minLength={3}
                        defaultValue={sheet.status === "approved" ? "" : sheet.note} />
                    </label>
                  )}
                  {message && <p role="alert">{message}</p>}
                  <div className="action-row">
                    {sheet?.status !== "submitted" && <button type="submit" value="draft" formNoValidate>Save draft</button>}
                    <button type="submit" className="button" value="submit">
                      {incomeSheet ? "Submit income for approval" : "Submit expenses for approval"}
                    </button>
                    <button type="button" onClick={() => { setMessage(""); setSheet(undefined); }}>
                      Cancel edit
                    </button>
                  </div>
                </fieldset>
              </form>
            )}
          </WorkspacePanel>
        )}
        {tab === "Approvals" && (
          <WorkspacePanel
            title={
              data?.reviewer
                ? "Super-admin approval queue"
                : "Member receipt verification"
            }
          >
            <p>
              {data?.reviewer
                ? data.reviewScope === "expenses"
                  ? "Review submitted expense sheets."
                  : "Review admin-created receipts, refunds, and complete expense sheets."
                : "Review the member’s payment proof before confirming receipt. No super-admin approval is needed."}
            </p>
            {submissions.length ? (
              <ul className={styles.submissions}>
                {[...pending, ...reviewed].map((entry) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      className={styles.submission}
                      aria-haspopup="dialog"
                      onClick={() => openReview(entry)}
                    >
                      <span>
                        <span className={styles.submissionHeading}>
                          <strong>{entry.event_title}</strong>
                          {Object.entries(submissionDates(entry)).map(
                            ([status, date]) =>
                              date && (
                                <span
                                  key={status}
                                  className={styles.submissionDate}
                                >
                                  {status === "submitted"
                                    ? "Submitted"
                                    : "Approved"}{" "}
                                  <time dateTime={date}>
                                    {approvalDateFormat.format(new Date(date))}
                                  </time>
                                </span>
                              ),
                          )}
                        </span>
                        <small>{entry.participant_name ?? entry.label}</small>
                      </span>
                      <span className={styles.amount}>
                        {rupees(entry.amount_paise)}
                      </span>
                      <span
                        className={styles.approvalStatus}
                        data-status={entry.status}
                      >
                        {approvalStatus(entry)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No submissions yet.</p>
            )}
          </WorkspacePanel>
        )}
        {review && (
          <dialog
            ref={reviewDialog}
            className={styles.reviewDialog}
            aria-labelledby={reviewHeadingId}
            onCancel={(event) => {
              event.preventDefault();
              setReview(null);
            }}
          >
            <header className={styles.reviewHeader}>
              <h2 id={reviewHeadingId} tabIndex={-1}>
                Submission details
              </h2>
              <button
                type="button"
                aria-label="Close details"
                onClick={() => setReview(null)}
              >
                ×
              </button>
            </header>
            <div className={styles.reviewSummary}>
              <div>
                <h3>{review.event_title}</h3>
                <p>{review.participant_name ?? review.label}</p>
              </div>
              <div className={styles.reviewAmount}>
                <strong>{rupees(review.amount_paise)}</strong>
                <span
                  className={styles.approvalStatus}
                  data-status={review.status}
                >
                  {approvalStatus(review)}
                </span>
              </div>
            </div>
            <dl className={styles.reviewFacts}>
              <div>
                <dt>Type</dt>
                <dd>
                  {["expenses","income"].includes(review.kind)
                    ? review.kind === "income" ? "Income sheet" : "Expense sheet"
                    : review.kind === "refund"
                      ? "Refund"
                      : "Receipt"}
                </dd>
              </div>
              <div>
                <dt>Transaction date</dt>
                <dd>{review.entry_date}</dd>
              </div>
              <div>
                <dt>Submitted by</dt>
                <dd>{review.creator_name}</dd>
              </div>
              {review.method && (
                <div>
                  <dt>Method</dt>
                  <dd>{review.method}</dd>
                </div>
              )}
              {review.reference && (
                <div>
                  <dt>Reference</dt>
                  <dd>{review.reference}</dd>
                </div>
              )}
            </dl>
            {review.note && (
              <div className={styles.reviewSection}>
                <h3>Submission note</h3>
                <p>{review.note}</p>
              </div>
            )}
            {review.lines.length > 0 && (
              <div className={styles.reviewSection}>
                <h3>{review.kind === "income" ? "Income lines" : "Expense items"}</h3>
                <ul className={styles.reviewItems}>
                  {review.lines.map((line, index) => (
                    <li key={index}>
                      <span>
                        <strong>{line.header}</strong>
                        <small>
                          {line.description} · {line.date}
                          {line.note && <> · {line.note}</>}
                          {line.attachmentId && <a href={`/api/staff/finance/attachments/${line.attachmentId}`}>Download attachment</a>}
                        </small>
                      </span>
                      <span className={styles.amount}>
                        {rupees(line.amountPaise)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {!["expenses","income"].includes(review.kind) && (
              <div className={styles.reviewSection}>
                <h3>Payment proof</h3>
                {review.proof_id ? (
                  <a
                    href={`/api/finance/proofs/${review.proof_id}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {review.proof_type?.startsWith("image/") && (
                      /* Private evidence must bypass public image optimization. */
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        className={styles.proof}
                        src={`/api/finance/proofs/${review.proof_id}`}
                        alt="Submitted payment proof"
                      />
                    )}
                    Open payment proof
                  </a>
                ) : (
                  <p>No proof attached.</p>
                )}
              </div>
            )}
            {(review.history.length > 0 || review.review_note) && (
              <details className={styles.reviewSection}>
                <summary>Review history</summary>
                {review.review_note && (
                  <p>
                    {review.reviewer_name}: {review.review_note}
                  </p>
                )}
                <ol className={styles.reviewHistory}>
                  {review.history.map((item, index) => (
                    <li key={index}>
                      <strong>{item.action.replaceAll("_", " ")}</strong>
                      <small>
                        {item.actor} ·{" "}
                        {new Date(item.created_at).toLocaleString("en-IN", {
                          timeZone: "Asia/Kolkata",
                        })}
                      </small>
                      {item.details.reason && <p>{item.details.reason}</p>}
                    </li>
                  ))}
                </ol>
              </details>
            )}
            {review.status === "submitted" &&
              data &&
              review.created_by !== data.actorId &&
              canReviewFinanceEntry(data.reviewScope, review) && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget),
                      action = (
                        e.nativeEvent as SubmitEvent
                      ).submitter?.getAttribute("value");
                    void run(async () => {
                      await api("/api/staff/finance", {
                        action,
                        eventId: review.event_id,
                        id: review.id,
                        version: review.version,
                        reason: f.get("reason"),
                      });
                      setReview(null);
                    });
                  }}
                >
                  <fieldset
                    className={styles.reviewDecision}
                    disabled={busy || reviewClosed}
                  >
                    {review.source === "member" && review.kind === "receipt" && <p>Check the deposit against the bank statement before approving.</p>}
                    <label>
                      Review reason
                      <textarea
                        name="reason"
                        required
                        minLength={3}
                        maxLength={1000}
                      />
                    </label>
                    <div className={styles.reviewActions}>
                      <button type="submit" className="button" value="approve">
                        {["expenses","income"].includes(review.kind)
                          ? review.kind === "income" ? "Approve income sheet" : "Approve expense sheet"
                          : review.kind === "refund"
                            ? "Approve refund"
                            : "Approve payment"}
                      </button>
                      <button type="submit" value="return">
                        {review.source === "member"
                          ? "Reject with reason"
                          : "Return for correction"}
                      </button>
                    </div>
                  </fieldset>
                </form>
              )}
            {(["expenses","income"].includes(review.kind) ? expenseWriter : writer) &&
              !reviewClosed &&
              review.status === "approved" &&
              !review.registration_id && (
                <button
                  disabled={busy}
                  onClick={() => {
                    const reason = window.prompt(
                      "Reason for voiding this approved record",
                    );
                    if (!reason) return;
                    void run(async () => {
                      await api("/api/staff/finance", {
                        action:
                          ["expenses","income"].includes(review.kind)
                            ? review.kind === "income" ? "income.save" : "sheet.save"
                            : "receipt.correct",
                        id: crypto.randomUUID(),
                        eventId: review.event_id,
                        replacesId: review.id,
                        void: true,
                        submit: true,
                        date: financeToday(),
                        lines: [],
                        amountPaise: 0,
                        label: review.label,
                        method: review.method || "Correction",
                        reference: review.reference || "Void correction",
                        note: reason,
                      });
                      setReview(null);
                    });
                  }}
                >
                  Submit void for approval
                </button>
              )}
            {message && <p role="status">{message}</p>}
          </dialog>
        )}
      </div>
    </div>
  );
}
