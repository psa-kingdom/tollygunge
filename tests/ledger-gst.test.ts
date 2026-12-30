import assert from "node:assert/strict";
import { test } from "node:test";
import {
  approvedGstRates,
  gstSupplyInput,
  gstSupplyError,
} from "../src/domain/ledger-gst";
import { configurationInput } from "../src/domain/ledger-configuration";
import { calculateVoucher } from "../src/domain/accounting-voucher";
test("GST facts distinguish domestic states and SEZ without inventing a place of supply", () => {
  const local = gstSupplyInput({
    supplierState: "19",
    placeOfSupply: "19",
    supplyType: "domestic",
  });
  assert.equal(gstSupplyError("split", local, true), "");
  assert.match(gstSupplyError("igst", local, true), /CGST/);
  const interstate = gstSupplyInput({
    supplierState: "19",
    placeOfSupply: "27",
    supplyType: "domestic",
  });
  assert.equal(gstSupplyError("igst", interstate, true), "");
  assert.match(gstSupplyError("split", interstate, true), /IGST/);
  assert.match(
    gstSupplyError(
      "split",
      gstSupplyInput({ ...local, supplyType: "sez" }),
      true,
    ),
    /IGST/,
  );
  assert.match(gstSupplyError("split", undefined, true), /not inferred/);
  assert.equal(gstSupplyError("split", undefined, false), "");
  assert.throws(
    () =>
      gstSupplyInput({
        supplierState: "",
        placeOfSupply: "19",
        supplyType: "domestic",
      }),
    /state codes/,
  );
});
test("additional rate bands are explicitly reviewed and invalid percentages fail configuration", () => {
  assert.deepEqual(
    approvedGstRates({ igstRateBps: 1800, voucherGstRates: "5,12,18" }),
    [1800, 500, 1200],
  );
  const policy = {
    gstApplicable: true,
    enabled: false,
    sections: [],
    cgstRateBps: 900,
    sgstRateBps: 900,
    igstRateBps: 1800,
    voucherGstRates: "5,12",
    requireGstSupply: true,
  };
  assert.doesNotThrow(() => configurationInput("tds", policy, "2026-04-01"));
  assert.throws(() =>
    configurationInput(
      "tds",
      { ...policy, voucherGstRates: "5,unknown" },
      "2026-04-01",
    ),
  );
});
test("mixed-rate split GST retains distinct components and balances in integer paise", () => {
  const id = (digit: string) =>
    `${digit.repeat(8)}-${digit.repeat(4)}-4${digit.repeat(3)}-8${digit.repeat(3)}-${digit.repeat(12)}`;
  const result = calculateVoucher({
    kind: "expense",
    counterAccountId: id("1"),
    reference: "Synthetic mixed-rate invoice",
    taxMode: "split",
    inclusive: false,
    recoverable: true,
    taxAccountIds: [id("2"), id("3")],
    withholdingPaise: 0,
    withholdingAccountId: "",
    withholdingNote: "",
    rounding: "none",
    roundingAccountId: "",
    documentIds: [],
    items: [
      {
        accountId: id("4"),
        description: "Synthetic 5% item",
        amountPaise: 10000,
        rateBps: 500,
      },
      {
        accountId: id("4"),
        description: "Synthetic 18% item",
        amountPaise: 20000,
        rateBps: 1800,
      },
    ],
  });
  assert.equal(result.taxPaise, 4100);
  assert.equal(result.totalPaise, 34100);
  assert.equal(
    result.lines.find((row) => row.accountId === id("2"))?.debitPaise,
    2050,
  );
  assert.equal(
    result.lines.reduce(
      (sum, row) => sum + row.debitPaise - row.creditPaise,
      0,
    ),
    0,
  );
});
