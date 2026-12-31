"use client";
import { LedgerGstWorkpapers } from "./ledger-gst-workpapers";
import {
  analyticalScopes,
  type LedgerAnalysis,
} from "@/domain/ledger-analysis";
import { LedgerAutomaticTdsFields } from "./ledger-automatic-tds-fields";
import type { AutomaticTdsSnapshot } from "@/lib/ledger-automatic-tds";
import { ApiError } from "./operations-client";
import { LedgerTdsWorkpapers } from "./ledger-tds-workpapers";
import { LedgerOpeningWorkpapers } from "./ledger-opening-workpapers";
import { LedgerBookSwitcher } from "./ledger-book-switcher";
import { LedgerReportPreview } from "./ledger-report-preview";
import { LedgerBookSummary } from "./ledger-book-summary";
import { LedgerMasterPurpose } from "./ledger-master-purpose";
import { LedgerEventSources } from "./ledger-event-sources";
import { LedgerOverview } from "./ledger-overview";
import { PortalIcon } from "./portal-icon";
import type { LedgerDestination } from "@/domain/ledger-overview";
import type { LedgerConfigurationKind } from "@/domain/ledger-configuration";
import { FinanceDocumentsWorkspace } from "./finance-documents-workspace";
import { LedgerTransactionImport } from "./ledger-transaction-import";
import { LedgerSources } from "./ledger-sources";
import { MasterSearch, type Account } from "./ledger-master-search";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "./operations-client";
import { useUnsavedProfile } from "./use-unsaved-profile";
import { LedgerBookConfiguration } from "./ledger-book-configuration";
import { LedgerMasterProfile } from "./ledger-master-profile";
import { LedgerMasterAmendments } from "./ledger-master-amendments";
import {
  ledgerBooks,
  ledgerDate,
  ledgerSearch,
  ledgerUnits,
  ledgerAmount,
  type LedgerBook,
  type LedgerUnit,
} from "@/domain/ledger-system";
import { rupeesToPaise, percentageToBps } from "@/domain/accounting-voucher";
import styles from "./unified-ledger-workspace.module.css";

type Voucher = {
  id: string;
  reversal_of?: string | null;
  reversal_id?: string | null;
  source_receipt_id?: string | null;
  supporting_documents?: { id: string; status: string }[];
  origin?: {
    source_id: string;
    source_kind: string;
    event_id: string | null;
    label: string;
    documents: { id: string; status: string }[];
  } | null;
  kind: string;
  entry_date: string;
  narration: string;
  number: string | null;
  status: string;
  version: number;
  created_by: string;
  payload: Record<string, unknown>;
  calculation: {
    accounts?: { id: string; code: string; name: string }[];
    lines: {
      accountId: string;
      debitPaise: number;
      creditPaise: number;
      memo: string;
    }[];
    totalPaise: number;
  };
  policy_snapshot: { effectiveFrom?: string; version?: number };
  numbering_snapshot?: {
    effectiveFrom?: string;
    version?: number;
    sequence?: string;
  };
};
type Accounts = {
  accounts: Account[];
  actorId: string;
  hasMore: boolean;
  permissions: { prepare: boolean; review: boolean };
};
type Vouchers = {
  vouchers: Voucher[];
  actorId: string;
  hasMore: boolean;
  permissions: { prepare: boolean; review: boolean; post: boolean };
  history: {
    entity_id: string;
    action: string;
    reason: string;
    version: number;
    recorded_at: string;
  }[];
};
type Dirty = { onDirty: (dirty: boolean) => void };
const endpoint = (book: LedgerBook, part: string) =>
  `/api/staff/ledger/${part}?book=${book}`;
const statusName = (status: string) =>
  status === "approved"
    ? "Ready to post"
    : status === "submitted"
      ? "Pending review"
      : status[0].toUpperCase() + status.slice(1);

