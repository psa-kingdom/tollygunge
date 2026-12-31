"use client";
import { ledgerStatementDetails } from "@/domain/ledger-statement-details";
import { LedgerConfigurationImport } from "./ledger-configuration-import";
import { LedgerTdsHistory } from "./ledger-tds-history";
import {
  starterTdsConfiguration,
  tdsStarterProvenance,
} from "@/domain/ledger-tds-starters";
import { LedgerPeriods } from "./ledger-periods";
import { useEffect, useState } from "react";
import { api } from "./operations-client";
import { useUnsavedProfile } from "./use-unsaved-profile";
import {
  ledgerUnits,
  voucherNumber,
  type LedgerBook,
  type NumberSeries,
} from "@/domain/ledger-system";
import type { LedgerConfigurationKind } from "@/domain/ledger-configuration";
import styles from "./finance-setup-workspace.module.css";

type Payload = Record<string, unknown>;
type Row = {
  id: string;
  kind: LedgerConfigurationKind;
  effective_from: string;
  payload: Payload;
  status: string;
  version: number;
  created_by: string;
  reviewed_by: string | null;
};
type Data = {
  configurations: Row[];
  history: {
    configuration_id: string;
    version: number;
    action: string;
    reason: string;
    recorded_at: string;
  }[];
  actorId: string;
  permissions: { configure: boolean; review: boolean };
};
const kinds: { id: LedgerConfigurationKind; name: string }[] = [
  { id: "company", name: "Company" },
  { id: "tds", name: "TDS Configuration" },
  { id: "numbering", name: "Voucher Numbering" },
  { id: "statements", name: "Financial Statements" },
];
function initial(kind: LedgerConfigurationKind): Payload {
  if (kind === "company")
    return {
      name: "",
      address: "",
      entityType: "",
      registrationType: "",
      registrationNumber: "",
      gstin: "",
      pan: "",
      tan: "",
      state: "",
    };
  if (kind === "tds")
    return {
      enabled: false,
      sections: [],
      gstApplicable: false,
      requireGstSupply: true,
      automaticEnabled: false,
      automaticYear: "2026-27",
      voucherGstRates: "",
    };
  if (kind === "statements")
    return { layout: "association", unit: "rupees", decimals: 2, policies: "" };
  return Object.fromEntries(
    ["expense", "income", "journal"].map((key) => [
      key,
      {
        prefix: key === "expense" ? "EXP" : key === "income" ? "INC" : "JV",
        category: "",
        pattern: "{prefix}/{date}/{sequence}",
        width: 4,
        start: 1,
        reset: "year",
        yearStartMonth: 4,
      },
    ]),
  );
}
function preferredConfiguration(rows: Row[], kind: LedgerConfigurationKind) {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
  }).format(new Date());
  const matching = rows.filter((row) => row.kind === kind);
  return (
    matching
      .filter((row) => row.status === "approved" && row.effective_from <= today)
      .sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0] ??
    matching.sort((a, b) =>
      b.effective_from.localeCompare(a.effective_from),
    )[0] ??
    null
  );
}
export function LedgerBookConfiguration({
  book,
  onDirty,
  initialSection = "company",
}: {
  book: LedgerBook;
  onDirty?: (dirty: boolean) => void;
  initialSection?: LedgerConfigurationKind | "periods";
}) {
  const initialKind = initialSection === "periods" ? "company" : initialSection;
  const [data, setData] = useState<Data>(),
    [kind, setKind] = useState<LedgerConfigurationKind>(initialKind),
    [selected, setSelected] = useState<Row | null>(null);
  const [payload, setPayload] = useState<Payload>(initial(initialKind)),
    [date, setDate] = useState(""),
    [reason, setReason] = useState("");
  const [clean, setClean] = useState(
      JSON.stringify([initial(initialKind), ""]),
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [periodsOpen, setPeriodsOpen] = useState(initialSection === "periods"),
    [periodDirty, setPeriodDirty] = useState(false),
    [importDirty, setImportDirty] = useState(false),
    [historyDirty, setHistoryDirty] = useState(false);
  const dirty =
    JSON.stringify([payload, date]) !== clean ||
    periodDirty ||
    importDirty ||
    historyDirty;
  const { guard, dialog } = useUnsavedProfile(dirty, !onDirty);
  useEffect(() => {
    onDirty?.(dirty);
    return () => onDirty?.(false);
  }, [dirty, onDirty]);
  const path = `/api/staff/ledger/configuration?book=${book}`;
  async function reload() {
    const next = await api<Data>(path);
    setData(next);
    return next;
  }
  useEffect(() => {
    let active = true;
    api<Data>(path)
      .then((value) => {
        if (active) {
          setData(value);
          const row = preferredConfiguration(value.configurations, initialKind);
          const next = row?.payload ?? initial(initialKind),
            nextDate = row?.effective_from ?? "";
          setSelected(row);
          setPayload(next);
          setDate(nextDate);
          setClean(JSON.stringify([next, nextDate]));
        }
      })
      .catch((cause) => {
        if (active) setError((cause as Error).message);
      });
    return () => {
      active = false;
    };
  }, [path, initialKind]);
  const editable = Boolean(
    data?.permissions.configure &&
    (!selected ||
      (["draft", "returned"].includes(selected.status) &&
        selected.created_by === data.actorId)),
  );
  function load(row: Row | null, nextKind = kind) {
    guard(() => {
      const next = row?.payload ?? initial(nextKind),
        nextDate = row?.effective_from ?? "";
      setPeriodsOpen(false);
      setSelected(row);
      setKind(nextKind);
      setPayload(next);
      setDate(nextDate);
      setClean(JSON.stringify([next, nextDate]));
      setReason("");
      setError("");
      setNotice("");
    });
  }
  function prepareStarter() {
    guard(() => {
      const starter = starterTdsConfiguration(),
        ids = new Set(starter.sections.map((row) => row.id));
      const references = (
        Array.isArray(payload.sections) ? (payload.sections as Payload[]) : []
      )
        .filter((row) => !ids.has(String(row.id)))
        .map((row, index) => ({
          ...row,
          id: String(row.id || `reference-${index + 1}`),
          automaticSupported: false,
        }));
      setSelected(null);
      setPeriodsOpen(false);
      setKind("tds");
      setDate("");
      setPayload({
        ...payload,
        ...starter,
        gstApplicable: payload.gstApplicable ?? false,
        cgstRateBps: payload.cgstRateBps,
        sgstRateBps: payload.sgstRateBps,
        igstRateBps: payload.igstRateBps,
        voucherGstRates: payload.voucherGstRates ?? "",
        requireGstSupply: payload.requireGstSupply ?? true,
        sections: [...starter.sections, ...references],
      });
      setError("");
      setNotice(
        "FY 2026–27 starter draft prepared. Choose its effective date and obtain CA/designated-reviewer sign-off plus independent approval before activation.",
      );
    });
  }
  function update(key: string, value: unknown) {
    setPayload((current) => ({ ...current, [key]: value }));
  }
  async function run(action: string) {
    if (action !== "save" && dirty) {
      setError("Save the latest changes before review.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api<{ id: string }>(path, {
        action,
        id: selected?.id,
        version: selected?.version ?? 0,
        kind,
        effectiveFrom: date,
        payload,
        reason,
      });
      const next = await reload();
      const row = next.configurations.find((item) => item.id === result.id)!;
      setSelected(row);
      setPayload(row.payload);
      setDate(row.effective_from);
      setClean(JSON.stringify([row.payload, row.effective_from]));
      setNotice(
        action === "save"
          ? "Configuration draft saved."
          : action === "submit"
            ? "Submitted for independent review."
            : `Configuration ${action === "return" ? "returned" : action === "reject" ? "rejected" : "approved"}.`,
      );
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function field(
    key: string,
    label: string,
    type = "text",
    value = payload[key],
    change = (v: unknown) => update(key, v),
  ) {
    return (
      <label className={styles.field} key={key}>
        {label}
        <input
          aria-label={label}
          disabled={!editable || busy}
          type={type}
          value={String(value ?? "")}
          onChange={(event) =>
            change(
              type === "number"
                ? event.target.value === ""
                  ? undefined
                  : Number(event.target.value)
                : event.target.value,
            )
          }
        />
      </label>
    );
  }
  function pick(
    key: string,
    label: string,
    options: { value: string; label: string }[],
    value = payload[key],
    change = (v: unknown) => update(key, v),
  ) {
    return (
      <label className={styles.field} key={key}>
        {label}
        <select
          aria-label={label}
          disabled={!editable || busy}
          value={String(value ?? "")}
          onChange={(event) => change(event.target.value)}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    );
  }
  if (!data)
    return (
      <p role={error ? "alert" : "status"}>
        {error || "Loading book settings…"}
      </p>
    );
  return (
    <section className={styles.setup} aria-label="Book settings">
      <header className={styles.header}>
        <div>
          <h2>Settings</h2>
          <p>
            Each dated version belongs to these books. A different authorized
            person reviews it before use.
          </p>
        </div>
      </header>
      <nav className={styles.actions} aria-label="Ledger settings tabs">
        {kinds.map((item) => (
          <button
            type="button"
            key={item.id}
            aria-pressed={!periodsOpen && kind === item.id}
            disabled={busy}
            onClick={() =>
              load(
                preferredConfiguration(data.configurations, item.id),
                item.id,
              )
            }
          >
            {item.name}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={periodsOpen}
          disabled={busy}
          onClick={() => guard(() => setPeriodsOpen(true))}
        >
          Periods & closing
        </button>
      </nav>
      {!periodsOpen &&
        data.permissions.configure &&
        (kind === "company" || kind === "tds") && (
          <LedgerConfigurationImport
            key={kind}
            book={book}
            kind={kind}
            onDirty={setImportDirty}
            onImported={() => {
              void reload();
            }}
          />
        )}
      {periodsOpen ? (
        <LedgerPeriods book={book} onDirty={setPeriodDirty} />
      ) : (
        <div className={styles.grid}>
          <aside className={styles.steps} aria-label="Configuration versions">
            {data.permissions.configure && (
              <button type="button" disabled={busy} onClick={() => load(null)}>
                New dated version
              </button>
            )}
            {data.configurations
              .filter((row) => row.kind === kind)
              .map((row) => (
                <button
                  type="button"
                  disabled={busy}
                  key={row.id}
                  aria-current={selected?.id === row.id ? "true" : undefined}
                  onClick={() => load(row)}
                >
                  <span>
                    <b>{row.effective_from}</b>
                    <small>
                      {row.status} · version {row.version}
                    </small>
                  </span>
                </button>
              ))}
            {!data.configurations.some((row) => row.kind === kind) && (
              <p>No versions saved for these books.</p>
            )}
          </aside>
          <section className={styles.panel}>
            <div className={styles.panelHead}>
              <h3>{kinds.find((item) => item.id === kind)?.name}</h3>
              <span className={styles.status}>
                {selected?.status ?? "New draft"}
              </span>
            </div>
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
            <div className={styles.fields}>
              <label className={styles.field}>
                Effective from
                <input
                  aria-label="Effective from"
                  type="date"
                  disabled={!editable || busy}
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
              </label>
            </div>
            {kind === "company" && (
              <div className={styles.fields}>
                {field("name", "Company / organisation name")}
                {field("address", "Address")}
                {field("entityType", "Entity type (if applicable)")}
                {pick("registrationType", "Registration identifier type", [
                  { value: "", label: "Choose if applicable" },
                  ...["CIN", "LLPIN", "Registration number", "Other"].map(
                    (value) => ({ value, label: value }),
                  ),
                ])}
                {field("registrationNumber", "Registration identifier")}
                {field("gstin", "GSTIN (if applicable)")}
                {field("pan", "PAN (if applicable)")}
                {field("tan", "TAN (deductor registration)")}
                {field("state", "State / union territory")}
                {field(
                  "previousYearTurnoverYear",
                  "Reviewed preceding turnover year",
                )}
                {field(
                  "previousYearTurnoverRupees",
                  "Reviewed preceding-year turnover INR",
                )}
                {field(
                  "previousYearTurnoverSource",
                  "Turnover review / source reference",
                )}
              </div>
            )}
            {kind === "tds" && (
              <>
                <div className={styles.fields}>
                  {pick(
                    "gstApplicable",
                    "GST applies",
                    [
                      { value: "false", label: "No" },
                      { value: "true", label: "Yes" },
                    ],
                    String(payload.gstApplicable ?? false),
                    (value) => update("gstApplicable", value === "true"),
                  )}
                  {payload.gstApplicable === true && (
                    <>
                      {field(
                        "voucherGstRates",
                        "Additional approved GST rates % (comma separated)",
                      )}
                      {pick(
                        "requireGstSupply",
                        "Require reviewed place-of-supply facts",
                        [
                          { value: "true", label: "Yes" },
                          {
                            value: "false",
                            label: "No (legacy configuration)",
                          },
                        ],
                        String(payload.requireGstSupply ?? false),
                        (value) => update("requireGstSupply", value === "true"),
                      )}
                      {field(
                        "cgstRateBps",
                        "CGST rate (basis points)",
                        "number",
                      )}
                      {field(
                        "sgstRateBps",
                        "SGST / UTGST rate (basis points)",
                        "number",
                      )}
                      {field(
                        "igstRateBps",
                        "IGST rate (basis points)",
                        "number",
                      )}
                    </>
                  )}
                </div>
                <div className={styles.fields}>
                  {pick(
                    "enabled",
                    "Withholding applies",
                    [
                      { value: "false", label: "No" },
                      { value: "true", label: "Yes" },
                    ],
                    String(payload.enabled),
                    (value) => update("enabled", value === "true"),
                  )}
                </div>
                <div className={styles.actions}>
                  {data.permissions.configure && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={prepareStarter}
                    >
                      Prepare FY 2026–27 starter draft
                    </button>
                  )}
                  <a
                    href={tdsStarterProvenance.act}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Review statutory source
                  </a>
                </div>
                <div className={styles.fields}>
                  {pick(
                    "automaticEnabled",
                    "Automatic TDS (FY 2026–27)",
                    [
                      { value: "false", label: "Disabled" },
                      {
                        value: "true",
                        label:
                          "Activate after sign-off and independent approval",
                      },
                    ],
                    String(payload.automaticEnabled ?? false),
                    (value) => update("automaticEnabled", value === "true"),
                  )}
                  {field(
                    "automaticYear",
                    "Automatic tax year",
                    "text",
                    payload.automaticYear ?? "2026-27",
                  )}
                  {field(
                    "caSignedBy",
                    "CA / designated reviewer sign-off name",
                  )}
                  {field("caSignedOn", "CA sign-off date", "date")}
                  {field(
                    "caSignoffReference",
                    "CA sign-off / amendment review reference",
                  )}
                </div>
                <p className={styles.hint}>
                  Starter rules are dated suggestions. Review payer/payee
                  eligibility, amendments, rate bands and exceptions before
                  activation. Automatic calculation also requires separately
                  reviewed complete tax history for this book&apos;s TAN. Confirmed
                  amounts remain available for other reviewed cases. Limits
                  below are paise; 100 basis points = 1%.
                </p>
                {(Array.isArray(payload.sections)
                  ? (payload.sections as Payload[])
                  : []
                ).map((row, index) => {
                  const change = (key: string, value: unknown) =>
                    update(
                      "sections",
                      (payload.sections as Payload[]).map((item, i) =>
                        i === index ? { ...item, [key]: value } : item,
                      ),
                    );
                  return (
                    <details className={styles.repeatRow} key={index}>
                      <summary>
                        <strong>
                          {String(row.name || row.section || "New section")}
                        </strong>{" "}
                        · {String(row.section || "Section not set")} ·{" "}
                        {Number(row.rateBps || 0) / 100}% /{" "}
                        {Number(row.individualRateBps || 0) / 100}%{" "}
                        <small>
                          {String(
                            row.legacySection || "Previous section / label",
                          )}
                        </small>
                      </summary>
                      <div className={styles.fields}>
                        {[
                          ["section", "Primary section reference"],
                          ["legacySection", "Previous section / label"],
                          ["name", "Description"],
                          ["source", "Reviewed policy source"],
                        ].map(([key, label]) =>
                          field(
                            `${index}-${key}`,
                            `${label} ${index + 1}`,
                            "text",
                            row[key],
                            (value) => change(key, value),
                          ),
                        )}
                        {[
                          ["rateBps", "Other rate (basis points)"],
                          [
                            "individualRateBps",
                            "Individual / HUF rate (basis points)",
                          ],
                          ["periodLimitPaise", "Period limit (paise)"],
                          ["billLimitPaise", "Bill limit (paise)"],
                        ].map(([key, label]) =>
                          field(
                            `${index}-${key}`,
                            `${label} ${index + 1}`,
                            "number",
                            row[key],
                            (value) => change(key, value),
                          ),
                        )}
                        {field(
                          `${index}-id`,
                          `Automatic rule ID ${index + 1}`,
                          "text",
                          row.id ?? "",
                          (value) => change("id", value),
                        )}
                        {pick(
                          `${index}-automaticSupported`,
                          `Rule calculation ${index + 1}`,
                          [
                            { value: "true", label: "Automatic rule" },
                            {
                              value: "false",
                              label: "Reference / confirmed amounts only",
                            },
                          ],
                          String(
                            row.automaticSupported === true ||
                              (row.automaticSupported !== false &&
                                Boolean(row.id)),
                          ),
                          (value) =>
                            change("automaticSupported", value === "true"),
                        )}
                        {(row.automaticSupported === true ||
                          (row.automaticSupported !== false &&
                            Boolean(row.id))) && (
                          <>
                            {field(
                              `${index}-noPan`,
                              `No-PAN rate basis points ${index + 1}`,
                              "number",
                              row.noPanRateBps,
                              (value) => change("noPanRateBps", value),
                            )}
                            {field(
                              `${index}-from`,
                              `Rule effective from ${index + 1}`,
                              "date",
                              row.effectiveFrom,
                              (value) => change("effectiveFrom", value),
                            )}
                            {field(
                              `${index}-to`,
                              `Rule effective through ${index + 1}`,
                              "date",
                              row.effectiveTo,
                              (value) => change("effectiveTo", value),
                            )}
                            {pick(
                              `${index}-treatment`,
                              `Threshold treatment ${index + 1}`,
                              [
                                {
                                  value: "whole",
                                  label: "Whole eligible base with catch-up",
                                },
                                {
                                  value: "excess",
                                  label: "Only excess above limit",
                                },
                              ],
                              row.treatment ?? "whole",
                              (value) => change("treatment", value),
                            )}
                            {pick(
                              `${index}-basis`,
                              `Tax base ${index + 1}`,
                              [
                                {
                                  value: "exclusive-gst",
                                  label: "Base excluding separately stated GST",
                                },
                                {
                                  value: "gross",
                                  label: "Reviewed gross amount",
                                },
                              ],
                              row.basis ?? "exclusive-gst",
                              (value) => change("basis", value),
                            )}
                            {pick(
                              `${index}-rounding`,
                              `TDS rounding ${index + 1}`,
                              [
                                { value: "rupee", label: "Nearest rupee" },
                                { value: "paise", label: "Nearest paise" },
                              ],
                              row.rounding ?? "rupee",
                              (value) => change("rounding", value),
                            )}
                          </>
                        )}
                        {pick(
                          `${index}-period`,
                          `Limit period ${index + 1}`,
                          [
                            { value: "year", label: "Financial year" },
                            { value: "month", label: "Month" },
                            { value: "bill", label: "Per bill" },
                          ],
                          row.period,
                          (value) => change("period", value),
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={!editable || busy}
                        onClick={() =>
                          update(
                            "sections",
                            (payload.sections as Payload[]).filter(
                              (_, i) => i !== index,
                            ),
                          )
                        }
                      >
                        Remove section {index + 1}
                      </button>
                    </details>
                  );
                })}
                <button
                  type="button"
                  disabled={!editable || busy}
                  onClick={() =>
                    update("sections", [
                      ...(payload.sections as Payload[]),
                      {
                        automaticSupported: false,
                        section: "",
                        legacySection: "",
                        name: "",
                        rateBps: 0,
                        individualRateBps: 0,
                        periodLimitPaise: 0,
                        billLimitPaise: 0,
                        period: "year",
                        source: "",
                      },
                    ])
                  }
                >
                  Add TDS section
                </button>
              </>
            )}
            {kind === "numbering" && (
              <>
                <p className={styles.hint}>
                  Use{" "}
                  {
                    "{prefix}, {category}, {date}, {yyyy}, {yy}, {mm}, {dd}, {fy}, {sequence}"
                  }
                  . Full date follows the voucher date. The preview reserves no
                  number.
                </p>
                {["expense", "income", "journal"].map((type) => {
                  const series = payload[type] as unknown as NumberSeries;
                  const change = (key: string, value: unknown) =>
                    update(type, { ...series, [key]: value });
                  let preview =
                    "Enter a valid effective date and numbering fields.";
                  try {
                    if (date)
                      preview = voucherNumber(
                        series,
                        date,
                        series.start,
                      ).number;
                  } catch {}
                  return (
                    <section key={type} className={styles.repeatRow}>
                      <h4>{type[0].toUpperCase() + type.slice(1)} vouchers</h4>
                      <div className={styles.fields}>
                        {[
                          ["prefix", "Prefix"],
                          ["category", "Category code (optional)"],
                          ["pattern", "Pattern"],
                        ].map(([key, label]) =>
                          field(
                            `${type}-${key}`,
                            `${type} ${label}`,
                            "text",
                            series[key as keyof NumberSeries],
                            (value) => change(key, value),
                          ),
                        )}
                        {[
                          ["width", "Sequence digits"],
                          ["start", "Starting sequence"],
                          ["yearStartMonth", "Financial year starts in month"],
                        ].map(([key, label]) =>
                          field(
                            `${type}-${key}`,
                            `${type} ${label}`,
                            "number",
                            series[key as keyof NumberSeries],
                            (value) => change(key, value),
                          ),
                        )}
                        {pick(
                          `${type}-reset`,
                          `${type} Restart sequence`,
                          [
                            { value: "never", label: "Never" },
                            { value: "year", label: "Financial year" },
                            { value: "month", label: "Month" },
                          ],
                          series.reset,
                          (value) => change("reset", value),
                        )}
                      </div>
                      <p className={styles.hint}>
                        Example: <output>{preview}</output>
                      </p>
                    </section>
                  );
                })}
              </>
            )}
            {kind === "statements" && (
              <div className={styles.fields}>
                {pick("layout", "Statement layout", [
                  { value: "association", label: "Association" },
                  { value: "commercial", label: "Commercial" },
                ])}
                {pick(
                  "unit",
                  "Amount units",
                  ledgerUnits.map((unit) => ({
                    value: unit.id,
                    label: unit.label,
                  })),
                )}
                {field("decimals", "Display decimal places", "number")}
                {ledgerStatementDetails.map(([key, label]) =>
                  [
                    "about",
                    "contingent",
                    "ratioExplanation",
                    "signatories",
                    "shareholders",
                  ].includes(key) ? (
                    <label className={styles.field} key={key}>
                      {label}
                      <textarea
                        rows={4}
                        disabled={!editable || busy}
                        value={String(payload[key] ?? "")}
                        onChange={(e) => update(key, e.target.value)}
                      />
                    </label>
                  ) : (
                    field(
                      key,
                      label,
                      key === "signingDate" || key === "auditorDate"
                        ? "date"
                        : "text",
                    )
                  ),
                )}
                <label className={styles.field}>
                  Accounting policies
                  <textarea
                    disabled={!editable || busy}
                    rows={6}
                    value={String(payload.policies ?? "")}
                    onChange={(event) => update("policies", event.target.value)}
                  />
                </label>
              </div>
            )}
            {data.permissions.review &&
              selected?.status === "submitted" &&
              selected.created_by !== data.actorId && (
                <label className={styles.field}>
                  Review reason
                  <textarea
                    disabled={busy}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </label>
              )}
            <div className={styles.actions}>
              {editable && (
                <button
                  type="button"
                  disabled={busy || !date}
                  onClick={() => run("save")}
                >
                  Save configuration draft
                </button>
              )}
              {editable && selected && (
                <button
                  type="button"
                  disabled={busy || dirty}
                  onClick={() => run("submit")}
                >
                  Submit configuration
                </button>
              )}
              {data.permissions.review &&
                selected?.status === "submitted" &&
                selected.created_by !== data.actorId && (
                  <>
                    <button
                      type="button"
                      disabled={busy || dirty}
                      onClick={() => run("approve")}
                    >
                      Approve configuration
                    </button>
                    <button
                      type="button"
                      disabled={busy || reason.trim().length < 3}
                      onClick={() => run("return")}
                    >
                      Return configuration
                    </button>
                    <button
                      type="button"
                      disabled={busy || reason.trim().length < 3}
                      onClick={() => run("reject")}
                    >
                      Reject configuration
                    </button>
                  </>
                )}
            </div>
            {selected && (
              <details className={styles.repeater}>
                <summary>Review history</summary>
                {data.history
                  .filter((row) => row.configuration_id === selected.id)
                  .map((row) => (
                    <p key={row.version}>
                      {row.action} · version {row.version} · {row.recorded_at}
                      {row.reason ? ` · ${row.reason}` : ""}
                    </p>
                  ))}
              </details>
            )}
          </section>
        </div>
      )}
      {!periodsOpen && kind === "tds" && (
        <LedgerTdsHistory book={book} onDirty={setHistoryDirty} />
      )}
      {dialog}
    </section>
  );
}
