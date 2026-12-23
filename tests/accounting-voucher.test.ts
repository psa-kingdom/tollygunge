import test from "node:test";
import assert from "node:assert/strict";
import { calculateVoucher, rupeesToPaise, percentageToBps, voucherTaxReviewError, type VoucherInput } from "../src/domain/accounting-voucher";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const base: VoucherInput = { kind: "expense", counterAccountId: id(1), reference: "INV-1", taxMode: "none", inclusive: false, recoverable: true, taxAccountIds: [], withholdingPaise: 0, withholdingAccountId: "", withholdingNote: "", rounding: "none", roundingAccountId: id(9), documentIds: [], items: [{ accountId: id(2), description: "Synthetic service", amountPaise: 10000, rateBps: 0 }] };
function balanced(result: ReturnType<typeof calculateVoucher>) {
  assert.equal(result.lines.reduce((sum, line) => sum + BigInt(line.debitPaise), BigInt(0)), result.lines.reduce((sum, line) => sum + BigInt(line.creditPaise), BigInt(0)));
}
test("multi-line expense separates GST components, confirmed withholding and net payable", () => {
  const result = calculateVoucher({ ...base, taxMode: "split", taxAccountIds: [id(3), id(4)], withholdingPaise: 1000, withholdingAccountId: id(5), withholdingNote: "Confirmed deduction", items: [{ ...base.items[0], rateBps: 1800 }, { ...base.items[0], accountId: id(6), amountPaise: 20000, rateBps: 500 }] });
  assert.equal(result.basePaise, 30000); assert.equal(result.taxPaise, 2800); assert.equal(result.totalPaise, 32800); assert.equal(result.netPaise, 31800);
  assert.deepEqual(result.lines.filter(line => [id(3), id(4)].includes(line.accountId)).map(line => line.debitPaise), [1400, 1400]); balanced(result);
});
test("inclusive GST residuals are explicit and require a rounding ledger", () => {
  const voucher = { ...base, inclusive: true, taxMode: "split", taxAccountIds: [id(3), id(4)], items: [{ ...base.items[0], amountPaise: 111, rateBps: 1800 }] };
  const result = calculateVoucher(voucher);
  assert.equal(result.totalPaise, 111); assert.equal(result.basePaise, 94); assert.equal(result.taxPaise, 16); assert.equal(result.roundingPaise, 1); balanced(result);
  assert.throws(() => calculateVoucher({ ...voucher, roundingAccountId: "" }), /rounding account/);
});
test("income withholding is a receivable and nonclaimable expense tax stays in cost", () => {
  const income = calculateVoucher({ ...base, kind: "income", inclusive: true, taxMode: "igst", taxAccountIds: [id(3)], withholdingPaise: 1000, withholdingAccountId: id(5), withholdingNote: "Customer advice", items: [{ ...base.items[0], amountPaise: 11800, rateBps: 1800 }] });
  assert.equal(income.basePaise, 10000); assert.equal(income.netPaise, 10800); assert.equal(income.lines.find(line => line.accountId === id(5))?.debitPaise, 1000); balanced(income);
  const expense = calculateVoucher({ ...base, taxMode: "igst", recoverable: false, items: [{ ...base.items[0], rateBps: 1800 }] });
  assert.equal(expense.lines.length, 2); assert.equal(expense.lines[0].debitPaise, 11800); balanced(expense);
});
test("integer-paise calculations balance across modes, rounding and small residuals", () => {
  for (const kind of ["expense", "income"] as const) for (const taxMode of ["none", "split", "igst"] as const) for (const inclusive of [false, true]) for (const rounding of ["none", "nearest", "up", "down"] as const) for (const amountPaise of [101, 111, 149, 151, 10001, 9999999]) {
    const result = calculateVoucher({ ...base, kind, taxMode, inclusive, rounding, taxAccountIds: taxMode === "none" ? [] : taxMode === "split" ? [id(3), id(4)] : [id(3)], items: [{ ...base.items[0], amountPaise, rateBps: taxMode === "none" ? 0 : 1800 }] });
    balanced(result); assert.equal(result.totalPaise, result.basePaise + result.taxPaise + result.roundingPaise);
  }
});
test("validation rejects malformed, unsafe, negative, duplicate-component and unsupported input", () => {
  assert.equal(rupeesToPaise("123.45"), 12345);
  assert.equal(percentageToBps("18.25"), 1825);
  assert.throws(() => percentageToBps("18.255"));
  for (const amount of ["-1", "1.234", "1e3", "", "99999999999999999999"]) assert.throws(() => rupeesToPaise(amount));
  assert.throws(() => calculateVoucher({ ...base, items: [] }));
  assert.throws(() => calculateVoucher({ ...base, items: [{ ...base.items[0], rateBps: 1800 }] }));
  assert.throws(() => calculateVoucher({ ...base, withholdingPaise: 1, withholdingAccountId: id(5) }), /basis/);
  assert.throws(() => calculateVoucher({ ...base, taxMode: "split", taxAccountIds: [id(3), id(3)], items: [{ ...base.items[0], rateBps: 1800 }] }), /distinct/);
});
test("taxed proposals cannot bypass missing, changed or incompatible approved policies", () => {
  const input = { ...base, taxMode: "igst" as const, items: [{ ...base.items[0], rateBps: 1800 }] };
  const policy = { status: "approved", version: 4, approved_payload: { gstApplicable: true, igstRateBps: 1200, voucherGstRates: "5, 18", tdsApplicable: false } };
  assert.match(voucherTaxReviewError(input, null, undefined), /configuration/);
  assert.match(voucherTaxReviewError(input, 3, policy), /Refresh/);
  assert.equal(voucherTaxReviewError(input, 4, policy), "");
  assert.equal(voucherTaxReviewError(input, 3, policy, "post"), "");
  assert.match(voucherTaxReviewError(input, 3, { ...policy, status: "draft" }, "post"), /configuration/);
  assert.match(voucherTaxReviewError({ ...input, items: [{ ...base.items[0], rateBps: 2800 }] }, 4, policy), /rate/);
  assert.match(voucherTaxReviewError({ ...input, withholdingPaise: 100 }, 4, policy), /withholding/);
  assert.equal(voucherTaxReviewError(base, null, undefined), "");
});
