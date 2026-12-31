import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ledgerBook,
  ledgerDate,
  voucherNumber,
  ledgerAmount,
  policyForDate,
  ledgerSearch,
  type NumberSeries,
} from "../src/domain/ledger-system";
const series: NumberSeries = {
  prefix: "EXP",
  category: "REN",
  pattern: "{prefix}/{category}/{date}/{sequence}",
  width: 4,
  start: 1,
  reset: "year",
  yearStartMonth: 4,
};
test("book identity is explicit and never defaults or accepts organisation names", () => {
  for (const id of ["association", "study-circle"])
    assert.equal(ledgerBook(id), id);
  for (const id of [undefined, "", "TPA", "legacy", "other"])
    assert.throws(() => ledgerBook(id));
});
test("client date-based numbering and alternative format keep sequence boundaries explicit", () => {
  assert.deepEqual(voucherNumber(series, "2026-12-27", 1), {
    number: "EXP/REN/2026-12-27/0001",
    bucket: "2026",
  });
  assert.equal(
    voucherNumber(
      { ...series, pattern: "{prefix}-{category}-{fy}-{sequence}" },
      "2027-03-31",
      28,
    ).number,
    "EXP-REN-2026-27-0028",
  );
  assert.equal(voucherNumber(series, "2027-04-01", 1).bucket, "2027");
  assert.equal(
    voucherNumber({ ...series, reset: "month" }, "2026-12-27", 1).bucket,
    "2026-12",
  );
  for (const pattern of [
    "{prefix}/{sequence}",
    "{unknown}/{date}/{sequence}",
    "{date}/{sequence",
    "ABC",
    "{prefix}/{yyyy}/{sequence}",
  ])
    assert.throws(() => voucherNumber({ ...series, pattern }, "2026-12-27", 1));
  assert.throws(() =>
    voucherNumber(
      { ...series, reset: "month", pattern: "{yyyy}/{sequence}" },
      "2026-12-27",
      1,
    ),
  );
});
test("dates reject overflow and effective policy resolution uses transaction date", () => {
  for (const date of ["0000-01-01", "2026-02-29", "2026-13-01", "01/01/2027"])
    assert.throws(() => ledgerDate(date));
  assert.equal(ledgerDate("2028-02-29"), "2028-02-29");
  const policies = [
    { id: "old", version: 1, status: "approved", effectiveFrom: "2026-01-01" },
    { id: "new", version: 2, status: "approved", effectiveFrom: "2027-01-01" },
    { id: "draft", version: 3, status: "draft", effectiveFrom: "2027-01-01" },
  ];
  assert.equal(policyForDate(policies, "2026-12-31")?.id, "old");
  assert.equal(policyForDate(policies, "2027-01-01")?.id, "new");
  assert.equal(policyForDate(policies, "2025-12-31"), undefined);
  assert.throws(() =>
    policyForDate(
      [...policies, { ...policies[1], id: "conflicting" }],
      "2027-01-01",
    ),
  );
});
test("report unit conversion stays exact beyond the JavaScript integer range", () => {
  assert.equal(ledgerAmount("10000000", "lakhs"), "1.00");
  assert.equal(ledgerAmount("1000000000", "crores"), "1.00");
  assert.equal(
    ledgerAmount("-123456789012345678901", "rupees"),
    "-1234567890123456789.01",
  );
  assert.equal(ledgerAmount("-1", "crores"), "0.00");
  assert.equal(ledgerAmount("999995", "rupees"), "9999.95");
});
test("master search matches code, multiple tags and accent-insensitive labels", () => {
  const master = {
    code: "BANK-01",
    name: "Café bank",
    tags: ["settlement", "Kolkata"],
  };
  assert.equal(ledgerSearch("cafe kolkata", master), true);
  assert.equal(ledgerSearch("BANK-01 settlement", master), true);
  assert.equal(ledgerSearch("rent", master), false);
});