export function UnifiedLedgerWorkspace({ legacy }: { legacy: ReactNode }) {
  const [book, setBook] = useState<LedgerBook>();
  const [module, setModule] = useState("Overview");
  const [dirty, setDirty] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [voucherMode, setVoucherMode] = useState("Entry");
  const [importMode, setImportMode] = useState("Masters");
  const [queueFilter, setQueueFilter] = useState("");
  const [recordSearch, setRecordSearch] = useState("");
  const [recordId, setRecordId] = useState("");
  const [settingSection, setSettingSection] = useState("company");
  const [status, setStatus] = useState<{
    configured: boolean;
    canEnter: boolean;
    canPrepare: boolean;
    legacyAvailable: boolean;
  }>();
  const [statusError, setStatusError] = useState("");
  const [periodsError, setPeriodsError] = useState("");
  const [periods, setPeriods] = useState<
    {
      id: string;
      code: string;
      starts_on: string;
      ends_on: string;
      status: string;
    }[]
  >([]);
  const [contextReady, setContextReady] = useState(false);
  const { guard, dialog } = useUnsavedProfile(dirty);

  useEffect(() => {
    if (!contextReady) return;
    const url = new URL(window.location.href);
    const values = {
      book,
      ledgerView: book ? module : undefined,
      ledgerArea: book ? voucherMode : undefined,
      ledgerSetting: book ? settingSection : undefined,
      ledgerFilter: book ? queueFilter : undefined,
      ledgerSearch: book ? recordSearch : undefined,
      ledgerRecord: book ? recordId : undefined,
      ledgerFrom: book ? from : undefined,
      ledgerTo: book ? to : undefined,
    };
    for (const [key, value] of Object.entries(values)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    window.history.replaceState(null, "", url);
  }, [
    book,
    module,
    voucherMode,
    settingSection,
    queueFilter,
    recordSearch,
    recordId,
    from,
    to,
    contextReady,
  ]);
  useEffect(() => {
    let active = true;
    api<typeof status>("/api/staff/ledger/status")
      .then((value) => {
        if (!active) return;
        setStatus(value);
        const params = new URL(window.location.href).searchParams;
        const requested = params.get("book");
        const savedRecord = params.get("ledgerRecord") || "";
        if (/^[0-9a-f-]{36}$/i.test(savedRecord)) setRecordId(savedRecord);
        const savedSearch = params.get("ledgerSearch") || "";
        if (savedSearch.length <= 160) setRecordSearch(savedSearch);
        if (ledgerBooks.some((item) => item.id === requested)) {
          setBook(requested as LedgerBook);
          const view = params.get("ledgerView") || "Overview";
          if (
            [
              "Overview",
              "Vouchers",
              "Pending",
              "Daybook",
              "Events",
              "Chart of accounts",
              "Master creation",
              "Opening workpapers",
              "TDS workpapers",
              "GST workpapers",
              "Reports",
              "Settings",
              "Import",
            ].includes(view)
          )
            setModule(view);
          if (
            ["Entry", "Documents", "Sources & ownership"].includes(
              params.get("ledgerArea") || "",
            )
          )
            setVoucherMode(params.get("ledgerArea")!);
          if (
            ["company", "tds", "numbering", "statements", "periods"].includes(
              params.get("ledgerSetting") || "",
            )
          )
            setSettingSection(params.get("ledgerSetting")!);
          if (
            [
              "all",
              "rejected",
              "cancelled",
              "pending",
              "submitted",
              "draft",
              "returned",
              "approved",
              "posted",
            ].includes(params.get("ledgerFilter") || "")
          )
            setQueueFilter(params.get("ledgerFilter")!);
          for (const [key, setter] of [
            ["ledgerFrom", setFrom],
            ["ledgerTo", setTo],
          ] as const) {
            const value = params.get(key);
            if (value) {
              try {
                ledgerDate(value);
                setter(value);
              } catch {
                /* Ignore invalid convenience filters; the API validates dates. */
              }
            }
          }
        }
        setContextReady(true);
      })
      .catch((e) => {
        if (active) setStatusError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!book || !status?.configured || !status.canEnter) return;
    let active = true;
    api<{ periods: typeof periods }>(endpoint(book, "periods"))
      .then((value) => {
        if (active) {
          setPeriods(value.periods);
          setPeriodsError("");
        }
      })
      .catch((e) => {
        if (active) setPeriodsError(e.message);
      });
    return () => {
      active = false;
    };
  }, [book, module, status]);

  function chooseBook(next: LedgerBook | undefined) {
    setBook(next);
    setDirty(false);
    setFrom("");
    setTo("");
    setPeriods([]);
    setPeriodsError("");
    setRecordSearch("");
    setRecordId("");
    setQueueFilter("");
    if (!book || module === "Master creation") setModule("Overview");
  }
  function open(destination: LedgerDestination) {
    const apply = () => {
      setModule(destination.module);
      setDirty(false);
      setRecordSearch(destination.search || "");
      setRecordId(destination.recordId || "");
      setQueueFilter(destination.filter || "");
      if (destination.module === "Vouchers")
        setVoucherMode(destination.area || "Entry");
      if (destination.module === "Settings")
        setSettingSection(destination.area || "company");
      if (destination.from !== undefined) setFrom(destination.from);
      if (destination.to !== undefined) setTo(destination.to);
      if (destination.allDates) {
        setFrom("");
        setTo("");
      }
    };
    if (destination.afterSave) apply();
    else guard(apply);
  }

  if (!book || !status?.configured || !status.canEnter)
    return (
      <section
        className={`${styles.workspace} ${styles.financeShell}`}
        aria-label="Choose finance books"
        data-accounting-workspace
      >
        <header className={styles.choiceHeading}>
          <PortalIcon name="wallet" />
          <div>
            <h2>Two organisations. Separate books.</h2>
            <p>
              Which organization are you working on? Choose its ledger to see
              finances, review work and continue setup.
            </p>
          </div>
        </header>
        <div className={styles.books}>
          {ledgerBooks.map((item, index) => (
            <button
              className={styles.book}
              disabled={!status?.configured || !status.canEnter}
              type="button"
              key={item.id}
              onClick={() => chooseBook(item.id)}
            >
              <span className={styles.bookIndex}>
                {index === 0 ? "Association" : "Study Circle"}
              </span>
              <strong>{item.name}</strong>
              <span className={styles.bookEntry}>
                Open books <PortalIcon name="arrow" />
              </span>
            </button>
          ))}
        </div>
        {statusError && (
          <p role="alert" className={styles.error}>
            {statusError}
          </p>
        )}
        {!status && !statusError && (
          <p role="status">Checking finance database availability…</p>
        )}
        {status && !status.configured && (
          <p role="status">
            Separate finance databases are not configured in this environment.
            No book balance is available.
          </p>
        )}
        {status?.configured && !status.canEnter && (
          <p role="status">
            Your account does not have ledger access. Ask your administrator for
            the appropriate finance responsibility.
          </p>
        )}
        {status && !status.configured && status.legacyAvailable && (
          <details>
            <summary>Website finance records · unassigned to books</summary>
            {legacy}
          </details>
        )}
        <p className={styles.choiceNote}>
          Each book keeps its own settings, financial periods, evidence and
          posted ledger. Website records enter a book through ownership review.
        </p>
      </section>
    );

  const transactions = [
    "Vouchers",
    "Pending",
    "Daybook",
    "Import",
    "TDS workpapers",
    "GST workpapers",
  ].includes(module);
  const accounts = [
    "Master creation",
    "Chart of accounts",
    "Opening workpapers",
  ].includes(module);
  const active = transactions ? "Transactions" : accounts ? "Accounts" : module;
  const tabs = ["Overview", "Transactions", "Events", "Accounts", "Reports"];
  return (
    <section
      className={`${styles.workspace} ${styles.financeShell}`}
      aria-label="Book ledger workspace"
      data-accounting-workspace
    >
      <header className={styles.contextHeader}>
        <LedgerBookSwitcher book={book} dirty={dirty} onSwitch={chooseBook} />
        <div className={styles.contextActions}>
          <span className={styles.organizationBadge}>
            {book === "association"
              ? "Association books"
              : "Study Circle books"}
          </span>
          <button
            type="button"
            aria-current={module === "Settings" ? "page" : undefined}
            onClick={() => open({ module: "Settings" })}
          >
            <PortalIcon name="settings" /> Book settings
          </button>
          {status.canPrepare && (
            <button
              type="button"
              className={styles.primaryAction}
              onClick={() => open({ module: "Vouchers", area: "Entry" })}
            >
              <span aria-hidden="true">+</span> New voucher
            </button>
          )}
        </div>
      </header>
      {periodsError && (
        <p role="alert" className={styles.error}>
          Financial periods could not be read. {periodsError}
        </p>
      )}
      {module === "Settings" ? (
        <button
          type="button"
          className={styles.backButton}
          onClick={() => open({ module: "Overview" })}
        >
          <PortalIcon name="arrow" /> Back to finance
        </button>
      ) : (
        <div className={styles.navigationRow}>
          <nav className={styles.moduleNavigation} aria-label="Ledger modules">
            {tabs.map((item) => (
              <button
                type="button"
                key={item}
                aria-current={active === item ? "page" : undefined}
                onClick={() =>
                  open({
                    module:
                      item === "Transactions"
                        ? "Daybook"
                        : item === "Accounts"
                          ? "Chart of accounts"
                          : (item as "Events" | "Reports"),
                  })
                }
              >
                {item}
              </button>
            ))}
          </nav>
          <div className={styles.dateContext} aria-label="Ledger date range">
            <label>
              Financial period
              <select
                aria-label="Financial period"
                value={
                  periods.find((p) => p.starts_on === from && p.ends_on === to)
                    ?.id || ""
                }
                onChange={(event) =>
                  guard(() => {
                    const p = periods.find((p) => p.id === event.target.value);
                    setFrom(p?.starts_on || "");
                    setTo(p?.ends_on || "");
                  })
                }
              >
                <option value="">All records / custom dates</option>
                {periods
                  .filter(
                    (p) =>
                      !["draft", "returned", "rejected", "submitted"].includes(
                        p.status,
                      ),
                  )
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} / {p.status.replaceAll("_", " ")}
                    </option>
                  ))}
              </select>
            </label>
            <details className={styles.customDates}>
              <summary>Custom dates</summary>
              <div>
                <label>
                  From
                  <input
                    type="date"
                    value={from}
                    onChange={(event) =>
                      guard(() => setFrom(event.target.value))
                    }
                  />
                </label>
                <label>
                  To
                  <input
                    type="date"
                    value={to}
                    onChange={(event) => guard(() => setTo(event.target.value))}
                  />
                </label>
              </div>
            </details>
            <span className={styles.periodNote}>
              {periods
                .find((p) => p.starts_on === from && p.ends_on === to)
                ?.status.replaceAll("_", " ") || "Report date range"}
            </span>
          </div>
        </div>
      )}
      {transactions && (
        <nav
          className={styles.secondaryNavigation}
          aria-label="Transaction views"
        >
          {[
            ["New voucher", "Vouchers", "Entry", ""],
            ["Drafts & review", "Pending", "", "pending"],
            ["Ready to post", "Daybook", "", "approved"],
            ["Posted", "Daybook", "", "posted"],
            ["Documents", "Vouchers", "Documents", ""],
            ["Website sources", "Vouchers", "Sources & ownership", ""],
            ["Import", "Import", "", ""],
            ["TDS workpapers", "TDS workpapers", "", ""],
            ["RCM & ITC", "GST workpapers", "", ""],
          ]
            .filter(
              ([, target, area]) =>
                status.canPrepare ||
                !(target === "Vouchers" && area === "Entry"),
            )
            .map(([label, target, area, filter]) => (
              <button
                key={label}
                type="button"
                aria-pressed={
                  module === target &&
                  (target === "Vouchers"
                    ? voucherMode === area
                    : target === "Daybook"
                      ? (queueFilter || "approved") === filter
                      : true)
                }
                onClick={() =>
                  open({
                    module: target as LedgerDestination["module"],
                    area,
                    filter,
                  })
                }
              >
                {label}
              </button>
            ))}
        </nav>
      )}
      {accounts && (
        <nav className={styles.secondaryNavigation} aria-label="Account views">
          <button
            type="button"
            aria-pressed={module === "Chart of accounts"}
            onClick={() => open({ module: "Chart of accounts" })}
          >
            Chart of accounts
          </button>
          <button
            type="button"
            aria-pressed={module === "Master creation"}
            onClick={() => open({ module: "Master creation" })}
          >
            Master creation
          </button>
          <button
            type="button"
            aria-pressed={module === "Opening workpapers"}
            onClick={() => open({ module: "Opening workpapers" })}
          >
            Opening workpapers
          </button>
          <button
            type="button"
            onClick={() => {
              setImportMode("Masters");
              open({ module: "Import" });
            }}
          >
            Import accounts
          </button>
        </nav>
      )}
      <div
        key={`${book}:${module}:${voucherMode}:${from}:${to}:${queueFilter}:${recordSearch}:${recordId}:${settingSection}`}
      >
        {module === "Overview" || module === "Events" ? (
          <>
            {module === "Events" && (
              <LedgerEventSources book={book} onOpen={open} />
            )}
            <LedgerOverview
              book={book}
              from={from}
              to={to}
              onOpen={open}
              eventsOnly={module === "Events"}
            />
          </>
        ) : module === "Settings" ? (
          <LedgerBookConfiguration
            book={book}
            onDirty={setDirty}
            initialSection={
              settingSection as LedgerConfigurationKind | "periods"
            }
          />
        ) : module === "GST workpapers" ? (
          <LedgerGstWorkpapers book={book} onDirty={setDirty} onOpen={open} />
        ) : module === "TDS workpapers" ? (
          <LedgerTdsWorkpapers book={book} onDirty={setDirty} onOpen={open} />
        ) : module === "Opening workpapers" ? (
          <LedgerOpeningWorkpapers
            book={book}
            onDirty={setDirty}
            onOpen={open}
          />
        ) : accounts ? (
          <Masters
            book={book}
            create={module === "Master creation"}
            onDirty={setDirty}
          />
        ) : module === "Vouchers" ? (
          voucherMode === "Entry" ? (
            <VoucherPreparation
              book={book}
              onDirty={setDirty}
              initialDocumentId={recordId}
              onOpen={open}
            />
          ) : voucherMode === "Documents" ? (
            <FinanceDocumentsWorkspace
              book={book}
              onDirty={setDirty}
              initialDocumentId={recordId}
              onOpen={open}
            />
          ) : (
            <LedgerSources
              book={book}
              onDirty={setDirty}
              initialEventId={recordSearch}
              initialSourceId={recordId}
              onOpen={open}
            />
          )
        ) : module === "Pending" || module === "Daybook" ? (
          <VoucherQueue
            book={book}
            pending={module === "Pending"}
            from={from}
            to={to}
            onDirty={setDirty}
            initialFilter={queueFilter}
            initialSearch={recordSearch}
            onOpen={open}
          />
        ) : module === "Reports" ? (
          <Reports book={book} from={from} to={to} onOpen={open} />
        ) : (
          <>
            <nav
              className={styles.secondaryNavigation}
              aria-label="Import areas"
            >
              {["Masters", "Vouchers / opening / prior year"].map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={importMode === mode}
                  onClick={() =>
                    guard(() => {
                      setImportMode(mode);
                      setDirty(false);
                    })
                  }
                >
                  {mode}
                </button>
              ))}
            </nav>
            {importMode === "Masters" ? (
              <MasterImport book={book} onDirty={setDirty} />
            ) : (
              <LedgerTransactionImport book={book} onDirty={setDirty} />
            )}
          </>
        )}
      </div>
      <LedgerBookSummary
        key={`${book}:${module}:${from}:${to}`}
        book={book}
        from={from}
        to={to}
      />
      {dialog}
    </section>
  );
}

