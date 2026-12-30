import { ledgerDate } from "./ledger-system";
export const automaticTdsYear = {
  code: "2026-27",
  from: "2026-04-01",
  to: "2027-03-31",
} as const;
export type TdsRule = {
  id: string;
  section: string;
  name: string;
  rateBps: number;
  individualRateBps: number;
  noPanRateBps: number;
  period: "year" | "month" | "bill";
  periodLimitPaise: number;
  billLimitPaise: number;
  treatment: "whole" | "excess";
  basis: "exclusive-gst" | "gross";
  rounding: "paise" | "rupee";
  source: string;
  effectiveFrom: string;
  effectiveTo: string;
};
export type TdsFact = {
  eventKey: string;
  economicKey: string;
  date: string;
  kind:
    "credit" | "payment" | "advance" | "credit-reversal" | "payment-reversal";
  basePaise: number;
  taxTargetNumerator: string;
  deductedPaise: number;
};
export type TdsEvent = Omit<TdsFact, "taxTargetNumerator" | "deductedPaise">;
export type TdsCertificate = {
  number: string;
  from: string;
  to: string;
  rateBps: number;
  maximumBasePaise: number;
  source: string;
  reviewed: boolean;
};
export type TdsCalculation = {
  year: "2026-27";
  ruleId: string;
  section: string;
  event: TdsFact;
  rateBps: number;
  periodBasePaise: string;
  economicBasePaise: string;
  incrementPaise: string;
  expectedTaxPaise: number;
  previousDeductedPaise: number;
  withholdingPaise: number;
  overdeductedPaise: number;
  requiresAdjustment: boolean;
  adjustmentReasons: string[];
  basis: string;
  aggregateRevision: string;
  certificate?: TdsCertificate;
};
const max = 9_000_000_000_000;
function money(value: unknown, label: string) {
  if (!Number.isSafeInteger(value) || Number(value) < 0 || Number(value) > max)
    throw Error(`Enter a valid ${label} in paise.`);
  return Number(value);
}
function rate(value: unknown) {
  if (
    !Number.isSafeInteger(value) ||
    Number(value) < 0 ||
    Number(value) > 10000
  )
    throw Error("Enter a reviewed TDS rate from 0 to 10,000 basis points.");
  return Number(value);
}
export function validateTdsRule(rule: TdsRule) {
  if (!rule.id || !rule.section || !rule.name || !rule.source)
    throw Error(
      "A TDS rule needs its identity, section, description and reviewed source.",
    );
  for (const value of [rule.rateBps, rule.individualRateBps, rule.noPanRateBps])
    rate(value);
  for (const value of [rule.periodLimitPaise, rule.billLimitPaise])
    money(value, "TDS threshold");
  if (
    !["year", "month", "bill"].includes(rule.period) ||
    !["whole", "excess"].includes(rule.treatment) ||
    !["exclusive-gst", "gross"].includes(rule.basis) ||
    !["paise", "rupee"].includes(rule.rounding)
  )
    throw Error(
      "Choose the reviewed threshold, tax-base and rounding treatment.",
    );
  ledgerDate(rule.effectiveFrom);
  ledgerDate(rule.effectiveTo);
  if (
    rule.effectiveFrom < automaticTdsYear.from ||
    rule.effectiveTo > automaticTdsYear.to ||
    rule.effectiveFrom > rule.effectiveTo
  )
    throw Error("Automatic TDS rules are restricted to FY 2026–27.");
  return rule;
}
/** No statutory rates are inferred here: only reviewed rules and retained facts enter the arithmetic. */
export function calculateAutomaticTds(input: {
  rule: TdsRule;
  history: TdsFact[];
  event: TdsEvent;
  historyComplete: boolean;
  coverageThrough: string;
  aggregateRevision: string;
  deductee: "individual-huf" | "other";
  panAvailable: boolean;
  resident: boolean;
  payablePaise: number;
  certificate?: TdsCertificate;
}): TdsCalculation {
  const rule = validateTdsRule(input.rule),
    event = input.event;
  ledgerDate(event.date);
  money(event.basePaise, "tax-event base");
  money(input.payablePaise, "current payable");
  if (event.date < automaticTdsYear.from || event.date > automaticTdsYear.to)
    throw Error(
      "Automatic TDS supports FY 2026–27 only. Earlier deductions remain imported historical facts; later years need their own reviewed rule pack.",
    );
  if (event.date < rule.effectiveFrom || event.date > rule.effectiveTo)
    throw Error("The selected rule is not effective on the tax trigger date.");
  if (!input.resident)
    throw Error(
      "This resident-payee rule cannot calculate non-resident withholding. Prepare a reviewed tax exception workpaper.",
    );
  if (!input.historyComplete)
    throw Error(
      "Confirm and independently review complete year-to-date history before automatic TDS. Missing history is not zero.",
    );
  ledgerDate(input.coverageThrough);
  if (input.coverageThrough >= event.date)
    throw Error(
      "This trigger falls inside imported historical coverage. Correct the reviewed history rather than recalculating an earlier deduction.",
    );
  if (
    !event.eventKey.trim() ||
    !event.economicKey.trim() ||
    event.eventKey.length > 160 ||
    event.economicKey.length > 160 ||
    !["credit", "payment", "advance"].includes(event.kind)
  )
    throw Error(
      "Enter a stable tax-event reference, economic reference and trigger type.",
    );
  const keys = new Set<string>();
  for (const fact of input.history) {
    ledgerDate(fact.date);
    money(Math.abs(fact.basePaise), "historical tax base");
    if (
      ["credit-reversal", "payment-reversal"].includes(fact.kind)
        ? fact.basePaise >= 0 || fact.deductedPaise !== 0
        : fact.basePaise < 0
    )
      throw Error(
        "Reviewed credit reversals reduce base only; actual deductions remain unchanged.",
      );
    money(fact.deductedPaise, "historical deduction");
    if (keys.has(fact.eventKey) || fact.eventKey === event.eventKey)
      throw Error(
        "The tax-event reference has already been recorded. Reuse the original event instead of deducting twice.",
      );
    keys.add(fact.eventKey);
    if (!/^-?\d{1,32}$/.test(fact.taxTargetNumerator))
      throw Error(
        "Imported deferred liability must retain an exact non-negative numerator.",
      );
    if (
      !fact.eventKey?.trim() ||
      !fact.economicKey?.trim() ||
      fact.eventKey.length > 160 ||
      fact.economicKey.length > 160 ||
      ![
        "credit",
        "payment",
        "advance",
        "credit-reversal",
        "payment-reversal",
      ].includes(fact.kind)
    )
      throw Error(
        "Historical tax facts need stable event/economic references and a valid trigger type.",
      );
    if (fact.date < automaticTdsYear.from || fact.date > automaticTdsYear.to)
      throw Error(
        "Keep earlier-year historical deductions outside the current-year automatic aggregate.",
      );
  }
  const states = new Map<string, { credit: bigint; payment: bigint }>();
  const effective = (state: { credit: bigint; payment: bigint }) =>
    state.credit > state.payment ? state.credit : state.payment;
  for (const fact of input.history) {
    const state = states.get(fact.economicKey) ?? {
      credit: BigInt(0),
      payment: BigInt(0),
    };
    state[
      fact.kind === "credit" ||
      ["credit-reversal", "payment-reversal"].includes(fact.kind)
        ? "credit"
        : "payment"
    ] += BigInt(fact.basePaise);
    states.set(fact.economicKey, state);
  }
  if (
    [...states.values()].some(
      (state) => state.credit < BigInt(0) || state.payment < BigInt(0),
    )
  )
    throw Error(
      "Reviewed reversal base cannot exceed its original economic credit.",
    );
  const previous = states.get(event.economicKey) ?? {
      credit: BigInt(0),
      payment: BigInt(0),
    },
    before = effective(previous),
    next = { ...previous };
  next[event.kind === "credit" ? "credit" : "payment"] += BigInt(
    event.basePaise,
  );
  const after = effective(next),
    increment = after - before;
  states.set(event.economicKey, next);
  const bucket = (date: string) =>
    rule.period === "month" ? date.slice(0, 7) : automaticTdsYear.code;
  const history = input.history.filter(
    (fact) =>
      bucket(fact.date) === bucket(event.date) &&
      (rule.period !== "bill" || fact.economicKey === event.economicKey),
  );
  // Economic totals use max(credit, payments), so an advance followed by an invoice does not double the base.
  const bucketKeys = new Set([
    ...history.map((fact) => fact.economicKey),
    event.economicKey,
  ]);
  let periodBase = BigInt(0);
  for (const key of bucketKeys) {
    if (rule.period === "month") {
      // Monthly thresholds require monthly economic references; spanning an old bill into a new month is an adjustment case below.
      const facts = history.filter((fact) => fact.economicKey === key),
        credit = facts
          .filter(
            (fact) => fact.kind === "credit" || fact.kind === "credit-reversal",
          )
          .reduce((sum, fact) => sum + BigInt(fact.basePaise), BigInt(0)),
        payment = facts
          .filter(
            (fact) =>
              fact.kind === "payment" ||
              fact.kind === "advance" ||
              fact.kind === "payment-reversal",
          )
          .reduce((sum, fact) => sum + BigInt(fact.basePaise), BigInt(0));
      const state = { credit, payment };
      if (key === event.economicKey)
        state[event.kind === "credit" ? "credit" : "payment"] += BigInt(
          event.basePaise,
        );
      periodBase += effective(state);
    } else periodBase += effective(states.get(key)!);
  }
  let rateBps =
    input.deductee === "individual-huf" ? rule.individualRateBps : rule.rateBps;
  if (!input.panAvailable) rateBps = Math.max(rateBps, rule.noPanRateBps);
  const certificate = input.certificate;
  if (certificate) {
    ledgerDate(certificate.from);
    ledgerDate(certificate.to);
    rate(certificate.rateBps);
    money(certificate.maximumBasePaise, "certificate ceiling");
    if (
      !certificate.reviewed ||
      !certificate.number.trim() ||
      !certificate.source.trim() ||
      event.date < certificate.from ||
      event.date > certificate.to ||
      !input.panAvailable
    )
      throw Error(
        "Use a reviewed, in-date lower-deduction certificate with the required PAN and source.",
      );
    if (periodBase > BigInt(certificate.maximumBasePaise))
      throw Error(
        "The lower-deduction certificate ceiling is exceeded. Prepare a reviewed exception workpaper before continuing.",
      );
    rateBps = certificate.rateBps;
  }
  const limit = BigInt(
      rule.period === "bill"
        ? rule.billLimitPaise || rule.periodLimitPaise
        : rule.periodLimitPaise,
    ),
    billLimit = BigInt(rule.billLimitPaise);
  const crossed =
    rule.period === "bill"
      ? after > BigInt(rule.billLimitPaise || rule.periodLimitPaise)
      : periodBase > limit;
  const eligibleKey = (key: string) =>
    crossed ||
    (billLimit > BigInt(0) && effective(states.get(key)!) > billLimit);
  const eligibleIncrement =
    rule.treatment === "excess"
      ? periodBase > limit
        ? periodBase - limit < increment
          ? periodBase - limit
          : increment
        : BigInt(0)
      : increment;
  const currentNumerator = eligibleIncrement * BigInt(rateBps);
  const historicNumerator = history
    .filter(
      (fact) => rule.treatment === "excess" || eligibleKey(fact.economicKey),
    )
    .reduce((sum, fact) => sum + BigInt(fact.taxTargetNumerator), BigInt(0));
  const numerator =
    historicNumerator +
    (rule.treatment === "excess" || eligibleKey(event.economicKey)
      ? currentNumerator
      : BigInt(0));
  if (numerator < BigInt(0))
    throw Error(
      "Reviewed reversal liability cannot exceed the retained tax basis.",
    );
  const quantum = rule.rounding === "rupee" ? BigInt(100) : BigInt(1),
    divisor = BigInt(10000) * quantum;
  const expected = ((numerator + divisor / BigInt(2)) / divisor) * quantum;
  const previousDeducted = history.reduce(
    (sum, fact) => sum + BigInt(fact.deductedPaise),
    BigInt(0),
  );
  const due =
      expected > previousDeducted ? expected - previousDeducted : BigInt(0),
    over =
      previousDeducted > expected ? previousDeducted - expected : BigInt(0);
  if (
    expected > BigInt(max) ||
    previousDeducted > BigInt(max) ||
    due > BigInt(max)
  )
    throw Error("The automatic TDS aggregate exceeds the supported range.");
  const reasons: string[] = [];
  if (input.history.some((fact) => fact.date > event.date))
    reasons.push(
      "Backdated trigger: later tax events already exist; review the affected aggregate.",
    );
  if (
    rule.period === "month" &&
    input.history.some(
      (fact) =>
        fact.economicKey === event.economicKey &&
        bucket(fact.date) !== bucket(event.date),
    )
  )
    reasons.push(
      "This economic reference spans monthly threshold buckets; review credit/payment allocation.",
    );
  if (due >= BigInt(input.payablePaise) && due > BigInt(0))
    reasons.push(
      "Catch-up meets or exceeds current payable. A balanced, independently reviewed adjustment/recovery workpaper is required; withholding is not capped and payout is not made negative.",
    );
  if (over > BigInt(0))
    reasons.push(
      "Retained historical deductions exceed the calculated target; review an adjustment instead of creating an automatic refund.",
    );
  const basis = `${rule.section}; ${rule.basis}; ${rule.period} ${rule.treatment} threshold; base ${periodBase} paise; prior deductions ${previousDeducted} paise; current rate ${rateBps} bps; expected ${expected} paise; current deduction ${due} paise. ${rule.source}`;
  return {
    year: automaticTdsYear.code,
    ruleId: rule.id,
    section: rule.section,
    event: {
      ...event,
      taxTargetNumerator: String(currentNumerator),
      deductedPaise: Number(due),
    },
    rateBps,
    periodBasePaise: String(periodBase),
    economicBasePaise: String(after),
    incrementPaise: String(increment),
    expectedTaxPaise: Number(expected),
    previousDeductedPaise: Number(previousDeducted),
    withholdingPaise: Number(due),
    overdeductedPaise: Number(over),
    requiresAdjustment: reasons.length > 0,
    adjustmentReasons: reasons,
    basis,
    aggregateRevision: input.aggregateRevision,
    ...(certificate ? { certificate } : {}),
  };
}
