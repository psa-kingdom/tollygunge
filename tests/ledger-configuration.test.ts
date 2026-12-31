import assert from "node:assert/strict";
import { test } from "node:test";
import { configurationInput } from "../src/domain/ledger-configuration";
test("company identity remains configurable without inventing a CIN or tax registration", () => {
  assert.doesNotThrow(() =>
    configurationInput("company", { name: "Test study circle" }, "2026-12-27"),
  );
  assert.throws(() =>
    configurationInput("company", { name: "" }, "2026-12-27"),
  );
  assert.throws(() =>
    configurationInput("company", { name: "Test" }, "2026-02-29"),
  );
});
test("TDS cross-references and limits require explicit reviewed inputs", () => {
  const row = {
    section: "392",
    legacySection: "192 Salary",
    name: "Salary",
    rateBps: 0,
    individualRateBps: 0,
    periodLimitPaise: 0,
    billLimitPaise: 0,
    period: "year",
    source: "Synthetic accountant-approved example, not statutory advice",
  };
  assert.doesNotThrow(() =>
    configurationInput("tds", { enabled: true, sections: [row] }, "2027-01-01"),
  );
  assert.throws(() =>
    configurationInput("tds", { enabled: true, sections: [] }, "2027-01-01"),
  );
  assert.throws(() =>
    configurationInput(
      "tds",
      { enabled: true, sections: [{ ...row, rateBps: 10001 }] },
      "2027-01-01",
    ),
  );
  assert.throws(() =>
    configurationInput(
      "tds",
      { enabled: true, sections: [row, { ...row }] },
      "2027-01-01",
    ),
  );
});
test("statement units and numbering patterns reject unsupported inputs", () => {
  assert.doesNotThrow(() =>
    configurationInput(
      "statements",
      { layout: "association", unit: "crores", decimals: 2 },
      "2026-12-27",
    ),
  );
  assert.throws(() =>
    configurationInput(
      "statements",
      { layout: "association", unit: "millions", decimals: 2 },
      "2026-12-27",
    ),
  );
  const series = {
    prefix: "EXP",
    category: "REN",
    pattern: "{prefix}/{category}/{date}/{sequence}",
    width: 4,
    start: 1,
    reset: "year",
    yearStartMonth: 4,
  };
  assert.doesNotThrow(() =>
    configurationInput(
      "numbering",
      {
        expense: series,
        income: { ...series, prefix: "INC" },
        journal: { ...series, prefix: "JV" },
      },
      "2026-12-27",
    ),
  );
  assert.throws(() =>
    configurationInput(
      "numbering",
      { expense: series, income: series, journal: series },
      "2026-12-27",
    ),
  );
  assert.throws(() =>
    configurationInput(
      "numbering",
      {
        expense: { ...series, pattern: "SAME/{date}/{sequence}" },
        income: { ...series, prefix: "INC", pattern: "SAME/{date}/{sequence}" },
        journal: { ...series, prefix: "JV" },
      },
      "2026-12-27",
    ),
  );
});
