import test from "node:test";
import assert from "node:assert/strict";
import {
  ledgerOverviewMoney,
  ledgerReportTotals,
  type LedgerBalance,
} from "../src/domain/ledger-overview";

const row = (
  kind: string,
  debit: string,
  credit: string,
  closing: string,
): LedgerBalance => ({
  id: kind,
  code: kind,
  name: kind,
  class: kind,
  group_name: "",
  details: {},
  opening_paise: "0",
  debit_paise: debit,
  credit_paise: credit,
  closing_paise: closing,
});
test("overview/report measures include contra income, contra expense and signed funds consistently", () => {
  assert.deepEqual(
    ledgerReportTotals([
      row("income", "275", "10000", "-9725"),
      row("expense", "3500", "400", "3100"),
      row("asset", "9000", "2000", "7000"),
      row("liability", "0", "1200", "-1200"),
      row("fund", "0", "5000", "-5000"),
    ]),
    {
      incomePaise: "9725",
      expensePaise: "3100",
      surplusPaise: "6625",
      assetsPaise: "7000",
      liabilitiesPaise: "1200",
      fundsPaise: "5000",
      accumulatedSurplusPaise: "6625",
    },
  );
});
test("exact money survives aggregation above JavaScript's safe integer and a reversal nets to zero", () => {
  const value = "900719925474099300";
  assert.equal(
    ledgerReportTotals([row("income", "0", value, "-" + value)]).incomePaise,
    value,
  );
  assert.equal(
    ledgerReportTotals([row("income", value, value, "0")]).surplusPaise,
    "0",
  );
  assert.equal(ledgerReportTotals([]).surplusPaise, "0");
});
test("finance amounts use exact Indian grouping, including negative paise and huge totals", () => {
  assert.equal(ledgerOverviewMoney("57875000"), "₹5,78,750.00");
  assert.equal(ledgerOverviewMoney("-1"), "−₹0.01");
  assert.equal(
    ledgerOverviewMoney("900719925474099300"),
    "₹9,00,71,99,25,47,40,993.00",
  );
});
