import { automaticTdsRules } from "./ledger-tds-starters";
import { ledgerStatementDetails } from "./ledger-statement-details";
import { approvedGstRates } from "./ledger-gst";
import {
  ledgerDate,
  validateNumberSeries,
  voucherNumber,
  type NumberSeries,
} from "./ledger-system";
export const ledgerConfigurationKinds = [
  "company",
  "tds",
  "numbering",
  "statements",
] as const;
export type LedgerConfigurationKind = (typeof ledgerConfigurationKinds)[number];
function string(value: unknown, label: string, max = 160, optional = false) {
  if (
    typeof value !== "string" ||
    value.length > max ||
    (!optional && !value.trim())
  )
    throw Error(`Enter ${label}.`);
  return value.trim();
}
function integer(value: unknown, label: string, max = 9_000_000_000_000) {
  if (!Number.isSafeInteger(value) || Number(value) < 0 || Number(value) > max)
    throw Error(`Enter a valid ${label}.`);
  return Number(value);
}
export function configurationInput(
  kind: unknown,
  raw: unknown,
  effectiveFrom: unknown,
) {
  if (!ledgerConfigurationKinds.includes(kind as LedgerConfigurationKind))
    throw Error(
      "Choose a company, TDS, numbering or statements configuration.",
    );
  ledgerDate(effectiveFrom);
  if (
    !raw ||
    typeof raw !== "object" ||
    Array.isArray(raw) ||
    JSON.stringify(raw).length > 32000
  )
    throw Error("Enter configuration details under 32 KB.");
  const value = raw as Record<string, unknown>;
  if (kind === "company") {
    string(value.name, "company / organisation name");
    string(value.address ?? "", "address", 1000, true);
    for (const key of [
      "entityType",
      "registrationType",
      "registrationNumber",
      "gstin",
      "pan",
      "tan",
      "state",
    ])
      string(value[key] ?? "", key, 160, true);
    if (
      value.previousYearTurnoverYear ||
      value.previousYearTurnover ||
      value.previousYearTurnoverSource
    ) {
      if (value.previousYearTurnoverYear !== "2025-26")
        throw Error("Review preceding turnover for FY 2025�26.");
      if (
        !/^\d{1,13}(\.\d{1,2})?$/.test(String(value.previousYearTurnover ?? ""))
      )
        throw Error("Enter reviewed preceding-year turnover in rupees.");
      string(value.previousYearTurnoverSource, "turnover source", 1000);
    }
  } else if (kind === "numbering") {
    for (const key of ["expense", "income", "journal"]) {
      const series = value[key];
      if (!series || typeof series !== "object" || Array.isArray(series))
        throw Error(`Enter the ${key} numbering series.`);
      validateNumberSeries(series as NumberSeries);
    }
    const patterns = ["expense", "income", "journal"].map(
      (key) =>
        voucherNumber(value[key] as NumberSeries, effectiveFrom as string, 1)
          .number,
    );
    if (new Set(patterns).size !== 3)
      throw Error("Use distinct voucher numbering series.");
  } else if (kind === "tds") {
    if (
      value.requireGstSupply !== undefined &&
      typeof value.requireGstSupply !== "boolean"
    )
      throw Error("Choose whether reviewed GST supply facts are required.");
    if (
      value.gstApplicable !== undefined &&
      typeof value.gstApplicable !== "boolean"
    )
      throw Error("Choose GST applicability.");
    if (value.gstApplicable === true) {
      const cgst = integer(value.cgstRateBps, "CGST rate", 10000),
        sgst = integer(value.sgstRateBps, "SGST rate", 10000),
        igst = integer(value.igstRateBps, "IGST rate", 10000);
      if (cgst !== sgst || cgst + sgst !== igst)
        throw Error("CGST and SGST must match and add up to IGST.");
      approvedGstRates(value);
    }
    if (typeof value.enabled !== "boolean")
      throw Error("Choose whether withholding applies.");
    if (!Array.isArray(value.sections) || value.sections.length > 100)
      throw Error("Enter up to 100 TDS sections.");
    const keys = new Set<string>();
    for (const entry of value.sections) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry))
        throw Error("Enter a TDS section.");
      const row = entry as Record<string, unknown>,
        primary = string(row.section, "primary section reference", 80);
      const ruleIdentity =
        typeof row.id === "string" && row.id.trim()
          ? primary.toLowerCase() + ":" + row.id
          : primary.toLowerCase();
      if (keys.has(ruleIdentity))
        throw Error("Use distinct primary section references.");
      keys.add(ruleIdentity);
      string(
        row.legacySection ?? "",
        "previous section / salary label",
        120,
        true,
      );
      string(row.name, "section description", 200);
      integer(row.rateBps, "rate in basis points", 10000);
      integer(
        row.individualRateBps,
        "individual/HUF rate in basis points",
        10000,
      );
      integer(row.periodLimitPaise, "period limit");
      integer(row.billLimitPaise, "bill limit");
      if (!["year", "month", "bill"].includes(String(row.period)))
        throw Error("Choose yearly, monthly or per-bill limits.");
      string(row.source, "reviewed policy source", 1000);
    }
    if (
      value.automaticEnabled !== undefined &&
      typeof value.automaticEnabled !== "boolean"
    )
      throw Error("Choose whether automatic TDS is enabled.");
    automaticTdsRules(value);
    if (value.enabled && !value.sections.length)
      throw Error("Add the reviewed TDS sections before enabling withholding.");
  } else {
    if (!["association", "commercial"].includes(String(value.layout)))
      throw Error("Choose a statement layout.");
    if (
      !["rupees", "hundreds", "thousands", "lakhs", "crores"].includes(
        String(value.unit),
      )
    )
      throw Error("Choose statement amount units.");
    for (const [key, label] of ledgerStatementDetails) {
      const v = value[key];
      if (v === undefined) continue;
      string(
        v,
        label,
        [
          "about",
          "contingent",
          "ratioExplanation",
          "signatories",
          "shareholders",
        ].includes(key)
          ? 5000
          : 300,
        true,
      );
      if (v && (key === "signingDate" || key === "auditorDate")) ledgerDate(v);
      if (
        v &&
        key.startsWith("share") &&
        !/^\d+(?:\.\d{1,2})?$/.test(String(v))
      )
        throw Error("Enter a non-negative reviewed " + label + ".");
    }
    integer(value.decimals, "display precision", 4);
    string(value.policies ?? "", "accounting policies", 10000, true);
  }
  return {
    kind: kind as LedgerConfigurationKind,
    effectiveFrom: effectiveFrom as string,
    payload: value,
  };
}
