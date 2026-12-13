import assert from "node:assert/strict";
import test from "node:test";
import { validateFinanceDocument } from "../src/domain/finance-documents";

const base = {kind:"bill",documentDate:"2026-12-13",partyId:"123e4567-e89b-42d3-a456-426614174000",
  narration:"Professional services",amountPaise:25000,taxPaise:0};
test("finance document validation accepts a bounded draft bill",() => {
  const result=validateFinanceDocument(base);
  assert.equal(result.amountPaise,25000);
  assert.equal(result.partyId,base.partyId);
});
test("finance document validation rejects bad totals, dates and missing counterparties",() => {
  assert.throws(() => validateFinanceDocument({...base,taxPaise:25001}),/amount/);
  assert.throws(() => validateFinanceDocument({...base,documentDate:"2026-02-30"}),/dates/);
  assert.throws(() => validateFinanceDocument({...base,partyId:""}),/supplier or customer/);
});
test("contra transfers do not require a counterparty",() => {
  assert.equal(validateFinanceDocument({...base,kind:"contra",partyId:""}).partyId,null);
});
