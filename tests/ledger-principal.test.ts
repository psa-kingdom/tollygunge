import assert from "node:assert/strict";
import test from "node:test";
import { principalRepaymentAllocation } from "../src/domain/ledger-principal";
const accounts = [
  {
    id: "loan",
    class: "liability",
    group_name: "Long-term Borrowings",
    details: {},
  },
  { id: "bank", class: "asset", group_name: "Cash and Bank", details: {} },
  {
    id: "interest",
    class: "expense",
    group_name: "Finance costs",
    details: {},
  },
  { id: "fund", class: "fund", group_name: "Capital", details: {} },
];
test("reviewed principal is separated from interest and requires actual cash/bank funding", () => {
  assert.equal(
    principalRepaymentAllocation(
      [
        { accountId: "loan", debitPaise: 100000, creditPaise: 0 },
        { accountId: "interest", debitPaise: 10000, creditPaise: 0 },
        { accountId: "bank", debitPaise: 0, creditPaise: 110000 },
      ],
      accounts,
    ),
    "100000",
  );
  assert.throws(
    () =>
      principalRepaymentAllocation(
        [
          { accountId: "loan", debitPaise: 100000, creditPaise: 0 },
          { accountId: "fund", debitPaise: 0, creditPaise: 100000 },
        ],
        accounts,
      ),
    /noncash/,
  );
  assert.throws(
    () =>
      principalRepaymentAllocation(
        [
          { accountId: "loan", debitPaise: 0, creditPaise: 100000 },
          { accountId: "bank", debitPaise: 100000, creditPaise: 0 },
        ],
        accounts,
      ),
    /positive/,
  );
});
