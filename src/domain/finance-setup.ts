export const financeSetupSections = [
  { key: "fiscal", title: "Financial year & method", description: "Choose the year boundary and cash or accrual basis." },
  { key: "opening", title: "Opening balances", description: "Record a balanced opening position or explicitly confirm zero balances." },
  { key: "mapping", title: "Account mappings", description: "Connect operational income, expenses and settlement accounts to the ledger." },
  { key: "tax", title: "GST & TDS", description: "Declare applicability and rates; this does not certify statutory treatment." },
  { key: "banking", title: "Bank & cash", description: "Identify settlement and cash accounts without exposing full account numbers." },
  { key: "numbering", title: "Document numbering", description: "Choose prefixes and starting sequences for financial documents." },
  { key: "approvals", title: "Approval hierarchy", description: "Assign preparation, checking and posting roles and thresholds." },
  { key: "cost_centres", title: "Cost centres", description: "Identify event and department cost centres." },
  { key: "budgets", title: "Budgets", description: "Record planned income and spending or explicitly defer budgeting." },
  { key: "parties", title: "Suppliers & customers", description: "Set up the initial counterparty directory or confirm none yet." },
  { key: "categories", title: "Finance categories", description: "Classify association income and expenditure." },
  { key: "reporting", title: "Reporting preferences", description: "Select presentation defaults for draft preview reports." },
] as const;
export type FinanceSetupSection = (typeof financeSetupSections)[number]["key"];
export const isFinanceSetupSection = (value: unknown): value is FinanceSetupSection =>
  typeof value === "string" && financeSetupSections.some(item => item.key === value);

// Keep the picker and server reference checks on the same account-class policy.
export function financeSetupAccountClass(section: FinanceSetupSection, key: string): string | undefined {
  if (section === "banking") return "asset";
  if (section !== "mapping") return undefined;
  return key === "settlement" ? "asset" : key === "expense" ? "expense" : "income";
}

// Empty optional rows must still be represented for validation. Preserve missing
// declarations: an empty list alone never confirms zero balances or no parties.
export function financeSetupDraft(section: FinanceSetupSection, value: Record<string, unknown>) {
  const payload = { ...value };
  const listKeys: Partial<Record<FinanceSetupSection, string>> = { opening: "lines", cost_centres: "centres", budgets: "budgets", parties: "parties" };
  const listKey = listKeys[section];
  if (listKey && payload[listKey] === undefined) payload[listKey] = [];
  if (section === "banking" && Array.isArray(payload.accounts)) payload.accounts = payload.accounts.map(raw => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
    const account = { ...raw } as Record<string, unknown>;
    if (account.ifsc === "") delete account.ifsc;
    return account;
  });
  return payload;
}

