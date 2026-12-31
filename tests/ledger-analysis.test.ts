import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fifoAgeing,
  previousYearDate,
  ratioAnalysis,
  type AgeingEntry,
} from "../src/domain/ledger-analysis";
import type { LedgerBalance } from "../src/domain/ledger-overview";
const account = (changes: Partial<LedgerBalance> = {}): LedgerBalance => ({
  id: "a",
  code: "A",
  name: "Synthetic account",
  class: "asset",
  group_name: "Sundry Debtors",
  details: { paymentTerms: "Net 30 days" },
  opening_paise: "0",
  debit_paise: "300000",
  credit_paise: "60000",
  closing_paise: "240000",
  ...changes,
});
const entry = (changes: Partial<AgeingEntry> = {}): AgeingEntry => ({
  account_id: "a",
  entry_date: "2026-01-01",
  debit_paise: "100000",
  credit_paise: "0",
  purpose: "normal",
  number: "TEST",
  ...changes,
});

test("reference ageing disclosures preserve calendar boundaries, disputed MSME classification and medium-enterprise exclusion", () => {
  const output = fifoAgeing(
    [
      account({
        class: "liability",
        group_name: "Sundry Creditors",
        closing_paise: "-10000",
        details: {
          msmeApplicable: "true",
          msmeType: "Micro",
          dueStatus: "Disputed, considered good",
        },
      }),
      account({
        id: "b",
        class: "liability",
        group_name: "Sundry Creditors",
        closing_paise: "-20000",
        details: {
          msmeApplicable: "true",
          msmeType: "Medium",
          dueStatus: "Undisputed, considered good",
        },
      }),
    ],
    [
      entry({
        debit_paise: "0",
        credit_paise: "10000",
        entry_date: "2025-01-01",
        due_date: "2025-02-28",
      }),
      entry({
        account_id: "b",
        debit_paise: "0",
        credit_paise: "20000",
        entry_date: "2025-01-01",
        due_date: "2025-03-01",
      }),
    ],
    "2026-02-28",
    "rupees",
    2,
  );
  const payables = output.tables.find((t) => t.title.includes("MSME"))!;
  const micro = payables.rows.find((row) => row[0] === "Disputed dues: MSME")!,
    medium = payables.rows.find((row) => row[0] === "Others")!;
  assert.equal(micro[3], "100.00");
  assert.equal(medium[2], "200.00");
  assert.equal(
    payables.rows.find((row) => row[0] === "Net after advances")?.at(-1),
    "300.00",
  );
});
test("FIFO applies settlements to oldest charges, separates advances and reconciles net balances", () => {
  const output = fifoAgeing(
    [account()],
    [
      entry(),
      entry({ entry_date: "2026-02-01", debit_paise: "200000" }),
      entry({
        entry_date: "2026-03-01",
        debit_paise: "0",
        credit_paise: "60000",
      }),
    ],
    "2026-03-15",
    "rupees",
    2,
  );
  const row = output.tables[0].rows[0];
  assert.equal(row[3], "2000.00");
  assert.equal(row[4], "400.00");
  assert.equal(row[11], "2400.00");
  const advanced = fifoAgeing(
    [
      account({
        debit_paise: "100000",
        credit_paise: "120000",
        closing_paise: "-20000",
      }),
    ],
    [entry(), entry({ debit_paise: "0", credit_paise: "120000" })],
    "2026-03-15",
    "rupees",
    2,
  );
  assert.equal(advanced.tables[0].rows[0][10], "200.00");
  assert.equal(advanced.tables[0].rows[0][11], "-200.00");
});
test("unknown imported opening due dates are not aged from the migration date", () => {
  const output = fifoAgeing(
    [
      account({
        debit_paise: "100000",
        credit_paise: "0",
        closing_paise: "100000",
      }),
    ],
    [entry({ purpose: "opening" })],
    "2026-03-15",
    "rupees",
    2,
  );
  assert.equal(output.tables[0].rows[0][9], "1000.00");
  assert.throws(
    () => fifoAgeing([account()], [entry()], "2026-03-15", "rupees", 2),
    /does not reconcile/,
  );
});
test("payable FIFO uses credit balances without reversing ageing signs", () => {
  const output = fifoAgeing(
    [
      account({
        class: "liability",
        group_name: "Sundry Creditors",
        debit_paise: "20000",
        credit_paise: "100000",
        closing_paise: "-80000",
      }),
    ],
    [
      entry({ debit_paise: "0", credit_paise: "100000" }),
      entry({ entry_date: "2026-02-01", debit_paise: "20000" }),
    ],
    "2026-03-15",
    "rupees",
    2,
  );
  assert.equal(output.tables[0].rows[0][11], "800.00");
});
test("comparative dates handle leap years and reject an unbounded prior range", () => {
  assert.equal(previousYearDate("2028-02-29"), "2027-02-28");
  assert.throws(() => previousYearDate("0001-01-01"), /dated period/);
});
test("all 13 ratio rows remain explicit about missing classification and zero denominators", () => {
  const output = ratioAnalysis([account()], "rupees", 2);
  assert.equal(output.tables[0].rows.length, 13);
  assert.equal(output.tables[0].rows[0][4], "Not mapped");
  const classified = ratioAnalysis(
    [
      account({ details: { currentNonCurrent: "Current" } }),
      account({
        id: "b",
        class: "liability",
        group_name: "Sundry Creditors",
        details: { currentNonCurrent: "Current" },
        closing_paise: "-120000",
      }),
    ],
    "rupees",
    2,
  );
  assert.equal(classified.tables[0].rows[0][4], "2.00 times");
});
