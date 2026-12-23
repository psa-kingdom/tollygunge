import { record, text, uuid } from "./operations";

export type VoucherItem = { accountId: string; description: string; amountPaise: number; rateBps: number };
export type VoucherInput = {
  kind: "expense" | "income"; counterAccountId: string; reference: string;
  taxMode: "none" | "split" | "igst"; inclusive: boolean; recoverable: boolean;
  taxAccountIds: string[]; withholdingPaise: number; withholdingAccountId: string;
  withholdingNote: string; rounding: "none" | "nearest" | "up" | "down"; roundingAccountId: string;
  items: VoucherItem[]; documentIds: string[];
};
export type VoucherLine = { accountId: string; debitPaise: number; creditPaise: number; memo: string };
const MAX = 9_000_000_000_000;
function amount(value: unknown, label: string, zero = false): number {
  if (!Number.isSafeInteger(value) || Number(value) < (zero ? 0 : 1) || Number(value) > MAX) throw Error(`Enter a valid ${label} in paise.`);
  return Number(value);
}
const rounded = (numerator: bigint, denominator: bigint) => Number((numerator + denominator / BigInt(2)) / denominator);
export function rupeesToPaise(value: string, zero = false): number {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value.trim())) throw Error("Use rupees with up to two decimal places.");
  const [whole, decimals = ""] = value.trim().split(".");
  return amount(Number(BigInt(whole) * BigInt(100) + BigInt(decimals.padEnd(2, "0"))), "amount", zero);
}
export function percentageToBps(value: string): number {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value.trim()) || Number(value) > 100) throw Error("Use a percentage from 0–100 with up to two decimal places.");
  return rupeesToPaise(value, true);
}
export function voucherInput(raw: unknown): VoucherInput {
  const v = record(raw);
  if (v.kind !== "expense" && v.kind !== "income") throw Error("Choose expense or income.");
  if (!["none", "split", "igst"].includes(String(v.taxMode))) throw Error("Choose a GST treatment.");
  if (typeof v.inclusive !== "boolean" || typeof v.recoverable !== "boolean") throw Error("Choose amount and tax-credit treatment.");
  if (!["none", "nearest", "up", "down"].includes(String(v.rounding))) throw Error("Choose a rounding method.");
  if (!Array.isArray(v.items) || !v.items.length || v.items.length > 25) throw Error("Add 1–25 voucher items.");
  const items = v.items.map(raw => {
    const item = record(raw);
    const rate = amount(item.rateBps, "GST rate", true);
    if (rate > 10000 || v.taxMode === "none" && rate !== 0) throw Error("Use a GST rate from 0–100%, or zero for non-GST.");
    return { accountId: uuid(item.accountId), description: text(item.description, "Item description", 300, 1), amountPaise: amount(item.amountPaise, "item amount"), rateBps: rate };
  });
  const ids = (value: unknown, label: string, max: number) => {
    if (!Array.isArray(value) || value.length > max) throw Error(`Choose valid ${label}.`);
    return [...new Set(value.map(uuid))];
  };
  const taxAccountIds = ids(v.taxAccountIds ?? [], "tax accounts", 2);
  const withholdingPaise = amount(v.withholdingPaise ?? 0, "withholding", true);
  if (withholdingPaise && !String(v.withholdingNote ?? "").trim()) throw Error("Record the confirmed withholding basis or reference.");
  return { kind: v.kind, counterAccountId: uuid(v.counterAccountId), reference: text(v.reference ?? "", "Reference", 120),
    taxMode: v.taxMode as VoucherInput["taxMode"], inclusive: v.inclusive, recoverable: v.recoverable,
    taxAccountIds, withholdingPaise, withholdingAccountId: withholdingPaise ? uuid(v.withholdingAccountId) : "",
    withholdingNote: text(v.withholdingNote ?? "", "Withholding basis", 300), rounding: v.rounding as VoucherInput["rounding"],
    roundingAccountId: v.roundingAccountId ? uuid(v.roundingAccountId) : "", items, documentIds: ids(v.documentIds ?? [], "supporting documents", 10) };
}