function fail(message: string): never { throw new Error(message); }
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail("Enter the section details.");
  return value as Record<string, unknown>;
}
function string(value: unknown, label: string, max = 160) {
  if (typeof value !== "string" || !value.trim() || value.length > max) fail(`Enter ${label}.`);
  return value.trim();
}
function integer(value: unknown, label: string, min = 0, max = 9_000_000_000_000) {
  if (!Number.isSafeInteger(value) || Number(value) < min || Number(value) > max) fail(`Enter a valid ${label}.`);
  return Number(value);
}
function bool(value: unknown, label: string) {
  if (typeof value !== "boolean") fail(`Choose ${label}.`);
  return value;
}
function list(value: unknown, label: string, max = 100) {
  if (!Array.isArray(value) || value.length > max) fail(`Enter ${label} (up to ${max}).`);
  return value;
}
function isoDate(value: unknown, label: string) {
  const date = string(value,label,10);
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0,10) !== date) fail(`Use YYYY-MM-DD for ${label}.`);
  return date;
}
function uuid(value: unknown, label: string) {
  const id = string(value,label,36);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) fail(`Choose ${label}.`);
  return id;
}
function labels(value: unknown, label: string) {
  const entries = list(value,label,50);
  entries.forEach((entry,index) => string(entry,`${label} ${index+1}`,80));
  if (!entries.length || new Set(entries.map(entry => String(entry).toLowerCase())).size !== entries.length) fail(`Enter distinct ${label}.`);
}
export function validateFinanceSetup(section: FinanceSetupSection, value: unknown) {
  const payload = record(value);
  switch (section) {
    case "fiscal": {
      integer(payload.yearStartMonth,"financial year starting month",1,12);
      if (!(["cash","accrual"] as unknown[]).includes(payload.method)) fail("Choose cash or accrual accounting.");
      if (payload.currency !== "INR" || payload.timezone !== "Asia/Kolkata") fail("Use INR and Asia/Kolkata for this association.");
      break;
    }
    case "opening": {
      isoDate(payload.asOf,"opening balance date");
      const entries = list(payload.lines,"opening balance lines",200);
      if (!entries.length) { if (payload.confirmedZero !== true) fail("Confirm zero opening balances or enter balanced lines."); break; }
      let debit = BigInt(0), credit = BigInt(0);
      entries.forEach(raw => { const line = record(raw); uuid(line.accountId,"opening account");
        const dr = integer(line.debitPaise,"opening debit"), cr = integer(line.creditPaise,"opening credit");
        if ((dr > 0) === (cr > 0)) fail("Each opening line must be a debit or credit.");
        debit += BigInt(dr); credit += BigInt(cr);
      });
      if (debit !== credit || debit <= BigInt(0)) fail("Opening debits and credits must balance.");
      break;
    }
    case "mapping": {
      for (const key of ["membershipIncome","eventIncome","otherIncome","expense","refund","settlement"])
        uuid(payload[key],`${key} ledger account`);
      break;
    }
    case "tax": {
      if (payload.voucherGstRates !== undefined) {
        if (typeof payload.voucherGstRates !== "string" || payload.voucherGstRates.length > 500) fail("Enter comma-separated GST rates as percentages.");
        for (const rate of (payload.voucherGstRates as string).split(",").filter(rate => rate.trim()))
          if (!/^\d+(?:\.\d{1,2})?$/.test(rate.trim()) || Number(rate) > 100) fail("Voucher GST rates must be percentages from 0 to 100 with up to two decimals.");
      }
      if (payload.withholdingPolicyNote !== undefined && (typeof payload.withholdingPolicyNote !== "string" || payload.withholdingPolicyNote.length > 1000)) fail("Use a withholding policy note up to 1000 characters.");
      const gst = bool(payload.gstApplicable,"GST applicability");
      const tds = bool(payload.tdsApplicable,"TDS applicability");
      if (gst) {
        const gstin = string(payload.gstin,"GSTIN",15);
        if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(gstin)) fail("Enter a 15-character GSTIN.");
        const state = string(payload.homeStateCode,"home state code",2);
        if (!/^\d{2}$/.test(state) || gstin.slice(0,2) !== state) fail("GSTIN and home state code must agree.");
        const cgst = integer(payload.cgstRateBps,"CGST rate",0,10000);
        const sgst = integer(payload.sgstRateBps,"SGST rate",0,10000);
        const igst = integer(payload.igstRateBps,"IGST rate",0,10000);
        if (cgst !== sgst || cgst + sgst !== igst) fail("CGST and SGST must match; IGST must equal their sum.");
      }
      if (tds) integer(payload.tdsRateBps,"TDS rate",0,10000);
      break;
    }
    case "banking": {
      const accounts = list(payload.accounts,"bank and cash accounts",30);
      if (!accounts.length) fail("Add at least one cash or bank account.");
      accounts.forEach(raw => { const item = record(raw); string(item.name,"account label",100);
        if (item.kind !== "bank" && item.kind !== "cash") fail("Choose bank or cash account type.");
        uuid(item.ledgerAccountId,"linked ledger account");
        if (item.kind === "bank") {
          const last4 = string(item.last4,"last four account digits",4);
          if (!/^\d{4}$/.test(last4)) fail("Use the last four account digits only.");
          if (item.ifsc !== undefined && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(string(item.ifsc,"IFSC",11))) fail("Enter a valid IFSC.");
        }
      });
      break;
    }
    case "numbering": {
      for (const key of ["invoicePrefix","billPrefix","receiptPrefix","voucherPrefix"])
        if (!/^[A-Z0-9-]{2,16}$/.test(string(payload[key],key,16))) fail(`Use 2–16 uppercase letters, numbers or dashes for ${key}.`);
      integer(payload.startNumber,"starting document number",1,1_000_000_000);
      break;
    }
    case "approvals": {
      for (const key of ["prepareRoles","reviewRoles","postRoles"]) {
        const values = list(payload[key],key,8);
        if (!values.length || values.some(role => !["administrator","super_administrator","finance_operator","finance_approver"].includes(String(role)))) fail(`Choose valid ${key}.`);
      }
      integer(payload.thresholdPaise,"approval threshold",0);
      break;
    }
    case "cost_centres": {
      const centres = list(payload.centres,"cost centres",100);
      if (!centres.length && payload.confirmedNone !== true) fail("Add cost centres or confirm none yet.");
      centres.forEach(raw => { const item = record(raw); string(item.code,"cost centre code",32); string(item.name,"cost centre name",120);
        if (item.kind !== "event" && item.kind !== "department") fail("Choose event or department cost centre."); });
      break;
    }
    case "budgets": {
      const budgets = list(payload.budgets,"budgets",100);
      if (!budgets.length && payload.confirmedNone !== true) fail("Add budgets or confirm none yet.");
      budgets.forEach(raw => { const item = record(raw); string(item.code,"budget code",32); integer(item.incomePaise,"planned income"); integer(item.expensePaise,"planned expenditure"); });
      break;
    }
    case "parties": {
      const parties = list(payload.parties,"suppliers and customers",200);
      if (!parties.length && payload.confirmedNone !== true) fail("Add parties or confirm none yet.");
      parties.forEach(raw => { const item = record(raw); string(item.name,"party name",160); if (item.kind !== "supplier" && item.kind !== "customer") fail("Choose supplier or customer."); });
      break;
    }
    case "categories": {
      labels(payload.income,"income categories"); labels(payload.expense,"expense categories");
      break;
    }
    case "reporting": {
      if (payload.entityLabel !== undefined && (typeof payload.entityLabel !== "string" || payload.entityLabel.length > 160)) fail("Use an entity/reporting label up to 160 characters.");
      if (payload.policies !== undefined) list(payload.policies, "custom accounting policies", 100).forEach(raw => {
        const policy = record(raw); string(policy.name, "policy name", 120); string(policy.detail, "reviewed policy / source", 2000);
      });
      if (payload.layout !== "association" && payload.layout !== "commercial") fail("Choose a reporting layout.");
      bool(payload.showDraftPreview,"draft preview preference");
      if (payload.defaultExport !== "pdf" && payload.defaultExport !== "xlsx") fail("Choose PDF or Excel as the default export.");
      break;
    }
  }
}

export function financeSetupReadiness(rows: readonly { section: string; status: string }[]) {
  const approved = financeSetupSections.filter(item => rows.some(row => row.section === item.key && row.status === "approved"));
  return { approved: approved.length, required: financeSetupSections.length,
    ready: approved.length === financeSetupSections.length,
    missing: financeSetupSections.filter(item => !approved.includes(item)).map(item => item.key) };
}
