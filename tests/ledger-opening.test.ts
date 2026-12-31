import assert from "node:assert/strict";
import { test } from "node:test";
import { openingTargets, openingDelta } from "../src/domain/ledger-opening";
const asset = "11111111-1111-4111-8111-111111111111",
  fund = "22222222-2222-4222-8222-222222222222";
test("opening workpapers can retain unbalanced targets but cannot prepare a suspense line", () => {
  const targets = openingTargets([
    { accountId: asset, debitPaise: 100000, creditPaise: 0 },
    { accountId: fund, debitPaise: 0, creditPaise: 90000 },
  ]);
  assert.equal(targets.length, 2);
  assert.throws(
    () => openingDelta(targets, [], "2026-04-01"),
    /do not balance/,
  );
});
test("opening preparation adjusts existing carry to target instead of importing the position twice", () => {
  const targets = openingTargets([
    { accountId: asset, debitPaise: 100000, creditPaise: 0 },
    { accountId: fund, debitPaise: 0, creditPaise: 100000 },
  ]);
  const lines = openingDelta(
    targets,
    [
      { account_id: asset, balance: "75000" },
      { account_id: fund, balance: "-75000" },
    ],
    "2026-04-01",
  );
  assert.equal(lines[0].debitPaise, 25000);
  assert.equal(lines[1].creditPaise, 25000);
  assert.throws(
    () =>
      openingDelta(
        targets,
        [
          { account_id: asset, balance: "100000" },
          { account_id: fund, balance: "-100000" },
        ],
        "2026-04-01",
      ),
    /already match/,
  );
});
test("all carried accounts need explicit targets and duplicate or two-sided targets are rejected", () => {
  const targets = openingTargets([
    { accountId: asset, debitPaise: 0, creditPaise: 0 },
  ]);
  assert.throws(
    () =>
      openingDelta(
        targets,
        [{ account_id: fund, balance: "-100" }],
        "2026-04-01",
      ),
    /every carried account/,
  );
  assert.throws(
    () => openingTargets([{ accountId: asset, debitPaise: 1, creditPaise: 1 }]),
    /one debit or credit/,
  );
  assert.throws(
    () =>
      openingTargets([
        { accountId: asset, debitPaise: 1, creditPaise: 0 },
        { accountId: asset, debitPaise: 1, creditPaise: 0 },
      ]),
    /one opening target/,
  );
});
