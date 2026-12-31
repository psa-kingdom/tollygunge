import { ledgerDate } from "./ledger-system";
import { rupeesToPaise } from "./accounting-voucher";
type Field = {
  key: string;
  label: string;
  type?: "text" | "number" | "date" | "textarea";
  options?: string[];
};
type Group = { name: string; flag?: string; fields: Field[] };
export const masterProfileGroups: Group[] = [
  {
    name: "Opening balance proposal",
    fields: [
      {
        key: "openingBalance",
        label: "Proposed opening balance INR",
        type: "number",
      },
      {
        key: "openingSide",
        label: "Proposed opening side",
        options: ["Debit", "Credit"],
      },
    ],
  },
  {
    name: "Reporting classification",
    fields: [
      { key: "subGroup", label: "Sub-group" },
      { key: "subClassification", label: "Sub-classification" },
      { key: "statementHead", label: "Financial statement / schedule head" },
      { key: "statementNote", label: "Statement note reference" },
      {
        key: "currentNonCurrent",
        label: "Current / non-current",
        options: ["Not applicable", "Current", "Non-current"],
      },
    ],
  },
  {
    name: "Party and credit details",
    fields: [
      { key: "legalName", label: "Registered legal name" },
      { key: "tradeName", label: "Trade name" },
      { key: "tan", label: "TAN" },
      { key: "billingAddress", label: "Billing address", type: "textarea" },
      { key: "shippingAddress", label: "Shipping address", type: "textarea" },
      { key: "creditLimit", label: "Credit limit INR", type: "number" },
      {
        key: "paymentTerms",
        label: "Payment terms",
        options: [
          "Immediate",
          "Net 15 days",
          "Net 30 days",
          "Net 45 days",
          "Net 60 days",
        ],
      },
      {
        key: "dueStatus",
        label: "Receivable/payable assessment",
        options: [
          "Undisputed, considered good",
          "Undisputed, considered doubtful",
          "Disputed, considered good",
          "Disputed, considered doubtful",
        ],
      },
      { key: "openingDue", label: "Opening due date", type: "date" },
    ],
  },
  {
    name: "Bank reference details",
    fields: [
      { key: "bankName", label: "Bank name" },
      { key: "bankAccount", label: "Bank account / IBAN" },
      { key: "bankIfsc", label: "IFSC / branch code" },
      { key: "bankBranch", label: "Branch and city" },
      {
        key: "bankType",
        label: "Bank account type",
        options: ["Current", "Savings", "Cash credit", "Overdraft", "Other"],
      },
    ],
  },
  {
    name: "Employee reference details",
    fields: [
      { key: "employeeCode", label: "Employee code" },
      { key: "employeeDesignation", label: "Designation" },
      { key: "employeeDepartment", label: "Department" },
      { key: "employeeUan", label: "UAN" },
      { key: "employeeEsi", label: "ESI number" },
      { key: "employeePan", label: "Employee PAN" },
    ],
  },
  {
    name: "GST reference details",
    flag: "gstApplicable",
    fields: [
      {
        key: "gstRegistrationType",
        label: "GST registration type",
        options: [
          "Regular",
          "Composition",
          "Unregistered / consumer",
          "SEZ",
          "Overseas",
          "UIN / government",
        ],
      },
      { key: "gstState", label: "GST state / place of supply" },
      { key: "gstGoods", label: "Supply type", options: ["Goods", "Services"] },
      {
        key: "gstTaxability",
        label: "Taxability",
        options: ["Taxable", "Nil rated", "Exempt", "Zero rated", "Non-GST"],
      },
      { key: "hsnSac", label: "HSN / SAC" },
      {
        key: "defaultGstRate",
        label: "Reference GST percentage",
        type: "number",
      },
      {
        key: "gstItc",
        label: "Input tax credit assessment",
        options: ["Eligible, subject to review", "Blocked / not claimed"],
      },
      {
        key: "gstRcm",
        label: "Reverse-charge assessment",
        options: ["Not applicable", "Applicable; prepare reviewed tax journal"],
      },
      {
        key: "gstComponent",
        label: "Tax component ledger",
        options: ["CGST", "SGST / UTGST", "IGST", "Compensation cess"],
      },
      {
        key: "gstLedgerType",
        label: "GST ledger purpose",
        options: [
          "Output tax",
          "Input tax credit",
          "Reverse-charge payable",
          "Electronic cash",
          "TDS / TCS under GST",
        ],
      },
    ],
  },
  {
    name: "TDS reference details",
    flag: "tdsApplicable",
    fields: [
      { key: "tdsSection", label: "Primary TDS section reference" },
      { key: "tdsLegacySection", label: "Previous TDS section / label" },
      { key: "tdsNature", label: "Withholding nature" },
      {
        key: "tdsResidency",
        label: "Reviewed payee residency",
        options: ["Resident", "Non-resident"],
      },
      {
        key: "tdsIdentityReference",
        label: "Canonical identity reference (if no PAN)",
      },
      {
        key: "tdsDeductee",
        label: "Deductee category",
        options: [
          "Company",
          "Firm / LLP",
          "Individual / HUF",
          "Trust / society / other",
        ],
      },
      {
        key: "tdsPanAvailable",
        label: "PAN available",
        options: ["Yes", "No"],
      },
      {
        key: "tdsRate",
        label: "Confirmed reference TDS percentage",
        type: "number",
      },
      {
        key: "tdsSingle",
        label: "Reference bill threshold INR",
        type: "number",
      },
      {
        key: "tdsThreshold",
        label: "Reference period threshold INR",
        type: "number",
      },
      { key: "ldcNumber", label: "Lower-deduction certificate number" },
      { key: "ldcFrom", label: "Certificate valid from", type: "date" },
      { key: "ldcRate", label: "Certificate reviewed rate %", type: "number" },
      {
        key: "ldcLimit",
        label: "Certificate covered base INR",
        type: "number",
      },
      { key: "ldcTan", label: "Certificate deductor TAN" },
      { key: "ldcSection", label: "Certificate covered rule / section" },
      {
        key: "ldcSource",
        label: "Certificate verification reference",
        type: "textarea",
      },
      { key: "ldcValid", label: "Certificate valid through", type: "date" },
      {
        key: "deducteeLedgerType",
        label: "Withholding liability purpose",
        options: ["Company deductees", "Non-company deductees", "Both"],
      },
    ],
  },
  {
    name: "TCS reference details",
    flag: "tcsApplicable",
    fields: [
      { key: "tcsNature", label: "Collection nature" },
      {
        key: "tcsRate",
        label: "Confirmed reference TCS percentage",
        type: "number",
      },
      {
        key: "tcsThreshold",
        label: "Reference collection threshold INR",
        type: "number",
      },
    ],
  },
  {
    name: "MSME reference details",
    flag: "msmeApplicable",
    fields: [
      { key: "udyamNumber", label: "Udyam number" },
      {
        key: "msmeType",
        label: "MSME category",
        options: ["Micro", "Small", "Medium"],
      },
      {
        key: "msmeActivity",
        label: "MSME activity",
        options: ["Manufacturing", "Services", "Trading"],
      },
      { key: "msmeDays", label: "Agreed credit days", type: "number" },
    ],
  },
  {
    name: "Payroll / statutory reference details",
    flag: "payrollApplicable",
    fields: [
      {
        key: "statutoryType",
        label: "Statutory ledger purpose",
        options: ["Provident Fund", "ESI", "Professional tax", "Other"],
      },
      { key: "establishmentCode", label: "Establishment code" },
      {
        key: "statutoryRate",
        label: "Confirmed reference percentage",
        type: "number",
      },
      {
        key: "pfSide",
        label: "PF contribution side",
        options: ["Employer", "Employee", "Both"],
      },
      { key: "pfRate", label: "Confirmed PF percentage", type: "number" },
      { key: "esiRate", label: "Confirmed ESI percentage", type: "number" },
      {
        key: "professionalTax",
        label: "Professional tax applicable",
        options: ["No", "Yes"],
      },
      {
        key: "gratuityPart",
        label: "Gratuity applicable",
        options: ["No", "Yes"],
      },
    ],
  },
  {
    name: "Asset and depreciation reference details",
    flag: "depreciationApplicable",
    fields: [
      { key: "depreciationBlock", label: "Reviewed depreciation block" },
      {
        key: "depreciationMethod",
        label: "Depreciation method",
        options: ["Straight line", "Written-down value", "Other"],
      },
      {
        key: "usefulLife",
        label: "Reviewed useful life in years",
        type: "number",
      },
    ],
  },
  {
    name: "Income tax reference details",
    fields: [
      {
        key: "incomeTaxType",
        label: "Income tax ledger purpose",
        options: [
          "Advance tax",
          "Self-assessment",
          "Regular assessment",
          "Refund due",
          "Provision for tax",
          "Other",
        ],
      },
      { key: "assessmentYear", label: "Assessment year" },
    ],
  },
];
export const masterProfileFields = masterProfileGroups.flatMap(
  (group) => group.fields,
);
export function masterDetails(raw: unknown): Record<string, string> {
  if (
    !raw ||
    typeof raw !== "object" ||
    Array.isArray(raw) ||
    JSON.stringify(raw).length > 20000
  )
    throw Error("Enter master reference details under 20 KB.");
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (
      !/^[a-zA-Z][a-zA-Z0-9]{0,59}$/.test(key) ||
      typeof value !== "string" ||
      value.length > 1000
    )
      throw Error("Use text reference fields of up to 1,000 characters.");
    const field = masterProfileFields.find((f) => f.key === key),
      v = value.trim();
    if (
      masterProfileGroups.some((group) => group.flag === key) &&
      v &&
      !["true", "false"].includes(v)
    )
      throw Error("Choose whether this master reference section applies.");
    if (v && field?.type === "date") ledgerDate(v);
    if (
      v &&
      field?.type === "number" &&
      (!/^\d+(?:\.\d{1,2})?$/.test(v) || !Number.isFinite(Number(v)))
    )
      throw Error("Enter a non-negative number for " + field.label + ".");
    if (v && field?.options && !field.options.includes(v))
      throw Error("Choose a valid " + field.label + ".");
    result[key] = v;
  }
  if (result.openingBalance) rupeesToPaise(result.openingBalance, true);
  if (
    result.openingBalance &&
    Number(result.openingBalance) > 0 &&
    !["Debit", "Credit"].includes(result.openingSide)
  )
    throw Error(
      "Choose Debit or Credit for the proposed opening balance. Saving a master does not post this amount.",
    );
  return result;
}
