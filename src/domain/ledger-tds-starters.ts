import { automaticTdsYear, validateTdsRule, type TdsRule } from "./ledger-tds";
import { ledgerDate } from "./ledger-system";
export const tdsStarterProvenance = {
  id: "india-2026-27-resident-starter-v1",
  act: "https://www.incometaxindia.gov.in/documents/d/guest/income_tax_act_2025_as_amended_by_fa_act_2026-pdf",
  rates: "https://www.incometaxindia.gov.in/hi/w/tds-rates",
  transition:
    "https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/tds-compliance",
  amendmentReview:
    "Review Finance Act 2026, subsequent amendments and applicable notifications before activation. These starter rows do not establish payer/payee eligibility or certify statutory applicability.",
} as const;
const defaults = {
  period: "year" as const,
  treatment: "whole" as const,
  basis: "exclusive-gst" as const,
  rounding: "rupee" as const,
  noPanRateBps: 2000,
  effectiveFrom: automaticTdsYear.from,
  effectiveTo: automaticTdsYear.to,
  source: tdsStarterProvenance.act,
};
export const tdsStarterRules: TdsRule[] = [
  {
    ...defaults,
    id: "contractor",
    section: "393(1) [Table: Sl. No. 6(i)]",
    name: "Resident contractor / sub-contractor",
    rateBps: 200,
    individualRateBps: 100,
    periodLimitPaise: 10000000,
    billLimitPaise: 3000000,
  },
  {
    ...defaults,
    id: "professional",
    section: "393(1) [Table: Sl. No. 6(iii)]",
    name: "Professional services — other than technical/call-centre exceptions",
    rateBps: 1000,
    individualRateBps: 1000,
    periodLimitPaise: 5000000,
    billLimitPaise: 0,
  },
  {
    ...defaults,
    id: "technical",
    section: "393(1) [Table: Sl. No. 6(iii)]",
    name: "Technical services / specified 2% cases — applicability reviewed",
    rateBps: 200,
    individualRateBps: 200,
    periodLimitPaise: 5000000,
    billLimitPaise: 0,
  },
  {
    ...defaults,
    id: "rent-building",
    section: "393(1) [Table: Sl. No. 2(ii)]",
    name: "Rent — land, building, furniture and fittings",
    rateBps: 1000,
    individualRateBps: 1000,
    period: "month",
    periodLimitPaise: 5000000,
    billLimitPaise: 0,
  },
  {
    ...defaults,
    id: "rent-equipment",
    section: "393(1) [Table: Sl. No. 2(ii)]",
    name: "Rent — plant, machinery and equipment",
    rateBps: 200,
    individualRateBps: 200,
    period: "month",
    periodLimitPaise: 5000000,
    billLimitPaise: 0,
  },
  {
    ...defaults,
    id: "commission",
    section: "393(1) [Table: Sl. No. 1(ii)]",
    name: "Commission / brokerage other than insurance",
    rateBps: 200,
    individualRateBps: 200,
    periodLimitPaise: 2000000,
    billLimitPaise: 0,
  },
  {
    ...defaults,
    id: "goods",
    noPanRateBps: 500,
    section: "393(1) [Table: Sl. No. 8(ii)]",
    name: "Purchase of goods — preceding-turnover eligibility required",
    rateBps: 10,
    individualRateBps: 10,
    periodLimitPaise: 500000000,
    billLimitPaise: 0,
    treatment: "excess",
  },
];
export function starterTdsConfiguration() {
  const legacy: Record<string, string> = {
    contractor: "194C",
    professional: "194J",
    technical: "194J",
    "rent-building": "194I",
    "rent-equipment": "194I",
    commission: "194H",
    goods: "194Q",
  };
  return {
    enabled: false,
    automaticEnabled: false,
    automaticYear: automaticTdsYear.code,
    starterPack: tdsStarterProvenance.id,
    caSignedBy: "",
    caSignedOn: "",
    caSignoffReference: "",
    gstApplicable: false,
    requireGstSupply: true,
    sections: tdsStarterRules.map((rule) => ({
      ...rule,
      legacySection: legacy[rule.id],
    })),
  };
}
export function automaticTdsRules(payload: Record<string, unknown>): TdsRule[] {
  if (payload.automaticEnabled !== true) return [];
  if (
    payload.enabled !== true ||
    payload.automaticYear !== automaticTdsYear.code
  )
    throw Error(
      "Enable withholding and select FY 2026–27 before enabling automatic TDS.",
    );
  for (const key of ["caSignedBy", "caSignoffReference"])
    if (
      typeof payload[key] !== "string" ||
      String(payload[key]).trim().length < 3 ||
      String(payload[key]).length > 1000
    )
      throw Error(
        "Record the CA/designated finance reviewer's sign-off and reference before automatic TDS activation.",
      );
  ledgerDate(payload.caSignedOn);
  if (!Array.isArray(payload.sections) || !payload.sections.length)
    throw Error(
      "Add reviewed TDS rules before activating automatic calculation.",
    );
  const ids = new Set<string>();
  const rules = payload.sections
    .filter((raw) => {
      const row = raw as Record<string, unknown>;
      return (
        row.automaticSupported === true ||
        (row.automaticSupported !== false &&
          Boolean(row.id && row.effectiveFrom && row.effectiveTo))
      );
    })
    .map((raw) => {
      const rule = raw as TdsRule;
      validateTdsRule(rule);
      if (ids.has(rule.id))
        throw Error("Use distinct automatic TDS rule identities.");
      ids.add(rule.id);
      return rule;
    });
  if (!rules.length)
    throw Error("Add at least one reviewed automatic rule before activation.");
  return rules;
}
