import assert from "node:assert/strict";
import { test } from "node:test";
import {
  configurationImportRows,
  organisationImportColumns,
  tdsImportColumns,
} from "../src/domain/ledger-configuration-import";
import { ledgerMasterPurposes } from "../src/domain/ledger-master-purposes";
test("organisation imports preserve independent PAN and TAN, dates and source rows", () => {
  const rows = configurationImportRows("company", [
    organisationImportColumns,
    [
      "2026-04-01",
      "Synthetic association",
      "Kolkata",
      "Association",
      "",
      "",
      "",
      "AAAAA0000A",
      "AAAA00000A",
      "West Bengal",
    ],
  ]);
  assert.equal(rows[0].error, undefined);
  assert.equal(rows[0].payload.tan, "AAAA00000A");
  assert.equal(rows[0].row, 2);
  const duplicate = configurationImportRows("company", [
    organisationImportColumns,
    ["2026-04-01", "First"],
    ["2026-04-01", "Second"],
  ]);
  assert.match(duplicate[1].error!, /one organisation row/);
});
test("rule imports group a dated pack and reject ambiguous numeric blanks and duplicate sections", () => {
  const rule = [
    "2026-04-01",
    "SYNTHETIC",
    "",
    "Synthetic test rule",
    "100",
    "100",
    "100000",
    "0",
    "year",
    "Synthetic CA source",
  ];
  assert.equal(
    configurationImportRows("tds", [tdsImportColumns, rule])[0].error,
    undefined,
  );
  assert.equal(
    configurationImportRows("tds", [tdsImportColumns, rule])[0].payload.enabled,
    false,
  );
  const invalid = [...rule];
  invalid[4] = "";
  assert.match(
    configurationImportRows("tds", [tdsImportColumns, invalid])[0].error!,
    /explicit zeros/,
  );
  assert.ok(
    configurationImportRows("tds", [tdsImportColumns, rule, rule]).every(
      (row) => row.error?.includes("distinct"),
    ),
  );
});
test("the supplied master-purpose catalogue covers all 102 suggestions and all five natures", () => {
  assert.equal(ledgerMasterPurposes.length, 102);
  assert.deepEqual(
    [...new Set(ledgerMasterPurposes.map((row) => row.nature))].sort(),
    ["asset", "expense", "fund", "income", "liability"],
  );
});
