import { strict as assert } from "node:assert";
import { test } from "node:test";
import { financeSetupAccountClass, financeSetupDraft, financeSetupReadiness, validateFinanceSetup } from "../src/domain/finance-setup";

test("blank repeaters support explicit zero/none declarations without inventing consent", () => {
  for (const section of ["opening","cost_centres","budgets","parties"] as const) {
    const declaration = section === "opening" ? {asOf:"2026-04-01",confirmedZero:true} : {confirmedNone:true};
    const normalized = financeSetupDraft(section,declaration);
    assert.doesNotThrow(()=>validateFinanceSetup(section,normalized));
    assert.throws(()=>validateFinanceSetup(section,financeSetupDraft(section,section==="opening"?{asOf:"2026-04-01"}:{})));
    assert.deepEqual(declaration,section==="opening"?{asOf:"2026-04-01",confirmedZero:true}:{confirmedNone:true});
  }
});

test("account mapping classes match posting policy including refund income reversal", () => {
  for(const key of ["membershipIncome","eventIncome","otherIncome","refund"]) assert.equal(financeSetupAccountClass("mapping",key),"income");
  assert.equal(financeSetupAccountClass("mapping","expense"),"expense");
  assert.equal(financeSetupAccountClass("mapping","settlement"),"asset");
  assert.equal(financeSetupAccountClass("banking","0-ledgerAccountId"),"asset");
  assert.equal(financeSetupAccountClass("opening","0-accountId"),undefined);
});

test("clearing optional IFSC is accepted while invalid nonblank IFSC remains rejected", () => {
  const value={accounts:[{name:"Reviewed bank",kind:"bank",ledgerAccountId:"123e4567-e89b-42d3-a456-426614174000",last4:"1234",ifsc:""}]};
  assert.doesNotThrow(()=>validateFinanceSetup("banking",financeSetupDraft("banking",value)));
  assert.equal(value.accounts[0].ifsc,"");
  assert.throws(()=>validateFinanceSetup("banking",financeSetupDraft("banking",{accounts:[{...value.accounts[0],ifsc:"invalid"}]})));
});

test("fresh finance setup is blocked until every section is independently approved", () => {
  const empty = financeSetupReadiness([]);
  assert.equal(empty.approved,0);
  assert.equal(empty.ready,false);
  assert.equal(empty.missing.length,12);
  const partial = financeSetupReadiness([{section:"fiscal",status:"approved"},{section:"tax",status:"submitted"}]);
  assert.equal(partial.approved,1);
  assert.equal(partial.ready,false);
});

test("opening balances require an explicit zero declaration or balanced minor-unit lines", () => {
  const account = "123e4567-e89b-42d3-a456-426614174000";
  assert.doesNotThrow(() => validateFinanceSetup("opening",{asOf:"2026-04-01",lines:[],confirmedZero:true}));
  assert.throws(() => validateFinanceSetup("opening",{asOf:"2026-04-01",lines:[]}));
  assert.throws(() => validateFinanceSetup("opening",{asOf:"2026-04-01",lines:[
    {accountId:account,debitPaise:10000,creditPaise:0},{accountId:account,debitPaise:0,creditPaise:9999}]}));
});

test("GST configuration keeps component rates and state identity related", () => {
  const base = {gstApplicable:true,tdsApplicable:false,gstin:"19ABCDE1234F1Z5",homeStateCode:"19",cgstRateBps:900,sgstRateBps:900,igstRateBps:1800};
  assert.doesNotThrow(() => validateFinanceSetup("tax",base));
  assert.throws(() => validateFinanceSetup("tax",{...base,igstRateBps:900}));
  assert.throws(() => validateFinanceSetup("tax",{...base,homeStateCode:"20"}));
  assert.doesNotThrow(() => validateFinanceSetup("tax",{gstApplicable:false,tdsApplicable:false}));
});

test("optional ledger-review policies preserve existing setup and reject malformed extensions", () => {
  const tax = {gstApplicable:false,tdsApplicable:false};
  const reporting = {layout:"association",showDraftPreview:true,defaultExport:"xlsx"};
  assert.doesNotThrow(() => validateFinanceSetup("tax", tax));
  assert.doesNotThrow(() => validateFinanceSetup("tax", {...tax,voucherGstRates:"0, 5, 12.50",withholdingPolicyNote:"Awaiting accountant policy"}));
  for (const voucherGstRates of ["-1","101","5.123","sample",[]]) assert.throws(() => validateFinanceSetup("tax", {...tax,voucherGstRates}));
  assert.doesNotThrow(() => validateFinanceSetup("reporting", reporting));
  assert.doesNotThrow(() => validateFinanceSetup("reporting", {...reporting,entityLabel:"Association",policies:[{name:"Recognition",detail:"Proposed treatment for independent review"}]}));
  assert.throws(() => validateFinanceSetup("reporting", {...reporting,policies:[{name:"Recognition",detail:""}]}));
  assert.deepEqual(tax,{gstApplicable:false,tdsApplicable:false});
  assert.deepEqual(reporting,{layout:"association",showDraftPreview:true,defaultExport:"xlsx"});
});
