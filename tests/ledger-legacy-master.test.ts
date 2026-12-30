import assert from "node:assert/strict";
import { test } from "node:test";
import {
  legacyMasterRows,
  legacyMasterRole,
  referenceColumnKey,
} from "../src/domain/ledger-legacy-master";
const code = (role: string, name: string) => role + name;
test("reference vendor/customer templates retain bank identifiers, opening proposals and source fields", () => {
  const vendor = legacyMasterRows(
    {
      name: "Vendors",
      rows: [
        [
          "Ledger Name *",
          "Opening Balance",
          "Dr / Cr",
          "PAN",
          "Bank Account No.",
          "TDS Section",
          "Custom evidence",
        ],
        [
          "Test Vendor",
          "1250.50",
          "Cr",
          "AAAAA0000A",
          "000123",
          "393 TEST",
          "Reviewed source note",
        ],
      ],
    },
    code,
  )[0];
  assert.equal(vendor.error, undefined);
  assert.equal(vendor.class, "liability");
  assert.equal(vendor.profile.bankAccount, "000123");
  assert.equal(vendor.profile.openingBalance, "1250.5");
  assert.equal(vendor.profile.openingSide, "Credit");
  assert.equal(vendor.profile.legacyValue6, "Reviewed source note");
  const customer = legacyMasterRows(
    {
      name: "Customers",
      rows: [
        ["Customer Name", "Opening", "Dr/Cr"],
        ["Test Customer", "100", "Dr"],
      ],
    },
    code,
  )[0];
  // The name aliases supplied through NAME([...also]) are handled explicitly.
  assert.equal(customer.class, "asset");
});
test("all five reference master families resolve, while transaction sheets cannot slip into master import", () => {
  for (const name of [
    "Vendors",
    "Customers",
    "Cash and Bank",
    "Other Ledgers",
    "Employees",
  ])
    assert.ok(legacyMasterRole(name, ["Ledger Name *"]));
  assert.equal(
    legacyMasterRole("Expense", ["Entry", "Date *", "Amount *"]),
    null,
  );
  assert.equal(referenceColumnKey("Bank Account No."), "bankAccNo");
});
test("purpose and nature conflicts, formulas and malformed proposed amounts remain review errors", () => {
  const conflicting = legacyMasterRows(
    {
      name: "Other Ledgers",
      rows: [
        ["Ledger Name *", "Purpose", "Nature"],
        ["Equipment", "Fixed Asset", "Liability"],
      ],
    },
    code,
  )[0];
  assert.match(conflicting.error!, /disagree/);
  const malformed = legacyMasterRows(
    {
      name: "Vendors",
      rows: [
        ["Ledger Name *", "Opening Balance"],
        ["Bad amount", "-10"],
      ],
    },
    code,
  )[0];
  assert.ok(malformed.error);
  const formula = legacyMasterRows(
    {
      name: "Vendors",
      rows: [["Ledger Name *"], ["Untrusted result"]],
      errors: { 2: "Formula cells are not accepted." },
    },
    code,
  )[0];
  assert.match(formula.error!, /Formula/);
});
