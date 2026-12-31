import test from "node:test";
import assert from "node:assert/strict";
import { financeDatabaseConnection } from "../src/domain/finance-database";
import {
  ledgerAmountWords,
  escapeLedgerHtml,
} from "../src/domain/ledger-output";
import { masterDetails } from "../src/domain/ledger-master-profile";
test("finance routing refuses partial configuration, shared databases and core aliases", () => {
  const env = {
    DATABASE_URL: "postgresql://core@host:5432/website",
    FINANCE_ASSOCIATION_DATABASE_URL: "postgresql://a@host:5432/association",
    FINANCE_STUDY_CIRCLE_DATABASE_URL: "postgresql://s@host:5432/study",
  };
  assert.equal(
    financeDatabaseConnection("association", env).name,
    "association",
  );
  assert.equal(financeDatabaseConnection("study-circle", env).name, "study");
  assert.throws(() =>
    financeDatabaseConnection("association", {
      ...env,
      FINANCE_STUDY_CIRCLE_DATABASE_URL: "",
    }),
  );
  assert.throws(() =>
    financeDatabaseConnection("association", {
      ...env,
      FINANCE_STUDY_CIRCLE_DATABASE_URL:
        "postgresql://different@HOST/association",
    }),
  );
  assert.throws(() =>
    financeDatabaseConnection("association", {
      ...env,
      DATABASE_URL: "postgresql://other@HOST/association",
    }),
  );
});
test("print output escapes active HTML and spells exact Indian currency including paise", () => {
  assert.equal(
    ledgerAmountWords("123456789"),
    "Rupees Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven and Eighty Nine Paise only",
  );
  assert.equal(ledgerAmountWords("-100"), "Minus Rupees One only");
  assert.equal(ledgerAmountWords("0"), "Rupees Zero only");
  assert.equal(escapeLedgerHtml('<script>"&'), "&lt;script&gt;&quot;&amp;");
});
test("reviewed master metadata validates flags, calendar dates and bounded values", () => {
  assert.equal(
    masterDetails({ gstApplicable: "true", gstin: "TEST", usefulLife: "5" })
      .gstApplicable,
    "true",
  );
  assert.throws(() => masterDetails({ gstApplicable: "yes" }));
  assert.throws(() => masterDetails({ usefulLife: "-1" }));
  assert.throws(() => masterDetails({ usefulLife: "Infinity" }));
});
