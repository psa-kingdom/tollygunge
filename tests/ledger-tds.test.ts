import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calculateAutomaticTds,
  type TdsRule,
  type TdsFact,
} from "../src/domain/ledger-tds";
const rule: TdsRule = {
  id: "synthetic-contract",
  section: "SYNTHETIC",
  name: "Synthetic test only",
  rateBps: 200,
  individualRateBps: 100,
  noPanRateBps: 2000,
  period: "year",
  periodLimitPaise: 10000000,
  billLimitPaise: 3000000,
  treatment: "whole",
  basis: "exclusive-gst",
  rounding: "rupee",
  source: "Synthetic CA-reviewed rule; not a statutory preset",
  effectiveFrom: "2026-04-01",
  effectiveTo: "2027-03-31",
};
const context = {
  rule,
  history: [] as TdsFact[],
  event: {
    eventKey: "event-1",
    economicKey: "invoice-1",
    date: "2026-05-01",
    kind: "credit" as const,
    basePaise: 3000000,
  },
  historyComplete: true,
  coverageThrough: "2026-03-31",
  aggregateRevision: "synthetic-v1",
  deductee: "other" as const,
  panAvailable: true,
  resident: true,
  payablePaise: 3000000,
};
test("reviewed reversal corrections reduce economic base while retained deductions never become an automatic refund",()=>{
 const original:TdsFact={eventKey:"original",economicKey:"cancelled-invoice",date:"2026-04-10",kind:"credit",basePaise:4000000,taxTargetNumerator:"800000000",deductedPaise:80000};
 const correction:TdsFact={...original,eventKey:"reversal",date:"2026-04-11",kind:"credit-reversal",basePaise:-4000000,taxTargetNumerator:"-800000000",deductedPaise:0};
 const result=calculateAutomaticTds({...context,history:[original,correction],coverageThrough:"2026-04-11",event:{...context.event,basePaise:100000}});
 assert.equal(result.periodBasePaise,"100000");assert.equal(result.previousDeductedPaise,80000);assert.equal(result.withholdingPaise,0);assert.equal(result.overdeductedPaise,80000);assert.equal(result.requiresAdjustment,true);
 assert.throws(()=>calculateAutomaticTds({...context,history:[original,{...correction,basePaise:-4000001}],coverageThrough:"2026-04-11"}),/reversal base/);
});
const fact = (overrides: Partial<TdsFact> = {}): TdsFact => ({
  eventKey: "older",
  economicKey: "older-bill",
  date: "2026-04-01",
  kind: "credit",
  basePaise: 3000000,
  taxTargetNumerator: "600000000",
  deductedPaise: 0,
  ...overrides,
});
test("whole/bill thresholds are strict and annual crossing catches up without capping payable", () => {
  assert.equal(calculateAutomaticTds(context).withholdingPaise, 0);
  assert.equal(
    calculateAutomaticTds({
      ...context,
      event: { ...context.event, basePaise: 3000001 },
    }).withholdingPaise,
    60000,
  );
  const history = [
    fact(),
    fact({ eventKey: "older2", economicKey: "older2-bill" }),
    fact({ eventKey: "older3", economicKey: "older3-bill" }),
  ];
  const crossing = calculateAutomaticTds({
    ...context,
    history,
    event: { ...context.event, basePaise: 1000001 },
    payablePaise: 100,
  });
  assert.equal(crossing.withholdingPaise, 200000);
  assert.equal(crossing.requiresAdjustment, true);
  assert.ok(
    crossing.adjustmentReasons.some((reason) => reason.includes("not capped")),
  );
});
test("advance and later invoice share one economic base and retained deductions remain facts", () => {
  const advance = fact({
    economicKey: "invoice-1",
    kind: "advance",
    basePaise: 4000000,
    taxTargetNumerator: "800000000",
    deductedPaise: 80000,
  });
  const result = calculateAutomaticTds({
    ...context,
    history: [advance],
    event: { ...context.event, basePaise: 5000000 },
    payablePaise: 5000000,
  });
  assert.equal(result.economicBasePaise, "5000000");
  assert.equal(result.incrementPaise, "1000000");
  assert.equal(result.withholdingPaise, 20000);
  assert.equal(result.previousDeductedPaise, 80000);
  const payment = calculateAutomaticTds({
    ...context,
    history: [
      fact({
        economicKey: "invoice-1",
        basePaise: 4000000,
        taxTargetNumerator: "800000000",
        deductedPaise: 80000,
      }),
    ],
    event: { ...context.event, kind: "payment", basePaise: 4000000 },
  });
  assert.equal(payment.incrementPaise, "0");
  assert.equal(payment.withholdingPaise, 0);
});
test("excess treatment taxes only the crossing portion and monthly buckets remain separate", () => {
  const excess = {
    ...rule,
    id: "synthetic-excess",
    periodLimitPaise: 5000000,
    billLimitPaise: 0,
    treatment: "excess" as const,
    rateBps: 10,
  };
  const result = calculateAutomaticTds({
    ...context,
    rule: excess,
    history: [fact({ basePaise: 4900000, taxTargetNumerator: "0" })],
    event: { ...context.event, basePaise: 200000 },
  });
  assert.equal(result.withholdingPaise, 100);
  const monthly = calculateAutomaticTds({
    ...context,
    rule: {
      ...rule,
      period: "month",
      periodLimitPaise: 1000000,
      billLimitPaise: 0,
    },
    history: [fact({ taxTargetNumerator: "600000000", deductedPaise: 60000 })],
    event: { ...context.event, basePaise: 500000 },
  });
  assert.equal(monthly.withholdingPaise, 0);
  assert.equal(monthly.requiresAdjustment, false);
});
test("FY boundary, incomplete history, duplicate events, non-residency and invalid certificates block automatic calculation", () => {
  assert.throws(
    () => calculateAutomaticTds({ ...context, historyComplete: false }),
    /Missing history is not zero/,
  );
  assert.throws(
    () =>
      calculateAutomaticTds({
        ...context,
        event: { ...context.event, date: "2027-04-01" },
      }),
    /2026–27 only/,
  );
  assert.throws(
    () => calculateAutomaticTds({ ...context, resident: false }),
    /non-resident/,
  );
  assert.throws(
    () =>
      calculateAutomaticTds({
        ...context,
        history: [fact({ eventKey: "event-1" })],
      }),
    /already been recorded/,
  );
  assert.throws(
    () =>
      calculateAutomaticTds({
        ...context,
        certificate: {
          number: "TEST",
          from: "2026-04-01",
          to: "2027-03-31",
          rateBps: 0,
          maximumBasePaise: 10000000,
          source: "Synthetic source",
          reviewed: false,
        },
      }),
    /reviewed/,
  );
});
test("no-PAN rate, reviewed lower certificate, backdating and overdeduction stay explicit", () => {
  const event = { ...context.event, basePaise: 4000000 };
  assert.equal(
    calculateAutomaticTds({ ...context, event, panAvailable: false })
      .withholdingPaise,
    800000,
  );
  const certificate = {
    number: "TEST",
    from: "2026-04-01",
    to: "2027-03-31",
    rateBps: 50,
    maximumBasePaise: 10000000,
    source: "Synthetic source",
    reviewed: true,
  };
  assert.equal(
    calculateAutomaticTds({ ...context, event, certificate }).withholdingPaise,
    20000,
  );
  const backdated = calculateAutomaticTds({
    ...context,
    history: [fact({ date: "2026-06-01", deductedPaise: 1000 })],
  });
  assert.equal(backdated.requiresAdjustment, true);
  assert.ok(backdated.overdeductedPaise > 0);
});