/** Integer-paise preview; no statutory rates, thresholds or applicability are inferred. */
export function calculateVoucher(raw: unknown) {
  const input = voucherInput(raw), expense = input.kind === "expense";
  const rows = input.items.map(item => {
    const base = input.inclusive ? rounded(BigInt(item.amountPaise) * BigInt(10000), BigInt(10000 + item.rateBps)) : item.amountPaise;
    const component = input.taxMode === "none" ? 0 : rounded(BigInt(base) * BigInt(item.rateBps), BigInt(input.taxMode === "split" ? 20000 : 10000));
    const tax = component * (input.taxMode === "split" ? 2 : 1);
    return { ...item, basePaise: base, componentPaise: component, taxPaise: tax,
      grossPaise: input.inclusive ? item.amountPaise : base + tax };
  });
  const sum = (key: "basePaise" | "taxPaise" | "grossPaise" | "componentPaise") => {
    const total = rows.reduce((n, row) => n + BigInt(row[key]), BigInt(0));
    if (total > BigInt(MAX)) throw Error("Voucher total exceeds the supported range.");
    return Number(total);
  };
  const basePaise = sum("basePaise"), taxPaise = sum("taxPaise"), grossPaise = sum("grossPaise");
  const totalPaise = input.rounding === "none" ? grossPaise : (input.rounding === "up" ? Math.ceil : input.rounding === "down" ? Math.floor : Math.round)(grossPaise / 100) * 100;
  if (totalPaise < 1 || totalPaise > MAX || input.withholdingPaise >= totalPaise) throw Error("Voucher total must be positive and exceed withholding.");
  const roundingPaise = totalPaise - basePaise - taxPaise;
  if (roundingPaise && !input.roundingAccountId) throw Error("Select a rounding account for the displayed adjustment.");
  const separateTax = !expense || input.recoverable;
  if (taxPaise && separateTax && input.taxAccountIds.length !== (input.taxMode === "split" ? 2 : 1)) throw Error("Select a distinct ledger for each GST component.");
  const lines: VoucherLine[] = [];
  const add = (accountId: string, value: number, debit: boolean, memo: string) => {
    if (value) lines.push({ accountId, debitPaise: debit ? value : 0, creditPaise: debit ? 0 : value, memo });
  };
  for (const row of rows) add(row.accountId, row.basePaise + (expense && !input.recoverable ? row.taxPaise : 0), expense, row.description);
  if (taxPaise && separateTax) input.taxAccountIds.forEach((id, index) => add(id, sum("componentPaise"), expense, input.taxMode === "split" ? index ? "SGST / UTGST" : "CGST" : "IGST"));
  if (roundingPaise) add(input.roundingAccountId, Math.abs(roundingPaise), roundingPaise > 0 ? expense : !expense, "Invoice / selected rounding adjustment");
  add(input.withholdingAccountId, input.withholdingPaise, !expense, input.withholdingNote);
  add(input.counterAccountId, totalPaise - input.withholdingPaise, !expense, input.reference || "Counterparty / settlement");
  const debit = lines.reduce((n, line) => n + BigInt(line.debitPaise), BigInt(0));
  const credit = lines.reduce((n, line) => n + BigInt(line.creditPaise), BigInt(0));
  if (debit !== credit || debit <= BigInt(0)) throw Error("The voucher does not balance.");
  return { input, rows, lines, basePaise, taxPaise, grossPaise, roundingPaise, totalPaise, netPaise: totalPaise - input.withholdingPaise };
}

export function voucherTaxReviewError(input: VoucherInput, preparedVersion: number | null, policy: { status: string; version: number; approved_payload: Record<string, unknown> | null } | undefined, phase: "approve" | "post" = "approve") {
  if (input.taxMode === "none" && !input.withholdingPaise) return "";
  if (!policy || policy.status !== "approved" || !policy.approved_payload) return "Review tax configuration before approving a taxed voucher.";
  if (phase === "approve" && preparedVersion !== policy.version) return "Refresh and save the voucher preview against the current approved tax configuration before review.";
  const settings = policy.approved_payload;
  if (input.taxMode !== "none") {
    if (settings.gstApplicable !== true) return "Approved configuration does not enable GST.";
    const rates = [Number(settings.igstRateBps), ...String(settings.voucherGstRates ?? "").split(",").filter(rate => rate.trim()).map(rate => Math.round(Number(rate.trim()) * 100))];
    if (input.items.some(item => item.rateBps > 0 && !rates.includes(item.rateBps))) return "A voucher GST rate is not in the approved tax configuration.";
  }
  if (input.withholdingPaise && settings.tdsApplicable !== true) return "Approved configuration does not enable withholding.";
  return "";
}