function Masters({
  book,
  create,
  onDirty,
}: Dirty & { book: LedgerBook; create: boolean }) {
  const [data, setData] = useState<Accounts>(),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false),
    [chartGroup, setChartGroup] = useState("");
  const blank = {
    code: "",
    name: "",
    class: "asset",
    groupName: "",
    tags: "",
    address: "",
    gstin: "",
    pan: "",
  };
  const [form, setForm] = useState(blank),
    [editing, setEditing] = useState<Account>(),
    [amendmentDirty, setAmendmentDirty] = useState(false);
  const [profile, setProfile] = useState<Record<string, string>>({});
  const dirty =
    JSON.stringify(form) !== JSON.stringify(blank) ||
    Object.keys(profile).length > 0;
  useEffect(() => {
    onDirty(dirty || amendmentDirty);
    return () => onDirty(false);
  }, [dirty, amendmentDirty, onDirty]);
  async function reload() {
    setData(await api<Accounts>(endpoint(book, "accounts")));
  }
  useEffect(() => {
    let active = true;
    api<Accounts>(endpoint(book, "accounts"))
      .then((value) => {
        if (active) setData(value);
      })
      .catch((cause) => {
        if (active) setError((cause as Error).message);
      });
    return () => {
      active = false;
    };
  }, [book]);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      api<Accounts>(
        endpoint(book, "accounts") + "&q=" + encodeURIComponent(search),
      )
        .then((result) => {
          if (active) setData(result);
        })
        .catch((cause) => {
          if (active) setError((cause as Error).message);
        });
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [book, search]);
  async function run(action: string, row?: Account) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(endpoint(book, "accounts"), {
        action,
        id: row?.id ?? editing?.id,
        version: row?.version ?? editing?.version ?? 0,
        ...form,
        tags: form.tags
          .split(",")
          .map((value) => value.trim())
          .filter(Boolean),
        details: {
          ...profile,
          address: form.address,
          gstin: form.gstin,
          pan: form.pan,
        },
        reason: reviewReason,
      });
      await reload();
      if (action === "save") {
        setForm(blank);
        setProfile({});
        setEditing(undefined);
      }
      setNotice(
        action === "save"
          ? "Master draft saved. Submit it for independent review."
          : `Master ${action === "submit" ? "submitted" : action === "approve" ? "approved" : action === "return" ? "returned" : "rejected"}.`,
      );
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const [reviewReason, setReviewReason] = useState("");
  if (!data)
    return (
      <p role={error ? "alert" : "status"}>{error || "Loading masters…"}</p>
    );
  return (
    <section
      className={styles.panel}
      aria-label={create ? "Master creation" : "Chart of accounts"}
    >
      <h3>{create ? "Master creation" : "Chart of accounts"}</h3>
      <p className={styles.note}>
        Masters are reviewed before they can be selected on a voucher. Used
        identities and approved history are retained.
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
      {create && data.permissions.prepare && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run("save");
          }}
        >
          <fieldset disabled={busy}>
            <LedgerMasterPurpose
              name={form.name}
              nature={form.class}
              group={form.groupName}
              profile={profile}
              onChange={(nature, groupName, changes) => {
                setForm({ ...form, class: nature, groupName });
                setProfile({ ...profile, ...changes });
              }}
            >
              <div className={styles.fields}>
                {[
                  ["code", "Code"],
                  ["name", "Name"],
                  ["groupName", "Group / purpose"],
                  ["tags", "Search tags, separated by commas"],
                  ["address", "Address (optional)"],
                  ["gstin", "GSTIN (optional)"],
                  ["pan", "PAN (optional)"],
                ].map(([key, label]) => (
                  <label key={key}>
                    {label}
                    <input
                      required={key === "code" || key === "name"}
                      value={form[key as keyof typeof form]}
                      maxLength={key === "code" ? 32 : 1000}
                      onChange={(event) =>
                        setForm({ ...form, [key]: event.target.value })
                      }
                    />
                  </label>
                ))}
              </div>
            </LedgerMasterPurpose>
            <LedgerMasterProfile
              value={profile}
              onChange={setProfile}
              billingAddress={form.address}
            />
            <button type="submit">
              {editing ? "Save master revision" : "Save master draft"}
            </button>
          </fieldset>
        </form>
      )}
      <div className={styles.fields}>
        <label>
          Find a master
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        {data.permissions.review && (
          <label>
            Review reason (required for return/rejection)
            <input
              value={reviewReason}
              onChange={(event) => setReviewReason(event.target.value)}
            />
          </label>
        )}
      </div>
      {!create && (
        <div className={styles.fields}>
          <label>
            Chart group
            <select
              value={chartGroup}
              onChange={(e) => setChartGroup(e.target.value)}
            >
              <option value="">All groups</option>
              {[
                ...new Set(
                  data.accounts
                    .filter((a) => a.status === "approved")
                    .map((a) => a.group_name),
                ),
              ]
                .sort()
                .map((group) => (
                  <option key={group} value={group}>
                    {group || "Ungrouped"}
                  </option>
                ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />
            Show archived masters
          </label>
        </div>
      )}
      {data.hasMore && (
        <p role="status">
          The directory contains more than 1,000 records. Narrow the server
          search before reviewing all records.
        </p>
      )}
      <div className={styles.table}>
        <table>
          <thead>
            <tr>
              <th>Code / master</th>
              <th>Class / tags</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {data.accounts
              .filter(
                (row) =>
                  ledgerSearch(search, { ...row, group: row.group_name }) &&
                  (create ||
                    (row.status === "approved" &&
                      (showArchived || row.active !== false) &&
                      (!chartGroup || row.group_name === chartGroup))),
              )
              .map((row) => (
                <tr key={row.id}>
                  <td>
                    <b>{row.code}</b>
                    <br />
                    {row.name}
                  </td>
                  <td>
                    {row.class}
                    <br />
                    {row.group_name}
                    <br />
                    {row.tags.join(", ")}
                    <details>
                      <summary>Reviewed reference profile</summary>
                      {Object.entries(row.details)
                        .filter(([, v]) => v)
                        .map(([key, value]) => (
                          <p key={key}>
                            {key}: {value}
                          </p>
                        ))}
                    </details>
                  </td>
                  <td>
                    {row.status}
                    {row.active === false ? " · archived" : ""}
                  </td>
                  <td>
                    <div className={styles.actions}>
                      {data.permissions.prepare &&
                        row.created_by === data.actorId &&
                        ["draft", "returned"].includes(row.status) && (
                          <>
                            <button
                              disabled={busy || dirty}
                              onClick={() => run("submit", row)}
                            >
                              Submit master
                            </button>
                            {create && (
                              <button
                                disabled={busy || dirty}
                                onClick={() => {
                                  setEditing(row);
                                  setProfile(row.details);
                                  setForm({
                                    code: row.code,
                                    name: row.name,
                                    class: row.class,
                                    groupName: row.group_name,
                                    tags: row.tags.join(", "),
                                    address: row.details.address || "",
                                    gstin: row.details.gstin || "",
                                    pan: row.details.pan || "",
                                  });
                                }}
                              >
                                Edit master
                              </button>
                            )}
                          </>
                        )}
                      {data.permissions.review &&
                        row.created_by !== data.actorId &&
                        row.status === "submitted" && (
                          <>
                            <button
                              disabled={busy}
                              onClick={() => run("approve", row)}
                            >
                              Approve master
                            </button>
                            <button
                              disabled={busy || reviewReason.trim().length < 3}
                              onClick={() => run("return", row)}
                            >
                              Return master
                            </button>
                            <button
                              disabled={busy || reviewReason.trim().length < 3}
                              onClick={() => run("reject", row)}
                            >
                              Reject master
                            </button>
                          </>
                        )}
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {!data.accounts.length && (
        <p>
          No masters in these books. Create and review the approved chart before
          preparing vouchers.
        </p>
      )}
      {create && (
        <LedgerMasterAmendments
          book={book}
          accounts={data.accounts}
          actorId={data.actorId}
          permissions={data.permissions}
          onChanged={reload}
          onDirty={setAmendmentDirty}
        />
      )}
    </section>
  );
}
type Item = {
  accountId: string;
  description: string;
  amount: string;
  rate: string;
};
function VoucherPreparation({
  book,
  onDirty,
  editing,
  onSaved,
  onCancel,
  initialDocumentId = "",
  onOpen,
}: Dirty & {
  book: LedgerBook;
  editing?: Voucher;
  onSaved?: () => Promise<void>;
  onCancel?: () => void;
  initialDocumentId?: string;
  onOpen?: (destination: LedgerDestination) => void;
}) {
  const blank = {
    kind: "expense",
    category: "",
    entryDate: "",
    narration: "",
    reference: "",
    counterAccountId: "",
    taxMode: "none",
    supplierState: "",
    placeOfSupply: "",
    supplyType: "domestic",
    inclusive: false,
    recoverable: false,
    taxOne: "",
    taxTwo: "",
    withholdingMethod: "confirmed",
    tdsRuleId: "",
    tdsPayeeId: "",
    tdsEconomicReference: "",
    withholding: "0",
    withholdingAccountId: "",
    withholdingNote: "",
    rounding: "none",
    roundingAccountId: "",
    principalRepaymentReviewed: false,
  };
  const loaded = editing
    ? {
        ...blank,
        ...editing.payload,
        kind: editing.kind,
        entryDate: editing.entry_date,
        narration: editing.narration,
        ...((editing.payload.gstSupply as
          | { supplierState: string; placeOfSupply: string; supplyType: string }
          | undefined) ?? {}),
        withholdingMethod: editing.payload.automaticTds
          ? "automatic"
          : "confirmed",
        tdsRuleId:
          (editing.payload.automaticTds as AutomaticTdsSnapshot | undefined)
            ?.ruleId ?? "",
        tdsPayeeId:
          (editing.payload.automaticTds as AutomaticTdsSnapshot | undefined)
            ?.payeeAccountId ?? "",
        tdsEconomicReference:
          (editing.payload.automaticTds as AutomaticTdsSnapshot | undefined)
            ?.economicKey ?? "",
        taxOne:
          (editing.payload.taxAccountIds as string[] | undefined)?.[0] ?? "",
        taxTwo:
          (editing.payload.taxAccountIds as string[] | undefined)?.[1] ?? "",
        withholding: String(
          Number(editing.payload.withholdingPaise ?? 0) / 100,
        ),
      }
    : blank;
  const loadedItems =
    editing && Array.isArray(editing.payload.items)
      ? (
          editing.payload.items as {
            accountId: string;
            description: string;
            amountPaise: number;
            rateBps: number;
          }[]
        ).map((item) => ({
          accountId: item.accountId,
          description: item.description,
          amount: String(item.amountPaise / 100),
          rate: String(item.rateBps / 100),
        }))
      : [{ accountId: "", description: "", amount: "", rate: "0" }];
  const [form, setForm] = useState(loaded),
    [items, setItems] = useState<Item[]>(loadedItems),
    [accounts, setAccounts] = useState<Account[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [savedId, setSavedId] = useState("");
  const [taxEventKey, setTaxEventKey] = useState(
    (editing?.payload.automaticTds as AutomaticTdsSnapshot | undefined)
      ?.eventKey ?? "",
  );
  const [taxAdjustment, setTaxAdjustment] = useState<AutomaticTdsSnapshot>();
  const [blockedProposal, setBlockedProposal] =
    useState<Record<string, unknown>>();
  const [documents, setDocuments] = useState<
    {
      id: string;
      kind: string;
      reference: string;
      narration: string;
      amount_paise: string;
      status: string;
      document_date: string;
      linked_voucher?: { id: string } | null;
      party_id: string | null;
      source_receipt_id?: string | null;
    }[]
  >([]);
  const [selectedDocuments, setSelectedDocuments] = useState<string[]>(
    (editing?.payload.documentIds as string[]) ?? [],
  );
  useEffect(() => {
    let active = true;
    api<{ documents: typeof documents }>(
      endpoint(book, "documents") +
        (initialDocumentId
          ? "&id=" + encodeURIComponent(initialDocumentId)
          : ""),
    )
      .then((d) => {
        if (active) {
          setDocuments(
            d.documents.filter(
              (doc) =>
                doc.status === "approved" &&
                (!doc.linked_voucher || doc.linked_voucher.id === editing?.id),
            ),
          );
          if (initialDocumentId) {
            const doc = d.documents.find(
              (doc) =>
                doc.id === initialDocumentId && doc.status === "approved",
            );
            if (
              !doc ||
              doc.source_receipt_id ||
              (doc.linked_voucher && doc.linked_voucher.id !== editing?.id)
            ) {
              setError(
                "Use an available approved document; follow existing voucher links or continue imported evidence through its source trail.",
              );
              return;
            }
            setSelectedDocuments([doc.id]);
            setForm({
              ...blank,
              kind: ["invoice", "receipt"].includes(doc.kind)
                ? "income"
                : "expense",
              entryDate: doc.document_date,
              narration: doc.narration,
              reference: doc.reference,
              counterAccountId: doc.party_id || "",
              tdsPayeeId: doc.party_id || "",
              tdsEconomicReference: doc.reference || `DOCUMENT-${doc.id}`,
            });
          }
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
    // The shell remounts this editor when book or document context changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, initialDocumentId]);
  const [preview, setPreview] = useState<{
    result: {
      input?: { automaticTds?: AutomaticTdsSnapshot };
      accounts?: { id: string; name: string }[];
      lines: {
        accountId: string;
        debitPaise: number;
        creditPaise: number;
        memo: string;
      }[];
      totalPaise: number;
      taxPaise: number;
    };
    policy: { effectiveFrom: string; version: number } | null;
  }>();
  const dirty =
    selectedDocuments.length > 0 ||
    JSON.stringify(form) !== JSON.stringify(blank) ||
    items.some((item) => item.accountId || item.description || item.amount);
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);
  useEffect(() => {
    let active = true;
    api<Accounts>(endpoint(book, "accounts"))
      .then((value) => {
        if (active)
          setAccounts(
            value.accounts.filter((row) => row.status === "approved"),
          );
      })
      .catch((cause) => {
        if (active) setError((cause as Error).message);
      });
    return () => {
      active = false;
    };
  }, [book]);
  function invalidatePreview() {
    setPreview(undefined);
    setTaxAdjustment(undefined);
    setBlockedProposal(undefined);
  }
  function change(patch: Partial<typeof blank>) {
    setForm((current) => ({
      ...current,
      ...patch,
      ...(patch.kind && patch.kind !== current.kind
        ? {
            withholdingMethod: "confirmed",
            withholding: "0",
            withholdingAccountId: "",
            withholdingNote: "",
          }
        : {}),
    }));
    invalidatePreview();
    setTaxAdjustment(undefined);
    setBlockedProposal(undefined);
  }
  function update(index: number, patch: Partial<Item>) {
    setItems((current) =>
      current.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
    invalidatePreview();
  }
  const [journal, setJournal] = useState(
    editing?.kind === "journal"
      ? (
          editing.payload.lines as {
            accountId: string;
            debitPaise: number;
            creditPaise: number;
            memo: string;
          }[]
        ).map((line) => ({
          accountId: line.accountId,
          side: line.debitPaise ? "debit" : "credit",
          amount: String((line.debitPaise || line.creditPaise) / 100),
          memo: line.memo,
        }))
      : [
          { accountId: "", side: "debit", amount: "", memo: "" },
          { accountId: "", side: "credit", amount: "", memo: "" },
        ],
  );
  const { guard: resetGuard, dialog: resetDialog } = useUnsavedProfile(
    dirty,
    false,
  );
  function reset() {
    setForm(blank);
    setTaxEventKey("");
    setTaxAdjustment(undefined);
    setBlockedProposal(undefined);
    setItems([{ accountId: "", description: "", amount: "", rate: "0" }]);
    setJournal([
      { accountId: "", side: "debit", amount: "", memo: "" },
      { accountId: "", side: "credit", amount: "", memo: "" },
    ]);
    setSelectedDocuments([]);
    invalidatePreview();
    setNotice("");
    setError("");
  }
  function balanceJournal() {
    try {
      const difference = journal.reduce(
        (sum, line) =>
          sum +
          (line.side === "debit" ? 1 : -1) *
            rupeesToPaise(line.amount || "0", true),
        0,
      );
      if (!difference || Math.abs(difference) > 100 || !form.roundingAccountId)
        throw Error(
          "Choose a rounding account for a nonzero difference of up to one rupee.",
        );
      setJournal([
        ...journal,
        {
          accountId: form.roundingAccountId,
          side: difference > 0 ? "credit" : "debit",
          amount: String(Math.abs(difference) / 100),
          memo: "Reviewed rounding adjustment",
        },
      ]);
      invalidatePreview();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function run(save: boolean, print = false) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const eventKey = taxEventKey || globalThis.crypto.randomUUID();
      if (form.withholdingMethod === "automatic" && !taxEventKey)
        setTaxEventKey(eventKey);
      const voucher =
        form.kind === "journal"
          ? {
              kind: "journal",
              principalRepaymentReviewed:
                form.principalRepaymentReviewed === true,
              documentIds: selectedDocuments,
              category: form.category,
              lines: journal.map((line) => ({
                accountId: line.accountId,
                memo: line.memo,
                debitPaise:
                  line.side === "debit" ? rupeesToPaise(line.amount) : 0,
                creditPaise:
                  line.side === "credit" ? rupeesToPaise(line.amount) : 0,
              })),
            }
          : {
              kind: form.kind,
              category: form.category,
              reference: form.reference,
              counterAccountId: form.counterAccountId,
              taxMode: form.taxMode,
              gstSupply:
                form.taxMode !== "none" &&
                (form.supplierState ||
                  form.placeOfSupply ||
                  form.supplyType !== "domestic")
                  ? {
                      supplierState: form.supplierState,
                      placeOfSupply: form.placeOfSupply,
                      supplyType: form.supplyType,
                    }
                  : undefined,
              inclusive: form.inclusive,
              recoverable: form.recoverable,
              taxAccountIds:
                form.taxMode === "none" ||
                (form.kind === "expense" && !form.recoverable)
                  ? []
                  : form.taxMode === "split"
                    ? [form.taxOne, form.taxTwo]
                    : [form.taxOne],
              automaticTds:
                form.kind === "expense" &&
                form.withholdingMethod === "automatic"
                  ? {
                      enabled: true,
                      ruleId: form.tdsRuleId,
                      payeeAccountId: form.tdsPayeeId,
                      economicKey: form.tdsEconomicReference,
                      eventKey,
                      triggerDate: form.entryDate,
                      triggerKind: "credit",
                    }
                  : undefined,
              withholdingPaise:
                form.withholdingMethod === "automatic"
                  ? 0
                  : rupeesToPaise(form.withholding, true),
              withholdingAccountId: form.withholdingAccountId,
              withholdingNote: form.withholdingNote,
              rounding: form.rounding,
              roundingAccountId: form.roundingAccountId,
              documentIds: selectedDocuments,
              items: items.map((item) => ({
                accountId: item.accountId,
                description: item.description,
                amountPaise: rupeesToPaise(item.amount),
                rateBps:
                  form.taxMode === "none" ? 0 : percentageToBps(item.rate),
              })),
            };
      setBlockedProposal({
        sourceVoucherId: editing?.id,
        entryDate: form.entryDate,
        narration: form.narration,
        voucher,
      });
      const result = await api<NonNullable<typeof preview> & { id?: string }>(
        endpoint(book, "vouchers"),
        {
          action: save ? "save" : "preview",
          id: editing?.id,
          version: editing?.version ?? 0,
          voucher,
          entryDate: form.entryDate,
          narration: form.narration,
        },
      );
      if (!save) setPreview(result);
      else {
        setSavedId(result.id || "");
        setNotice(
          "Voucher draft saved. Submit it from Pending for independent review.",
        );
        if (print && result.id) {
          const a = document.createElement("a");
          a.href = `/api/staff/ledger/vouchers/${result.id}/print?book=${book}`;
          a.download = "voucher.html";
          a.click();
        }
        setSelectedDocuments([]);
        setForm(blank);
        setItems([{ accountId: "", description: "", amount: "", rate: "0" }]);
        setJournal([
          { accountId: "", side: "debit", amount: "", memo: "" },
          { accountId: "", side: "credit", amount: "", memo: "" },
        ]);
        invalidatePreview();
        await onSaved?.();
      }
    } catch (cause) {
      setError((cause as Error).message);
      if (
        cause instanceof ApiError &&
        cause.code === "tds_adjustment_required" &&
        cause.fieldErrors.tdsAdjustment
      ) {
        try {
          setTaxAdjustment(
            JSON.parse(cause.fieldErrors.tdsAdjustment) as AutomaticTdsSnapshot,
          );
        } catch {
          setTaxAdjustment(undefined);
        }
      }
    } finally {
      setBusy(false);
    }
  }
  const choices = (classes: string[]) =>
    accounts.filter((row) => classes.includes(row.class));
  return (
    <section className={styles.panel} aria-label="Book voucher preparation">
      <h3>Vouchers</h3>
      {!accounts.length && (
        <p className={styles.note}>
          Create accounts in Master creation and have a different reviewer
          approve them first. Only approved, available accounts appear in
          voucher searches.
        </p>
      )}
      <p className={styles.note}>
        Prepare an expense, income or journal voucher, review its entries and
        save a draft. Submission assigns the reviewed number; posting remains
        separate.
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
      {savedId && onOpen && (
        <button
          type="button"
          onClick={() =>
            onOpen({
              module: "Daybook",
              filter: "all",
              search: savedId,
              allDates: true,
            })
          }
        >
          Continue saved voucher
        </button>
      )}
      {editing?.source_receipt_id && (
        <p className={styles.note}>
          Source-backed voucher: original date, amount and identity remain
          locked by the retained source. Correct classification and narration
          here; original evidence remains in the source trail.
        </p>
      )}
      <div className={styles.voucherLayout}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(false);
          }}
        >
          <fieldset disabled={busy}>
            <h4>Transaction details</h4>
            <div className={styles.fields}>
              <label>
                Voucher type
                <select
                  disabled={!!editing}
                  value={form.kind}
                  onChange={(event) =>
                    change({ ...blank, kind: event.target.value })
                  }
                >
                  {["expense", "income", "journal"].map((type) => (
                    <option key={type}>{type}</option>
                  ))}
                </select>
              </label>
              <label>
                Voucher date
                <input
                  required
                  type="date"
                  value={form.entryDate}
                  onChange={(event) =>
                    change({ entryDate: event.target.value })
                  }
                />
              </label>
              <label>
                Category code (optional)
                <input
                  value={form.category}
                  maxLength={20}
                  placeholder="REN"
                  onChange={(event) =>
                    change({ category: event.target.value.toUpperCase() })
                  }
                />
                <small>
                  Uses the reviewed numbering pattern. Leave blank for its
                  default category.
                </small>
              </label>
              {form.kind !== "journal" && (
                <>
                  <label>
                    Supplier invoice / external reference (optional)
                    <input
                      value={form.reference}
                      maxLength={120}
                      onChange={(event) =>
                        change({ reference: event.target.value })
                      }
                    />
                  </label>
                  <MasterSearch
                    book={book}
                    key={`counter-${form.kind}`}
                    label="Vendor / cash / bank search"
                    classes={["asset", "liability"]}
                    accounts={choices(["asset", "liability"])}
                    value={form.counterAccountId}
                    onChange={(value) => change({ counterAccountId: value })}
                  />
                </>
              )}
              <label>
                Narration
                <input
                  required
                  minLength={3}
                  maxLength={1000}
                  value={form.narration}
                  onChange={(event) =>
                    change({ narration: event.target.value })
                  }
                />
              </label>
            </div>
            <h4>{form.kind === "journal" ? "Journal lines" : "Line items"}</h4>
            {form.kind === "journal" ? (
              <>
                {journal.map((line, index) => (
                  <div key={index} className={styles.fields}>
                    <MasterSearch
                      book={book}
                      label={`Journal account ${index + 1}`}
                      accounts={accounts}
                      value={line.accountId}
                      onChange={(value) => {
                        setJournal(
                          journal.map((row, i) =>
                            i === index ? { ...row, accountId: value } : row,
                          ),
                        );
                        invalidatePreview();
                      }}
                    />
                    <label>
                      Side
                      <select
                        value={line.side}
                        onChange={(event) => {
                          setJournal(
                            journal.map((row, i) =>
                              i === index
                                ? { ...row, side: event.target.value }
                                : row,
                            ),
                          );
                          invalidatePreview();
                        }}
                      >
                        <option value="debit">Debit</option>
                        <option value="credit">Credit</option>
                      </select>
                    </label>
                    <label>
                      Amount INR
                      <input
                        inputMode="decimal"
                        value={line.amount}
                        onChange={(event) => {
                          setJournal(
                            journal.map((row, i) =>
                              i === index
                                ? { ...row, amount: event.target.value }
                                : row,
                            ),
                          );
                          invalidatePreview();
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={journal.length <= 2}
                      onClick={() => {
                        setJournal(journal.filter((_, i) => i !== index));
                        invalidatePreview();
                      }}
                    >
                      Remove journal line {index + 1}
                    </button>
                  </div>
                ))}
                <label>
                  <input
                    type="checkbox"
                    checked={form.principalRepaymentReviewed}
                    onChange={(event) =>
                      change({
                        principalRepaymentReviewed: event.target.checked,
                      })
                    }
                  />{" "}
                  Principal repayment allocation reviewed
                </label>
                <p className={styles.note}>
                  Select this only for cash/bank-funded principal repayment
                  against a borrowing ledger. Record interest separately.
                  Independent review and posting are required before it enters
                  debt-service coverage.
                </p>
                <MasterSearch
                  book={book}
                  label="Journal rounding account"
                  classes={["income", "expense"]}
                  accounts={choices(["income", "expense"])}
                  value={form.roundingAccountId}
                  onChange={(id) => change({ roundingAccountId: id })}
                />
                <button type="button" onClick={balanceJournal}>
                  Balance a rounding difference up to INR 1
                </button>
                <button
                  type="button"
                  disabled={journal.length >= 30}
                  onClick={() => {
                    setJournal([
                      ...journal,
                      { accountId: "", side: "debit", amount: "", memo: "" },
                    ]);
                    invalidatePreview();
                  }}
                >
                  Add journal line
                </button>
              </>
            ) : (
              <>
                {items.map((item, index) => (
                  <div
                    key={`${form.kind}-${index}`}
                    className={`${styles.fields} ${styles.line}`}
                  >
                    <MasterSearch
                      book={book}
                      label={`Item ledger ${index + 1}`}
                      classes={[form.kind]}
                      accounts={choices([form.kind])}
                      value={item.accountId}
                      onChange={(value) => update(index, { accountId: value })}
                    />
                    <label>
                      Description {index + 1}
                      <input
                        value={item.description}
                        onChange={(event) =>
                          update(index, { description: event.target.value })
                        }
                      />
                    </label>
                    <label>
                      Amount INR {index + 1}
                      <input
                        inputMode="decimal"
                        value={item.amount}
                        onChange={(event) =>
                          update(index, { amount: event.target.value })
                        }
                      />
                    </label>
                    {form.taxMode !== "none" && (
                      <label>
                        GST % {index + 1}
                        <input
                          inputMode="decimal"
                          value={item.rate}
                          onChange={(event) =>
                            update(index, { rate: event.target.value })
                          }
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      disabled={items.length <= 1}
                      onClick={() => {
                        setItems(items.filter((_, i) => i !== index));
                        invalidatePreview();
                      }}
                    >
                      Remove item {index + 1}
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  disabled={items.length >= 25}
                  onClick={() => {
                    setItems([
                      ...items,
                      { accountId: "", description: "", amount: "", rate: "0" },
                    ]);
                    invalidatePreview();
                  }}
                >
                  Add item
                </button>
                <h4>Tax and final review</h4>
                <div className={styles.fields}>
                  <label>
                    Include GST components
                    <select
                      value={form.taxMode}
                      onChange={(event) =>
                        change({
                          taxMode: event.target.value,
                          taxOne: "",
                          taxTwo: "",
                        })
                      }
                    >
                      <option value="none">Exclude GST</option>
                      <option value="split">Include CGST + SGST / UTGST</option>
                      <option value="igst">Include IGST</option>
                    </select>
                  </label>
                  {form.taxMode !== "none" && (
                    <>
                      <div
                        className={styles.fields}
                        aria-label="GST supply facts"
                      >
                        <label>
                          Supplier GST state code
                          <input
                            inputMode="numeric"
                            maxLength={2}
                            placeholder="19"
                            value={form.supplierState}
                            onChange={(event) =>
                              setForm({
                                ...form,
                                supplierState: event.target.value,
                              })
                            }
                          />
                        </label>
                        <label>
                          Reviewed place-of-supply code
                          <input
                            inputMode="numeric"
                            maxLength={2}
                            placeholder="19"
                            value={form.placeOfSupply}
                            onChange={(event) =>
                              setForm({
                                ...form,
                                placeOfSupply: event.target.value,
                              })
                            }
                          />
                        </label>
                        <label>
                          Supply category
                          <select
                            value={form.supplyType}
                            onChange={(event) =>
                              setForm({
                                ...form,
                                supplyType: event.target.value,
                              })
                            }
                          >
                            <option value="domestic">Domestic</option>
                            <option value="sez">To / by SEZ</option>
                            <option value="import">Import</option>
                            <option value="export">Export</option>
                          </select>
                        </label>
                      </div>
                      <p className={styles.note}>
                        Use reviewed place-of-supply facts, not an assumed
                        billing address. Same-state domestic supplies use CGST +
                        SGST / UTGST; inter-state and SEZ supplies use IGST.
                        Whether tax is payable or zero-rated still requires
                        reviewed applicability and rates.
                      </p>
                      <label>
                        Item amounts
                        <select
                          value={String(form.inclusive)}
                          onChange={(event) =>
                            change({ inclusive: event.target.value === "true" })
                          }
                        >
                          <option value="false">Before GST</option>
                          <option value="true">Include GST</option>
                        </select>
                      </label>
                      {form.kind === "expense" && (
                        <label>
                          Input GST treatment
                          <select
                            value={String(form.recoverable)}
                            onChange={(event) =>
                              change({
                                recoverable: event.target.value === "true",
                              })
                            }
                          >
                            <option value="false">
                              Include in expense cost
                            </option>
                            <option value="true">
                              Claim input tax, subject to review
                            </option>
                          </select>
                        </label>
                      )}
                      {(form.kind === "income" || form.recoverable) && (
                        <>
                          <MasterSearch
                            book={book}
                            key={`taxone-${form.kind}-${form.taxMode}`}
                            label={
                              form.taxMode === "split"
                                ? "CGST account"
                                : "IGST account"
                            }
                            classes={[
                              form.kind === "expense" ? "asset" : "liability",
                            ]}
                            accounts={choices([
                              form.kind === "expense" ? "asset" : "liability",
                            ])}
                            value={form.taxOne}
                            onChange={(value) => change({ taxOne: value })}
                          />
                          {form.taxMode === "split" && (
                            <MasterSearch
                              book={book}
                              label="SGST / UTGST account"
                              classes={[
                                form.kind === "expense" ? "asset" : "liability",
                              ]}
                              accounts={choices([
                                form.kind === "expense" ? "asset" : "liability",
                              ])}
                              value={form.taxTwo}
                              onChange={(value) => change({ taxTwo: value })}
                            />
                          )}
                        </>
                      )}
                    </>
                  )}
                  {form.kind === "expense" && (
                    <label>
                      Withholding method
                      <select
                        value={form.withholdingMethod}
                        onChange={(event) =>
                          change({ withholdingMethod: event.target.value })
                        }
                      >
                        <option value="confirmed">Confirmed amount</option>
                        <option value="automatic">
                          Automatic TDS · FY 2026–27
                        </option>
                      </select>
                    </label>
                  )}
                  <label hidden={form.withholdingMethod === "automatic"}>
                    Confirmed withholding INR
                    <input
                      inputMode="decimal"
                      value={form.withholding}
                      onChange={(event) =>
                        change({ withholding: event.target.value })
                      }
                    />
                  </label>
                  <label>
                    Round voucher total
                    <select
                      value={form.rounding}
                      onChange={(event) =>
                        change({ rounding: event.target.value })
                      }
                    >
                      <option value="none">Keep paise</option>
                      <option value="nearest">Nearest rupee</option>
                      <option value="up">Round up to rupee</option>
                      <option value="down">Round down to rupee</option>
                    </select>
                  </label>
                  <MasterSearch
                    book={book}
                    label="Rounding adjustment account"
                    classes={["income", "expense"]}
                    accounts={choices(["income", "expense"])}
                    value={form.roundingAccountId}
                    onChange={(value) => change({ roundingAccountId: value })}
                  />
                  {(form.withholding !== "0" ||
                    form.withholdingMethod === "automatic") && (
                    <>
                      <MasterSearch
                        book={book}
                        label="Withholding account"
                        classes={[
                          form.kind === "expense" ? "liability" : "asset",
                        ]}
                        accounts={choices([
                          form.kind === "expense" ? "liability" : "asset",
                        ])}
                        value={form.withholdingAccountId}
                        onChange={(value) =>
                          change({ withholdingAccountId: value })
                        }
                      />
                      <label hidden={form.withholdingMethod === "automatic"}>
                        Confirmed withholding basis
                        <input
                          value={form.withholdingNote}
                          onChange={(event) =>
                            change({ withholdingNote: event.target.value })
                          }
                        />
                      </label>
                    </>
                  )}
                </div>
              </>
            )}
            {form.kind === "expense" &&
              form.withholdingMethod === "automatic" && (
                <LedgerAutomaticTdsFields
                  book={book}
                  date={form.entryDate}
                  accounts={accounts}
                  ruleId={form.tdsRuleId}
                  payeeId={form.tdsPayeeId}
                  economicReference={form.tdsEconomicReference}
                  onChange={change}
                  onSettings={() =>
                    onOpen?.({ module: "Settings", area: "tds" })
                  }
                />
              )}
            <details className={styles.line}>
              <summary>Link approved supporting documents</summary>
              <p className={styles.note}>
                Create the document and attach its files in Documents first;
                three different people prepare, verify and approve. Link one
                financial document per voucher. Imported documents retain their
                Sources & ownership link.
              </p>
              {documents.length ? (
                documents.map((doc) => (
                  <label key={doc.id}>
                    <input
                      type="checkbox"
                      checked={selectedDocuments.includes(doc.id)}
                      onChange={(e) => {
                        setSelectedDocuments(
                          e.target.checked
                            ? [...selectedDocuments, doc.id]
                            : selectedDocuments.filter((id) => id !== doc.id),
                        );
                        invalidatePreview();
                      }}
                    />
                    {doc.kind} / {doc.reference || doc.narration} / INR{" "}
                    {ledgerAmount(doc.amount_paise)}
                  </label>
                ))
              ) : (
                <p>No approved supporting documents yet.</p>
              )}
            </details>
            <div className={styles.actions}>
              <button type="submit">Preview voucher entries</button>
              <button
                type="button"
                disabled={!preview || busy}
                onClick={() => run(true)}
              >
                Save voucher draft
              </button>
              <button
                type="button"
                disabled={!preview || busy}
                onClick={() => run(true, true)}
              >
                Save draft & print
              </button>
              <button
                type="button"
                onClick={() =>
                  resetGuard(() => {
                    if (editing) onCancel?.();
                    else reset();
                  })
                }
              >
                {editing ? "Cancel editing" : "Reset form"}
              </button>
            </div>
          </fieldset>
        </form>
        {taxAdjustment ? (
          <section
            className={styles.previewPanel}
            aria-label="TDS adjustment required"
          >
            <h4>Reviewed tax adjustment required</h4>
            <p>
              Calculated TDS ₹
              {ledgerAmount(String(taxAdjustment.withholdingPaise))}. The full
              result is retained; the amount is not capped to this invoice.
            </p>
            {taxAdjustment.adjustmentReasons.map((reason) => (
              <p key={reason}>{reason}</p>
            ))}
            <p className={styles.note} style={{ overflowWrap: "anywhere" }}>
              {taxAdjustment.basis}
            </p>
            <button
              type="button"
              disabled={busy || !blockedProposal}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  const result = await api<{ id: string }>(
                    endpoint(book, "tds-workpapers"),
                    { action: "create", ...blockedProposal },
                  );
                  onDirty(false);
                  onOpen?.({
                    module: "TDS workpapers",
                    recordId: result.id,
                    afterSave: true,
                  });
                } catch (cause) {
                  setError((cause as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Prepare linked tax workpaper
            </button>
          </section>
        ) : preview ? (
          <section
            className={styles.previewPanel}
            aria-label="Final voucher review"
          >
            <h4>Final voucher review</h4>
            <p>
              Total INR {ledgerAmount(String(preview.result.totalPaise))}; GST
              INR {ledgerAmount(String(preview.result.taxPaise))}.{" "}
              {preview.policy
                ? `Reviewed policy effective ${preview.policy.effectiveFrom}, version ${preview.policy.version}.`
                : preview.result.input?.automaticTds
                  ? `Automatic TDS FY 2026–27, reviewed pack effective ${preview.result.input.automaticTds.configuration.effectiveFrom}.`
                  : "No tax policy applied."}
            </p>
            {preview.result.input?.automaticTds && (
              <div aria-label="Automatic TDS calculation">
                <p>
                  TDS ₹
                  {ledgerAmount(
                    String(preview.result.input.automaticTds.withholdingPaise),
                  )}{" "}
                  · {preview.result.input.automaticTds.section} · FY 2026–27
                </p>
                <p className={styles.note} style={{ overflowWrap: "anywhere" }}>
                  {preview.result.input.automaticTds.basis}
                </p>
              </div>
            )}
            <div className={styles.table}>
              <table>
                <thead>
                  <tr>
                    <th>Account</th>
                    <th>Description</th>
                    <th>Debit INR</th>
                    <th>Credit INR</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.result.lines.map((line, index) => (
                    <tr key={index}>
                      <td>
                        {
                          (preview.result.accounts ?? accounts).find(
                            (row) => row.id === line.accountId,
                          )?.name
                        }
                      </td>
                      <td>{line.memo}</td>
                      <td className={styles.amount}>
                        {ledgerAmount(String(line.debitPaise))}
                      </td>
                      <td className={styles.amount}>
                        {ledgerAmount(String(line.creditPaise))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div
              className={styles.previewTotals}
              aria-label="Debit and credit totals"
            >
              <span>
                Debit INR{" "}
                <strong>
                  {ledgerAmount(
                    String(
                      preview.result.lines.reduce(
                        (sum, line) => sum + line.debitPaise,
                        0,
                      ),
                    ),
                  )}
                </strong>
              </span>
              <span>
                Credit INR{" "}
                <strong>
                  {ledgerAmount(
                    String(
                      preview.result.lines.reduce(
                        (sum, line) => sum + line.creditPaise,
                        0,
                      ),
                    ),
                  )}
                </strong>
              </span>
            </div>
          </section>
        ) : (
          <section
            className={styles.previewPanel}
            aria-label="Voucher entries preview"
          >
            <h4>Voucher entries preview</h4>
            <p className={styles.note}>
              Enter the voucher details, then choose Preview voucher entries to
              check debit, credit, GST and confirmed withholding before saving.
            </p>
            <p className={styles.note}>
              A preview does not approve or post the voucher.
            </p>
          </section>
        )}
      </div>
      {resetDialog}
    </section>
  );
}
function VoucherQueue({
  book,
  pending,
  from = "",
  to = "",
  onDirty,
  initialFilter = "",
  initialSearch = "",
  onOpen,
}: Dirty & {
  book: LedgerBook;
  pending: boolean;
  from?: string;
  to?: string;
  initialFilter?: string;
  initialSearch?: string;
  onOpen: (destination: LedgerDestination) => void;
}) {
  const [reversalDate, setReversalDate] = useState("");
  const [data, setData] = useState<Vouchers>(),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [reason, setReason] = useState(""),
    [filter, setFilter] = useState(
      initialFilter || (pending ? "pending" : "approved"),
    ),
    [editing, setEditing] = useState<Voucher>();
  const [search, setSearch] = useState(initialSearch),
    [editorDirty, setEditorDirty] = useState(false);
  useEffect(() => {
    onDirty(editorDirty || !!reason);
    return () => onDirty(false);
  }, [editorDirty, reason, onDirty]);
  const path =
    endpoint(book, "vouchers") +
    `&from=${from}&to=${to}&q=${encodeURIComponent(search)}&status=${filter}`;
  async function reload() {
    setData(await api<Vouchers>(path));
  }
  useEffect(() => {
    let active = true;
    api<Vouchers>(path)
      .then((value) => {
        if (active) setData(value);
      })
      .catch((cause) => {
        if (active) setError((cause as Error).message);
      });
    return () => {
      active = false;
    };
  }, [path]);
  async function run(action: string, row: Voucher) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(endpoint(book, "vouchers"), {
        action,
        id: row.id,
        version: row.version,
        reason,
        entryDate: reversalDate,
      });
      await reload();
      setReason("");
      setNotice(
        action === "approve"
          ? "Approved. The voucher is ready to post."
          : action === "post"
            ? "Voucher posted to these books."
            : action === "withdraw"
              ? "Unposted voucher withdrawn; its history and any issued number are retained."
              : action === "reverse"
                ? "Linked reversal draft prepared. Review it before posting."
                : `Voucher ${action === "submit" ? "submitted" : action === "return" ? "returned" : "rejected"}.`,
      );
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!data)
    return (
      <p role={error ? "alert" : "status"}>
        {error || "Loading voucher queue…"}
      </p>
    );
  const rows = data.vouchers.filter((row) =>
    pending
      ? (filter === "pending"
          ? ["draft", "submitted", "returned"].includes(row.status)
          : row.status === filter) &&
        (filter === "submitted"
          ? row.created_by !== data.actorId
          : ["draft", "returned"].includes(filter)
            ? row.created_by === data.actorId
            : true)
      : filter === "all"
        ? true
        : row.status === filter,
  );
  return (
    <section
      className={styles.panel}
      aria-label={pending ? "Pending vouchers" : "Daybook"}
    >
      <h3>
        {pending
          ? filter === "submitted"
            ? "Needs review"
            : filter === "draft"
              ? "Your drafts"
              : filter === "returned"
                ? "Returned to you"
                : "Drafts & review"
          : "Posted register & posting"}
      </h3>
      <p className={styles.note}>
        {pending
          ? "Prepare drafts and review submitted vouchers here. Approved vouchers move to Ready to post."
          : "Review approved vouchers before posting. Only posted vouchers change the ledger."}
      </p>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className={styles.success} role="status">
          {notice}
        </p>
      )}
      <label>
        Find vouchers
        <input
          type="search"
          maxLength={160}
          disabled={busy}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      {!pending && (
        <div className={styles.actions}>
          {[
            ["approved", "Pending posting"],
            ["posted", "Posted"],
            ["all", "All statuses"],
          ].map(([value, label]) => (
            <button
              type="button"
              aria-pressed={filter === value}
              disabled={busy}
              key={value}
              onClick={() => setFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {(data.permissions.review ||
        data.permissions.post ||
        data.permissions.prepare) && (
        <label>
          Review reason
          <input
            className={styles.reason}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Required for return or rejection"
          />
        </label>
      )}
      {!pending && data.permissions.prepare && (
        <div className={styles.fields}>
          <label>
            Reversal date
            <input
              type="date"
              value={reversalDate}
              onChange={(event) => setReversalDate(event.target.value)}
            />
          </label>
        </div>
      )}
      {data.hasMore && (
        <p role="status">
          Showing the 500 most recent vouchers. Use a scoped report for the
          complete posted balance.
        </p>
      )}
      <div className={styles.queue}>
        {rows.map((row) => (
          <article key={row.id}>
            <ol className={styles.workflowTrail} aria-label="Voucher progress">
              <li data-complete>Prepared</li>
              <li
                data-complete={["submitted", "approved", "posted"].includes(
                  row.status,
                )}
              >
                Submitted
              </li>
              <li data-complete={["approved", "posted"].includes(row.status)}>
                Reviewed
              </li>
              <li data-complete={row.status === "posted"}>Posted</li>
            </ol>
            <h4>
              {row.number || "Unnumbered draft"} — {row.narration}
            </h4>
            <p>
              {row.entry_date} · {row.kind} · {statusName(row.status)} · INR{" "}
              {ledgerAmount(String(row.calculation.totalPaise))}
            </p>
            {row.policy_snapshot.effectiveFrom && (
              <p className={styles.note}>
                Tax policy effective {row.policy_snapshot.effectiveFrom};
                reviewed version {row.policy_snapshot.version}.
              </p>
            )}
            {row.numbering_snapshot?.effectiveFrom && (
              <p className={styles.note}>
                Number issued using configuration effective{" "}
                {row.numbering_snapshot.effectiveFrom}, version{" "}
                {row.numbering_snapshot.version}; sequence{" "}
                {row.numbering_snapshot.sequence}.
              </p>
            )}
            <details>
              <summary>Voucher entries and review history</summary>
              <a
                className={styles.download}
                href={`/api/staff/ledger/vouchers/${row.id}/print?book=${book}`}
              >
                Print / save voucher PDF
              </a>
              <div className={styles.table}>
                <table>
                  <thead>
                    <tr>
                      <th>Account identity</th>
                      <th>Memo</th>
                      <th>Debit INR</th>
                      <th>Credit INR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {row.calculation.lines.map((line, i) => (
                      <tr key={i}>
                        <td>
                          {row.calculation.accounts?.find(
                            (account) => account.id === line.accountId,
                          )?.name || "Reviewed ledger account"}
                        </td>
                        <td>{line.memo}</td>
                        <td>{ledgerAmount(String(line.debitPaise))}</td>
                        <td>{ledgerAmount(String(line.creditPaise))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {data.history
                .filter((item) => item.entity_id === row.id)
                .map((item) => (
                  <p key={item.version}>
                    {item.action}, version {item.version}, {item.recorded_at}
                    {item.reason ? `: ${item.reason}` : ""}
                  </p>
                ))}
            </details>
            <div className={styles.traceLinks}>
              {row.origin ? (
                <>
                  <span>Source · {row.origin.label}</span>
                  <button
                    type="button"
                    onClick={() =>
                      onOpen({
                        module: "Vouchers",
                        area: "Sources & ownership",
                        recordId: row.origin!.source_id,
                        search: row.origin!.event_id || "",
                      })
                    }
                  >
                    View source trail
                  </button>
                  {row.origin.documents.map((document) => (
                    <button
                      type="button"
                      key={document.id}
                      onClick={() =>
                        onOpen({
                          module: "Vouchers",
                          area: "Documents",
                          recordId: document.id,
                        })
                      }
                    >
                      View supporting document
                    </button>
                  ))}
                </>
              ) : (
                <span>
                  {row.reversal_of
                    ? "Linked reversal"
                    : "Manual or historical entry · no retained website source"}
                </span>
              )}
              {row.reversal_id && (
                <button
                  type="button"
                  onClick={() =>
                    onOpen({
                      module: "Daybook",
                      filter: "all",
                      search: row.reversal_id!,
                      allDates: true,
                    })
                  }
                >
                  Open linked reversal
                </button>
              )}
              {row.reversal_of && (
                <button
                  type="button"
                  onClick={() =>
                    onOpen({
                      module: "Daybook",
                      filter: "all",
                      search: row.reversal_of!,
                      allDates: true,
                    })
                  }
                >
                  View original voucher
                </button>
              )}
              {row.supporting_documents
                ?.filter(
                  (doc) =>
                    !row.origin?.documents.some(
                      (original) => original.id === doc.id,
                    ),
                )
                .map((doc) => (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() =>
                      onOpen({
                        module: "Vouchers",
                        area: "Documents",
                        recordId: doc.id,
                      })
                    }
                  >
                    View supporting document
                  </button>
                ))}
              {row.status === "posted" && (
                <button
                  type="button"
                  onClick={() =>
                    onOpen({
                      module: "Reports",
                      from: row.entry_date,
                      to: row.entry_date,
                    })
                  }
                >
                  Reconcile in reports
                </button>
              )}
            </div>
            <div className={styles.actions}>
              {data.permissions.prepare &&
                row.created_by === data.actorId &&
                ["draft", "returned"].includes(row.status) && (
                  <>
                    <button
                      disabled={busy || !!editing}
                      onClick={() => run("submit", row)}
                    >
                      Submit voucher
                    </button>
                    <button
                      disabled={busy || !!editing}
                      onClick={() => setEditing(row)}
                    >
                      Edit voucher
                    </button>
                    <button
                      disabled={busy || reason.trim().length < 3}
                      onClick={() => run("withdraw", row)}
                    >
                      Withdraw unposted voucher
                    </button>
                  </>
                )}
              {data.permissions.review &&
                row.created_by !== data.actorId &&
                row.status === "submitted" && (
                  <>
                    <button disabled={busy} onClick={() => run("approve", row)}>
                      Approve voucher
                    </button>
                    <button
                      disabled={busy || reason.trim().length < 3}
                      onClick={() => run("return", row)}
                    >
                      Return voucher
                    </button>
                    <button
                      disabled={busy || reason.trim().length < 3}
                      onClick={() => run("reject", row)}
                    >
                      Reject voucher
                    </button>
                  </>
                )}
              {data.permissions.post && row.status === "approved" && (
                <button disabled={busy} onClick={() => run("post", row)}>
                  Post voucher
                </button>
              )}
              {data.permissions.review &&
                row.status === "approved" &&
                row.created_by !== data.actorId && (
                  <button
                    disabled={busy || reason.trim().length < 3}
                    onClick={() => run("return", row)}
                  >
                    Return for correction
                  </button>
                )}
              {data.permissions.prepare &&
                row.status === "posted" &&
                !row.reversal_of &&
                !row.reversal_id &&
                !data.vouchers.some((item) => item.reversal_of === row.id) && (
                  <button
                    disabled={busy || !reversalDate || reason.trim().length < 3}
                    onClick={() => run("reverse", row)}
                  >
                    Prepare linked reversal
                  </button>
                )}
            </div>
          </article>
        ))}
      </div>
      {!rows.length && <p>No vouchers in this queue.</p>}
      {editing && (
        <VoucherPreparation
          key={`${editing.id}:${editing.version}`}
          book={book}
          onDirty={setEditorDirty}
          editing={editing}
          onCancel={() => setEditing(undefined)}
          onSaved={async () => {
            await reload();
            setEditing(undefined);
          }}
        />
      )}
    </section>
  );
}
type Report = {
  requestKey?: string;
  analysis?: LedgerAnalysis | null;
  entity: string;
  from: string;
  to: string;
  unit: LedgerUnit;
  decimals: number;
  basis: string;
  company: Record<string, string> | null;
  policies: Record<string, string> | null;
  hasMore: boolean;
  totals: Record<string, string>;
  balances: {
    id: string;
    code: string;
    name: string;
    class: string;
    group_name: string;
    opening_paise: string;
    debit_paise: string;
    credit_paise: string;
    closing_paise: string;
  }[];
  entries: {
    id: string;
    entry_date: string;
    number: string;
    name: string;
    memo: string;
    debit_paise: string;
    credit_paise: string;
  }[];
};
function Reports({
  book,
  from,
  to,
  onOpen,
}: {
  onOpen: (destination: LedgerDestination) => void;
  book: LedgerBook;
  from: string;
  to: string;
}) {
  const [account, setAccount] = useState(""),
    [accounts, setAccounts] = useState<Account[]>([]);
  const [regroupOpen, setRegroupOpen] = useState(false);
  const [regroup, setRegroup] = useState<Record<string, string>>({}),
    [regroupAccount, setRegroupAccount] = useState(""),
    [regroupName, setRegroupName] = useState("");
  const [printOptions, setPrintOptions] = useState({
    notes: true,
    parties: true,
    auditor: true,
    company: true,
  });
  const [selectedUnit, setUnit] = useState<LedgerUnit | "">(""),
    [mode, setMode] = useState("complete"),
    [reportData, setData] = useState<Report>(),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api<Accounts>(endpoint(book, "accounts"))
      .then((value) => {
        if (active)
          setAccounts(
            value.accounts.filter((row) => row.status === "approved"),
          );
      })
      .catch((cause) => {
        if (active) setError((cause as Error).message);
      });
    return () => {
      active = false;
    };
  }, [book]);
  const path =
    endpoint(book, "reports") +
    `&from=${from}&to=${to}&unit=${selectedUnit}&account=${account}`;
  const outputPath =
    path +
    "&scope=" +
    mode +
    "&regroup=" +
    encodeURIComponent(JSON.stringify(regroup)) +
    "&" +
    new URLSearchParams(
      Object.entries(printOptions).map(([key, value]) => [key, String(value)]),
    );
  useEffect(() => {
    let active = true;
    api<Report>(outputPath)
      .then((value) => {
        if (active) {
          setData({ ...value, requestKey: outputPath });
          setError("");
        }
      })
      .catch((cause) => {
        if (active) setError((cause as Error).message);
      });
    return () => {
      active = false;
    };
  }, [outputPath]);
  const data = reportData?.requestKey === outputPath ? reportData : undefined;
  const unit = selectedUnit || data?.unit || "rupees";
  const amount = (value: string) =>
    ledgerAmount(value, unit, data?.decimals ?? 2);
  const labels: Record<string, string> = {
    incomePaise: "Income",
    expensePaise: "Expenditure",
    surplusPaise: "Surplus / deficit for period",
    assetsPaise: "Assets",
    liabilitiesPaise: "Liabilities",
    fundsPaise: "Funds / capital",
    accumulatedSurplusPaise: "Accumulated surplus / deficit",
  };
  const rows =
    data?.balances.filter((row) =>
      mode === "profit"
        ? ["income", "expense"].includes(row.class)
        : mode === "balance"
          ? ["asset", "liability", "fund"].includes(row.class)
          : true,
    ) || [];
  return (
    <section className={styles.panel} aria-label="Book reports">
      <h3>Reports</h3>
      <div className={styles.fields}>
        <label>
          Report
          <select
            aria-label="Report"
            value={mode}
            onChange={(event) => {
              setMode(event.target.value);
              setAccount("");
            }}
          >
            <option value="complete">Complete financial review</option>
            <option value="balance">Balance sheet</option>
            <option value="profit">
              Profit and loss / income and expenditure
            </option>
            <option value="trial">Trial balance</option>
            <option value="account">Account statement</option>
            <option value="mis">Management information statement</option>
            <option value="ratios">Ratio analysis</option>
            <option value="comparatives">Prior-year comparatives</option>
            <option value="ageing">Receivables / payables ageing</option>
            <option value="notes">Notes and disclosures</option>
          </select>
        </label>
        {mode === "account" && (
          <label>
            Statement account
            <select
              value={account}
              onChange={(event) => setAccount(event.target.value)}
            >
              <option value="">Choose an account</option>
              {accounts.map((row) => (
                <option value={row.id} key={row.id}>
                  {row.code} · {row.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Display amounts in
          <select
            aria-label="Display amounts in"
            value={unit}
            onChange={(event) => setUnit(event.target.value as LedgerUnit)}
          >
            {ledgerUnits.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <details
        open={regroupOpen}
        onToggle={(event) => setRegroupOpen(event.currentTarget.open)}
      >
        <summary>Temporary reporting groups</summary>
        <p className={styles.note}>
          Regroup presentation for this report only. Master classifications and
          ledger balances remain unchanged. Preview and downloads use the same
          selections.
        </p>
        <div className={styles.fields}>
          <label>
            Account to regroup
            <select
              value={regroupAccount}
              onChange={(e) => setRegroupAccount(e.target.value)}
            >
              <option value="">Choose account</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} � {a.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Temporary group name
            <input
              value={regroupName}
              maxLength={120}
              onChange={(e) => setRegroupName(e.target.value)}
            />
          </label>
          <button
            disabled={!regroupAccount || !regroupName.trim()}
            onClick={() => {
              setRegroup({
                ...regroup,
                [regroupAccount]: regroupName.trim(),
              });
              setRegroupName("");
            }}
          >
            Apply reporting group
          </button>
          <button
            disabled={!Object.keys(regroup).length}
            onClick={() => setRegroup({})}
          >
            Reset temporary groups
          </button>
        </div>
        {Object.entries(regroup).map(([id, group]) => (
          <p key={id}>
            {accounts.find((a) => a.id === id)?.name}: {group}
          </p>
        ))}
      </details>
      <fieldset>
        <legend>Print and export contents</legend>
        {Object.entries({
          notes: "Reviewed policies and disclosures",
          parties: "Account notes and breakdown",
          auditor: "Reviewed auditor details",
          company: "Company identifiers",
        }).map(([key, label]) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={printOptions[key as keyof typeof printOptions]}
              onChange={(e) =>
                setPrintOptions({
                  ...printOptions,
                  [key]: e.target.checked,
                })
              }
            />
            {label}
          </label>
        ))}
      </fieldset>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {!data && !error && <p role="status">Loading posted ledger reports…</p>}
      {data && (
        <>
          {data.analysis && (
            <section aria-label="Analytical report">
              <h4>{data.analysis.title}</h4>
              {data.analysis.tables.map((table) => (
                <div key={table.title} className={styles.table}>
                  <h5>{table.title}</h5>
                  <table>
                    <thead>
                      <tr>
                        {table.columns.map((column) => (
                          <th key={column}>{column}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {table.rows.map((row, index) => (
                        <tr key={index}>
                          {row.map((cell, column) => (
                            <td key={column}>
                              {column === 0 && table.accountIds?.[index] ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMode("account");
                                    setAccount(table.accountIds![index]);
                                  }}
                                  aria-label={`View ledger ${cell}`}
                                >
                                  {cell}
                                </button>
                              ) : (
                                cell
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!table.rows.length && (
                    <p>No reviewed records for this selection.</p>
                  )}
                </div>
              ))}
              {data.analysis.notes.map((note) => (
                <p className={styles.note} key={note}>
                  {note}
                </p>
              ))}
            </section>
          )}
          <div
            hidden={analyticalScopes.includes(
              mode as (typeof analyticalScopes)[number],
            )}
          >
            <h4>{data.entity}</h4>
            {data.company?.registrationNumber && (
              <p>
                {data.company.registrationType}:{" "}
                {data.company.registrationNumber}
              </p>
            )}
            <p>
              {data.from === "0001-01-01" ? "Beginning of records" : data.from}{" "}
              to {data.to} · {ledgerUnits.find((row) => row.id === unit)?.label}
            </p>
            <p className={styles.note}>{data.basis}</p>
            <div className={styles.table}>
              <table>
                <thead>
                  <tr>
                    <th>Measure</th>
                    <th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(data.totals)
                    .filter(([key]) =>
                      mode === "profit"
                        ? [
                            "incomePaise",
                            "expensePaise",
                            "surplusPaise",
                          ].includes(key)
                        : mode === "balance"
                          ? ![
                              "incomePaise",
                              "expensePaise",
                              "surplusPaise",
                            ].includes(key)
                          : true,
                    )
                    .map(([key, value]) => (
                      <tr key={key}>
                        <td>{labels[key]}</td>
                        <td className={styles.amount}>{amount(value)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <div className={styles.table}>
              <table>
                <thead>
                  <tr>
                    <th>Account</th>
                    <th>Class / group</th>
                    <th>Opening</th>
                    <th>Debit</th>
                    <th>Credit</th>
                    <th>Closing</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        {row.code} · {row.name}
                      </td>
                      <td>
                        {row.class} / {row.group_name}
                      </td>
                      {[
                        row.opening_paise,
                        row.debit_paise,
                        row.credit_paise,
                        row.closing_paise,
                      ].map((value, i) => (
                        <td key={i} className={styles.amount}>
                          {amount(value)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {mode === "account" && (
              <>
                <h4>Posted account entries</h4>
                {!account ? (
                  <p>Choose an account to view its running statement.</p>
                ) : (
                  <div className={styles.table}>
                    <table>
                      <thead>
                        <tr>
                          <th>Date / voucher</th>
                          <th>Account / memo</th>
                          <th>Debit</th>
                          <th>Credit</th>
                          <th>Running balance</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.entries.map((row, index) => (
                          <tr key={`${row.id}-${index}`}>
                            <td>
                              {row.entry_date}
                              <br />
                              <button
                                type="button"
                                onClick={() =>
                                  onOpen({
                                    module: "Daybook",
                                    filter: "posted",
                                    search: row.id,
                                    recordId: row.id,
                                    from,
                                    to,
                                  })
                                }
                              >
                                {row.number || "View voucher"}
                              </button>
                            </td>
                            <td>
                              {row.name}
                              <br />
                              {row.memo}
                            </td>
                            <td>{amount(row.debit_paise)}</td>
                            <td>{amount(row.credit_paise)}</td>
                            <td>
                              {ledgerAmount(
                                String(
                                  BigInt(data.balances[0]?.opening_paise || 0) +
                                    data.entries
                                      .slice(0, index + 1)
                                      .reduce(
                                        (sum, entry) =>
                                          sum +
                                          BigInt(entry.debit_paise) -
                                          BigInt(entry.credit_paise),
                                        BigInt(0),
                                      ),
                                ),
                                unit,
                                data.decimals,
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {data.hasMore && (
                  <p role="status">
                    The statement contains more than 2,000 lines. Narrow the
                    report dates to review the remaining movements.
                  </p>
                )}
              </>
            )}
            {mode === "complete" && (
              <>
                <h4>Accounting policies</h4>
                <p style={{ whiteSpace: "pre-wrap" }}>
                  {data.policies?.policies ||
                    "No reviewed accounting policy notes for this date."}
                </p>
              </>
            )}
          </div>

          <div className={styles.actions}>
            <a
              className={styles.download}
              href={outputPath + "&format=xlsx"}
              download
            >
              Download Excel report
            </a>
            <a
              className={styles.download}
              href={outputPath + "&format=html"}
              download
            >
              Download printable HTML statements
            </a>
          </div>
          <LedgerReportPreview path={outputPath + "&format=html"} />
          <p className={styles.note}>
            Open the HTML statements and use the browser&apos;s Print command
            for a PDF. Exports retain these books, period and selected units.
          </p>
        </>
      )}
    </section>
  );
}
function MasterImport({ book, onDirty }: Dirty & { book: LedgerBook }) {
  const [file, setFile] = useState<File>(),
    [data, setData] = useState<{
      id: string;
      rows: {
        warnings?: string[];
        sourceSheet?: string;
        row: number;
        code: string;
        name: string;
        error?: string;
      }[];
      mapping?: {
        sheet: string;
        columns: { column: number; heading: string; key: string }[];
      }[];
      valid: boolean;
    }>(),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    onDirty(Boolean(file || data));
    return () => onDirty(false);
  }, [file, data, onDirty]);
  async function preview() {
    if (!file) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const form = new FormData();
      form.set("file", file);
      setData(await api(endpoint(book, "imports"), form));
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function commit() {
    if (!data) return;
    setBusy(true);
    setError("");
    try {
      await api(endpoint(book, "imports"), { action: "commit", id: data.id });
      setData(undefined);
      setFile(undefined);
      setNotice(
        "Master drafts imported. Submit and review them from Master creation before use.",
      );
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={styles.panel} aria-label="Master import">
      <h3>Import masters</h3>
      <p className={styles.note}>
        Download the workbook template, enter the chart for these books, and
        preview it before creating drafts. Imported records use the same
        independent master review as manually created records. No prior-year
        balances or vouchers are posted by this import. Original Ledger HTML
        master workbooks (including Vendors, Customers, Cash and Bank, Other
        Ledgers and Employees) are accepted alongside this standard template.
        Original fields remain in the reviewed reference details.
      </p>
      <a className={styles.download} download href={endpoint(book, "imports")}>
        Download master workbook template
      </a>
      <a
        className={styles.download}
        href={endpoint(book, "imports") + "&profile=true"}
      >
        Download full reference-profile template
      </a>
      <div className={styles.fields}>
        <label>
          Filled master workbook or CSV (up to 2 MB)
          <input
            type="file"
            accept=".xlsx,.csv"
            disabled={busy}
            onChange={(event) => {
              setFile(event.target.files?.[0]);
              setData(undefined);
            }}
          />
        </label>
      </div>
      <button type="button" disabled={busy || !file} onClick={preview}>
        Preview import
      </button>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className={styles.success} role="status">
          {notice}
        </p>
      )}
      {data && (
        <>
          {data.mapping?.map((sheet) => (
            <details className={styles.line} key={sheet.sheet}>
              <summary>{sheet.sheet}: source column mapping</summary>
              <div className={styles.table}>
                <table>
                  <thead>
                    <tr>
                      <th>Column</th>
                      <th>Source heading</th>
                      <th>Field / retained reference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sheet.columns.map((column) => (
                      <tr key={column.column}>
                        <td>{column.column}</td>
                        <td>{column.heading}</td>
                        <td>{column.key}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ))}
          <div className={styles.table}>
            <table>
              <thead>
                <tr>
                  <th>Row</th>
                  <th>Code</th>
                  <th>Master</th>
                  <th>Validation</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={row.row}>
                    <td>
                      {row.sourceSheet ? `${row.sourceSheet} · ` : ""}
                      {row.row}
                    </td>
                    <td>{row.code}</td>
                    <td>{row.name}</td>
                    <td>
                      {row.error || "Ready for draft import"}
                      {row.warnings?.map((warning) => (
                        <p className={styles.note} key={warning}>
                          {warning}
                        </p>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" disabled={busy || !data.valid} onClick={commit}>
            Create reviewed-import drafts
          </button>
          <p className={styles.note}>
            Correct errors in the workbook and preview again. Repeating a
            committed import does not create another batch.
          </p>
        </>
      )}
    </section>
  );
}
