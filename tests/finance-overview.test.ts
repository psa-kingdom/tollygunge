import { strict as assert } from "node:assert";
import { test } from "node:test";
import { operationalFinanceOverview } from "../src/domain/finance-overview";

test("operational overview separates confirmed membership, approved event/other entries and refunds", () => {
  const result = operationalFinanceOverview({
    months: ["2026-11", "2026-12"], pendingCount: 2, basis: "",
    membership: [{ month: "2026-11", amount_paise: "590000" }],
    finance: [
      { month: "2026-12", source: "event", kind: "receipt", status: "approved", amount_paise: "100000" },
      { month: "2026-12", source: "event", kind: "refund", status: "approved", amount_paise: "10000" },
      { month: "2026-12", source: "other", kind: "income", status: "approved", amount_paise: "30000" },
      { month: "2026-12", source: "other", kind: "expenses", status: "approved", amount_paise: "20000" },
      { month: "2026-12", source: "event", kind: "receipt", status: "submitted", amount_paise: "50000" },
    ],
  });
  assert.deepEqual({ membership: result.membership, event: result.event, other: result.other,
    refunds: result.refunds, expenses: result.expenses, net: result.net, pending: result.pendingCount },
    { membership: 590000, event: 100000, other: 30000, refunds: 10000, expenses: 20000, net: 690000, pending: 2 });
});
