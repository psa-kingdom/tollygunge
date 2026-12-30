import assert from "node:assert/strict";
import { test } from "node:test";
import { automaticTdsRules,starterTdsConfiguration,tdsStarterRules } from "../src/domain/ledger-tds-starters";
import { configurationInput } from "../src/domain/ledger-configuration";
test("starter packs remain disabled and save as dated drafts with canonical section references",()=>{
  const draft=starterTdsConfiguration();assert.equal(draft.enabled,false);assert.equal(draft.automaticEnabled,false);
  assert.doesNotThrow(()=>configurationInput("tds",draft,"2026-04-01"));assert.deepEqual(automaticTdsRules(draft),[]);
  assert.equal(tdsStarterRules.find(rule=>rule.id==='goods')?.noPanRateBps,500);
});
test("automatic rules need explicit CA or designated-reviewer sign-off and FY boundaries",()=>{
  const draft=starterTdsConfiguration();assert.throws(()=>configurationInput("tds",{...draft,enabled:true,automaticEnabled:true},"2026-04-01"),/sign-off/);
  const reviewed={...draft,enabled:true,automaticEnabled:true,caSignedBy:"Synthetic designated reviewer",caSignedOn:"2026-04-01",caSignoffReference:"Synthetic review record; not accounting sign-off"};
  assert.equal(automaticTdsRules(reviewed).length,7);assert.doesNotThrow(()=>configurationInput("tds",reviewed,"2026-04-01"));
  assert.throws(()=>automaticTdsRules({...reviewed,automaticYear:"2027-28"}),/2026–27/);
});
