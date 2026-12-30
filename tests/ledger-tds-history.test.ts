import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseTdsHistory,
  tdsHistoryColumns,
  tdsPayeeKey,
  validateTdsHistoryFacts,
} from "../src/domain/ledger-tds-history";
test("both original 13-column history and exact-numerator correction templates remain compatible",()=>{
 const values=["2026-05-01","AAAA00000A","CCCCC0000C","","contractor","credit-1","invoice-1","credit","1000","1000","2","20","Reviewed original source"];
 assert.equal(parseTdsHistory([tdsHistoryColumns.slice(0,13),values]).valid,true);
 const correction=[...values];correction[5]="REVERSAL:REVIEWED";correction[7]="credit-reversal";correction[8]="-1000";correction[9]="0";correction[10]="0";correction[11]="0";correction.push("-20000000");
 const result=parseTdsHistory([tdsHistoryColumns,correction]);assert.equal(result.valid,true,JSON.stringify(result.errors));assert.equal(result.rows[0].basePaise,-100000);assert.equal(result.rows[0].taxTargetNumerator,"-20000000");
});
test("historical deductions remain exact facts and payee aliases share canonical PAN", () => {
  const parsed = parseTdsHistory([
    tdsHistoryColumns,
    [
      "2026-05-01",
      "AAAA00000A",
      "ccccc0000c",
      "",
      "contractor",
      "source-1",
      "invoice-1",
      "advance",
      "1000",
      "1000",
      "2",
      "12.34",
      "Synthetic reviewed source",
    ],
  ]);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.rows[0].deductedPaise, 1234);
  assert.equal(parsed.rows[0].taxTargetNumerator, "20000000");
  assert.equal(parsed.rows[0].payeeKey, "PAN:CCCCC0000C");
  assert.equal(parsed.rows[0].economicKey, "INVOICE-1");
  assert.equal(tdsPayeeKey(" ccccc0000c "), tdsPayeeKey("CCCCC0000C"));
  assert.throws(
    () => validateTdsHistoryFacts(parsed.rows, "2026-05-01", "BBBB00000B"),
    /another TAN/,
  );
});
test("history does not accept formulas, incomplete bases, duplicate events or an implicit no-PAN identity", () => {
  const row = [
    "2026-05-01",
    "AAAA00000A",
    "CCCCC0000C",
    "",
    "contractor",
    "source-1",
    "invoice-1",
    "credit",
    "1000",
    "1000",
    "2",
    "0",
    "Synthetic source",
  ];
  const parsed = parseTdsHistory([tdsHistoryColumns, row]);
  assert.throws(
    () =>
      validateTdsHistoryFacts(
        [...parsed.rows, ...parsed.rows],
        "2026-05-01",
        "AAAA00000A",
      ),
    /Duplicate/,
  );
  const invalid = [...row];
  invalid[9] = "";
  assert.equal(parseTdsHistory([tdsHistoryColumns, invalid]).valid, false);
  assert.throws(() => tdsPayeeKey("", ""), /stable/);
  const cells = [tdsHistoryColumns, row] as Parameters<
    typeof parseTdsHistory
  >[0];
  cells.cellErrors = { 2: "Formula cells are not accepted." };
  assert.equal(parseTdsHistory(cells).valid, false);
});
