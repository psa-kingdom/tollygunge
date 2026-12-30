import { legacyLedgerColumns } from "./ledger-legacy-columns";
import { ledgerMasterPurposes } from "./ledger-master-purposes";
import { masterProfileFields, masterDetails } from "./ledger-master-profile";
import { rupeesToPaise } from "./accounting-voucher";
import { ledgerDate } from "./ledger-system";
export type LegacyMasterSheet = {
  name: string;
  rows: string[][];
  sourceRows?: number[];
  errors?: Record<number, string>;
};
export type LegacyMasterRow = {
  sourceSheet: string;
  row: number;
  code: string;
  name: string;
  class: string;
  group: string;
  tags: string[];
  address: string;
  gstin: string;
  pan: string;
  profile: Record<string, string>;
  error?: string;
  warnings?: string[];
};
const normal = (value: string) =>
  value
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]/g, "");
const renamed: Record<string, string> = {
  gstRegType: "gstRegistrationType",
  hsnSacCode: "hsnSac",
  tdsPan: "tdsPanAvailable",
  partyTAN: "tan",
  bankAccNo: "bankAccount",
  bankIFSC: "bankIfsc",
  primaryBankName: "bankName",
  primaryBankAccNo: "bankAccount",
  primaryBankIFSC: "bankIfsc",
  primaryBankBranch: "bankBranch",
  primaryBankType: "bankType",
  depBlock: "depreciationBlock",
  depMethod: "depreciationMethod",
  depLife: "usefulLife",
  glHead: "gstComponent",
  glType: "gstLedgerType",
  tlTan: "tan",
  itType: "incomeTaxType",
  itYear: "assessmentYear",
  statutoryTypeSelect: "statutoryType",
  estCode: "establishmentCode",
  statRate: "statutoryRate",
  scheduleIII: "statementHead",
};
export function referenceColumnKey(heading: string) {
  if (
    [
      "vendorname",
      "vendor",
      "supplier",
      "suppliername",
      "customername",
      "customer",
      "employeename",
      "employee",
    ].includes(normal(heading))
  )
    return "ledgerName";
  return legacyLedgerColumns.find((field) =>
    field.headings.some((name) => normal(name) === normal(heading)),
  )?.key;
}
export function legacyMasterRole(sheet: string, headings: string[]) {
  const name = normal(sheet.replace(/\.[^.]+$/, ""));
  if (/vendors?|suppliers?/.test(name)) return "vendors";
  if (/customers?/.test(name)) return "customers";
  if (/cashandbank|banks?/.test(name)) return "banks";
  if (/otherledgers?|masters?/.test(name)) return "others";
  if (/employees?/.test(name)) return "employees";
  if (headings.some((heading) => /vendor|supplier/i.test(heading)))
    return "vendors";
  if (headings.some((heading) => /customer/i.test(heading))) return "customers";
  if (
    headings.some((heading) => referenceColumnKey(heading) === "accountNature")
  )
    return "others";
  return null;
}
export function legacyMasterMapping(sheet: LegacyMasterSheet) {
  return (
    sheet.rows[0]?.map((heading, index) => ({
      column: index + 1,
      heading,
      key: referenceColumnKey(heading) ?? "Retained reference only",
    })) ?? []
  );
}
/** Preserve every supplied cell; purpose suggestions do not invent GST or TDS. */
export function legacyMasterRows(
  sheet: LegacyMasterSheet,
  codeFor: (role: string, name: string) => string,
): LegacyMasterRow[] {
  const headings = sheet.rows[0] ?? [],
    role = legacyMasterRole(sheet.name, headings);
  if (!role)
    throw Error(
      `Worksheet ${sheet.name} does not match a master template. Use the matching transaction or prior-year import area.`,
    );
  const keys = headings.map(referenceColumnKey);
  if (!keys.includes("ledgerName"))
    throw Error(`Worksheet ${sheet.name} needs a Ledger Name heading.`);
  const duplicated = keys
    .filter(Boolean)
    .filter((key, index, all) => all.indexOf(key) !== index);
  if (duplicated.length)
    throw Error(
      `Worksheet ${sheet.name} maps more than one column to ${duplicated[0]}. Resolve the duplicate headings before importing.`,
    );
  return sheet.rows.slice(1).map((values, index) => {
    const physical = sheet.sourceRows?.[index + 1] ?? index + 2;
    const raw: Record<string, string> = {};
    keys.forEach((key, i) => {
      if (key) raw[key] = values[i]?.trim() ?? "";
    });
    const name = raw.ledgerName ?? "";
    let purpose = raw.ledgerPurpose ?? "";
    if (role === "vendors") purpose = "Vendor (Sundry Creditor)";
    if (role === "customers") purpose = "Customer (Sundry Debtor)";
    if (role === "employees" && !purpose) purpose = "Salary / Employee Payable";
    const suggestion = ledgerMasterPurposes.find(
      (item) => normal(item.name) === normal(purpose),
    );
    const kind = raw.accountNature
      ? (({ equity: "fund", capital: "fund" } as Record<string, string>)[
          normal(raw.accountNature)
        ] ?? raw.accountNature.toLowerCase())
      : (suggestion?.nature ?? "");
    const row: LegacyMasterRow = {
      sourceSheet: sheet.name,
      row: physical,
      code: codeFor(role, name),
      name,
      class: kind,
      group: raw.accountGroup || suggestion?.group || "",
      tags: ["ledger-reference", role],
      address: raw.billingAddress || "",
      gstin: raw.gstinNumber || "",
      pan: raw.partyPAN || "",
      profile: {},
    };
    try {
      if (sheet.errors?.[physical]) throw Error(sheet.errors[physical]);
      if (!name || name.length > 160)
        throw Error("Enter a ledger name up to 160 characters.");
      if (!["asset", "liability", "fund", "income", "expense"].includes(kind))
        throw Error(
          "Choose a known purpose or an explicit Asset, Liability, Equity, Income or Expense nature.",
        );
      if (suggestion && raw.accountNature && suggestion.nature !== kind)
        throw Error(
          "The supplied purpose and nature disagree. Review the source row.",
        );
      const profile: Record<string, string> = {
        legacySheet: sheet.name,
        legacyRow: String(physical),
        ledgerPurpose: purpose,
      };
      for (const [column, heading] of headings.entries())
        if (values[column]?.trim()) {
          profile[`legacyHeading${column}`] = heading;
          profile[`legacyValue${column}`] = values[column].trim();
        }
      for (const [key, input] of Object.entries(raw)) {
        if (!input) continue;
        const target = renamed[key] ?? key,
          field = masterProfileFields.find((item) => item.key === target);
        if (!field) continue;
        let value = input;
        if (field.type === "date" && /^\d{2}-\d{2}-\d{4}$/.test(value))
          value = value.split("-").reverse().join("-");
        if (field.type === "date") ledgerDate(value);
        if (field.type === "number") value = value.replace(/[% ,]/g, "");
        if (target === "gstItc")
          value = /^(yes|true|eligible)/i.test(value)
            ? "Eligible, subject to review"
            : /^(no|false|blocked)/i.test(value)
              ? "Blocked / not claimed"
              : value;
        if (target === "gstRcm")
          value = /^(yes|true|applicable)/i.test(value)
            ? "Applicable; prepare reviewed tax journal"
            : /^(no|false|not)/i.test(value)
              ? "Not applicable"
              : value;
        if (field.options) {
          const matching = field.options.find(
            (option) => normal(option) === normal(value),
          );
          if (matching) value = matching;
          else {
            profile[`legacyUnmapped${target}`] = value;
            continue;
          }
        }
        profile[target] = value;
      }
      if (raw.gstinNumber || raw.gstRegType || raw.defaultGstRate)
        profile.gstApplicable = "true";
      if (raw.tdsSection) profile.tdsApplicable = "true";
      if (raw.depBlock || raw.depMethod || raw.depLife)
        profile.depreciationApplicable = "true";
      if (raw.msmeType) profile.msmeApplicable = "true";
      if (raw.tcsNature) profile.tcsApplicable = "true";
      if (raw.openingBalance) {
        const paise = rupeesToPaise(raw.openingBalance.replace(/,/g, ""), true);
        profile.openingBalance = String(paise / 100);
        const side = normal(
          raw.openingBalanceType ||
            (["liability", "fund", "income"].includes(kind) ? "Cr" : "Dr"),
        );
        if (!["dr", "debit", "cr", "credit"].includes(side))
          throw Error("Use Dr or Cr for the proposed opening balance.");
        profile.openingSide = ["dr", "debit"].includes(side)
          ? "Debit"
          : "Credit";
      }
      row.profile = masterDetails(profile);
      row.warnings = Object.keys(profile)
        .filter((key) => key.startsWith("legacyUnmapped"))
        .map(
          (key) =>
            `${key.slice("legacyUnmapped".length)} is retained as a source reference; choose its supported value during master review.`,
        );
    } catch (cause) {
      row.error = (cause as Error).message;
    }
    return row;
  });
}
