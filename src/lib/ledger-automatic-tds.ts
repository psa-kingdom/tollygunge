import "server-only";
import { tdsWorkpaperProof } from "./ledger-tds-workpaper-proof";
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import {
  calculateVoucher,
  rupeesToPaise,
  percentageToBps,
} from "@/domain/accounting-voucher";
import { automaticTdsRules } from "@/domain/ledger-tds-starters";
import {
  automaticTdsYear,
  calculateAutomaticTds,
  type TdsCalculation,
  type TdsCertificate,
} from "@/domain/ledger-tds";
import { tdsPayeeKey, type TdsHistoryFact } from "@/domain/ledger-tds-history";
import { ledgerDate } from "@/domain/ledger-system";
import { uuid, text } from "@/domain/operations";
import { approvedBookConfiguration, ledgerInput } from "./ledger-book-api";
import { OperationError } from "./operation-api";
export type AutomaticTdsSnapshot = TdsCalculation & {
  workpaperId?: string;
  reuseAdjustmentEventId?: string;
  approvedException?: boolean;
  schemaVersion: 1;
  enabled: true;
  payeeKey: string;
  payeeAccountId: string;
  eventKey: string;
  economicKey: string;
  triggerDate: string;
  triggerKind: "credit" | "payment" | "advance";
  configuration: {
    id: string;
    version: number;
    effectiveFrom: string;
    caSignedBy: string;
    caSignedOn: string;
    caSignoffReference: string;
  };
  payer: {
    configurationId: string;
    configurationVersion: number;
    pan: string;
    tan: string;
  };
  payee: {
    name: string;
    pan: string;
    identityReference: string;
    deductee: string;
    residency: string;
    version: number;
  };
  history: { id: string; version: number; coverageThrough: string };
};
const sectionKey = (value: unknown) =>
  String(value ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
const reference = (value: unknown, label: string) =>
  text(value, label, 160, 1).normalize("NFC").trim().toUpperCase();

/** Caller holds the book advisory lock for writes; no calculation mutates tax history. */
export async function automaticBookTds(
  db: PoolClient,
  book: string,
  entryDate: string,
  raw: Record<string, unknown>,
  voucherId?: unknown,
  requireRevision = false,
  allocationKind?: "advance" | "payment",
): Promise<AutomaticTdsSnapshot | undefined> {
  if (
    !raw.automaticTds ||
    typeof raw.automaticTds !== "object" ||
    (raw.automaticTds as Record<string, unknown>).enabled !== true
  )
    return undefined;
  const linkedRequest = raw.automaticTds as Record<string, unknown>;
  if (linkedRequest.workpaperId)
    return tdsWorkpaperProof(
      db,
      book,
      entryDate,
      raw,
      voucherId,
      requireRevision,
      async (proposal, allocation) =>
        automaticBookTds(
          db,
          book,
          String(proposal.entryDate),
          proposal.voucher as Record<string, unknown>,
          undefined,
          false,
          allocation,
        ),
    );
  if (raw.kind !== "expense")
    throw new OperationError(
      "Prepare advance/payment or tax-adjustment journals through a reviewed TDS workpaper. Automatic deduction on ordinary invoices applies to expense credits.",
      409,
      "tds_workpaper_required",
    );
  const request = raw.automaticTds as Record<string, unknown>;
  const triggerDate = ledgerInput(() => ledgerDate(request.triggerDate));
  if (triggerDate !== entryDate)
    throw new OperationError(
      "An ordinary expense credit uses its actual voucher credit date. Earlier payments or advances must be retained in reviewed tax history or a linked workpaper.",
    );
  if (triggerDate < automaticTdsYear.from || triggerDate > automaticTdsYear.to)
    throw new OperationError(
      "Automatic TDS supports FY 2026–27 only; retain earlier deductions as historical facts and review later-year rules separately.",
    );
  if (request.triggerKind !== (allocationKind ?? "credit"))
    throw new OperationError(
      "Use the credit trigger for an expense invoice. Prepare payment/advance allocation through a reviewed TDS workpaper.",
      409,
      "tds_workpaper_required",
    );
  const policy = await approvedBookConfiguration(db, book, "tds", triggerDate);
  const rules = ledgerInput(() =>
    policy ? automaticTdsRules(policy.payload) : [],
  );
  const rule = rules.find((row) => row.id === request.ruleId);
  if (!policy || !rule)
    throw new OperationError(
      "Independently approve the CA-signed FY 2026–27 rule pack and choose an automatic rule effective on this trigger date.",
      409,
    );
  const company = await approvedBookConfiguration(
    db,
    book,
    "company",
    triggerDate,
  );
  const pan = String(company?.payload.pan ?? "")
      .trim()
      .toUpperCase(),
    tan = String(company?.payload.tan ?? "")
      .trim()
      .toUpperCase();
  if (
    !company ||
    !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan) ||
    !/^[A-Z]{4}[0-9]{5}[A-Z]$/.test(tan)
  )
    throw new OperationError(
      "Review this book's own PAN and TAN in organisation settings before automatic withholding. The two books are separate legal deductors.",
      409,
    );
  if (rule.id === "goods") {
    if (company.payload.previousYearTurnoverYear !== "2025-26")
      throw new OperationError(
        "Review FY 2025–26 turnover before using the FY 2026–27 goods-purchase rule.",
        409,
      );
    const turnover = String(company.payload.previousYearTurnoverRupees ?? "");
    if (
      !turnover ||
      !String(company.payload.previousYearTurnoverSource ?? "").trim() ||
      ledgerInput(() => rupeesToPaise(turnover, true)) <= 1000000000
    )
      throw new OperationError(
        "The goods-purchase rule needs reviewed preceding-year turnover above ₹10 crore and its source. Do not assume payer eligibility.",
        409,
      );
  }
  const payeeAccountId = ledgerInput(() => uuid(request.payeeAccountId));
  const payee = (
    await db.query(
      "SELECT id,name,version,details FROM tpa.finance_book_accounts WHERE book_id=$1 AND id=$2 AND status='approved' AND active FOR SHARE",
      [book, payeeAccountId],
    )
  ).rows[0];
  if (!payee)
    throw new OperationError(
      "Choose a reviewed, active payee master belonging to this book.",
    );
  const details = payee.details as Record<string, string>;
  if (
    details.tdsApplicable !== "true" ||
    !details.tdsSection ||
    ![
      rule.id,
      rule.section,
      ...policy.payload.sections
        .filter((row: { id: string }) => row.id === rule.id)
        .map((row: { legacySection?: string }) => row.legacySection),
    ]
      .filter(Boolean)
      .some((value) => sectionKey(value) === sectionKey(details.tdsSection))
  )
    throw new OperationError(
      "Review TDS applicability and the matching section on this payee master before automatic deduction.",
      409,
    );
  const deductee = details.tdsDeductee,
    residency = details.tdsResidency;
  if (
    ![
      "Company",
      "Firm / LLP",
      "Individual / HUF",
      "Trust / society / other",
    ].includes(deductee) ||
    !["Resident", "Non-resident"].includes(residency)
  )
    throw new OperationError(
      "Review the payee's deductee category and residency. Neither is inferred from the account name.",
      409,
    );
  const payeePan = String(details.pan || details.employeePan || "")
      .trim()
      .toUpperCase(),
    identityReference = details.tdsIdentityReference || "";
  const payeeKey = ledgerInput(() => tdsPayeeKey(payeePan, identityReference));
  if (details.tdsPanAvailable === "No" && payeePan)
    throw new OperationError(
      "The payee's PAN and PAN-availability declaration disagree. Review the master before calculating.",
      409,
    );
  if (details.tdsPanAvailable === "Yes" && !payeePan)
    throw new OperationError(
      "The master declares PAN available but does not contain it. Complete the reviewed PAN before calculating.",
      409,
    );
  const aliases = (
    await db.query(
      "SELECT id,version,details FROM tpa.finance_book_accounts WHERE book_id=$1 AND status='approved' AND details->>'tdsApplicable'='true' AND ($2<>'' AND upper(coalesce(details->>'pan',details->>'employeePan',''))=$2 OR $2='' AND upper(coalesce(details->>'tdsIdentityReference',''))=upper($3)) ORDER BY id",
      [book, payeePan, identityReference],
    )
  ).rows;
  if (
    aliases.some(
      (alias) =>
        (alias.details.tdsDeductee && alias.details.tdsDeductee !== deductee) ||
        (alias.details.tdsResidency &&
          alias.details.tdsResidency !== residency),
    )
  )
    throw new OperationError(
      "Aliases for this canonical payee disagree on deductee category or residency. Review them before automatic calculation.",
      409,
    );
  const documentIds = Array.isArray(raw.documentIds)
    ? ledgerInput(() => raw.documentIds as unknown[]).map((id) =>
        ledgerInput(() => uuid(id)),
      )
    : [];
  if (documentIds.length > 10)
    throw new OperationError("Choose up to ten approved supporting documents.");
  let financialDocumentId = "";
  if (documentIds.length) {
    const documents = (
      await db.query(
        "SELECT id,party_id FROM tpa.finance_book_documents WHERE book_id=$1 AND id=ANY($2::uuid[]) AND posting_required",
        [book, documentIds],
      )
    ).rows;
    if (
      documents.some(
        (document) => document.party_id && document.party_id !== payeeAccountId,
      )
    )
      throw new OperationError(
        "The automatic TDS payee must match the approved financial document's party.",
        409,
      );
    if (documents.length > 1)
      throw new OperationError(
        "Use one posting-required financial document per voucher.",
      );
    financialDocumentId = documents[0]?.id ?? "";
  }
  const baseline = (
    await db.query(
      "SELECT *,coverage_through::text AS coverage_date FROM tpa.finance_book_tds_history_batches WHERE book_id=$1 AND status='approved' ORDER BY approved_at DESC,id DESC LIMIT 1 FOR SHARE",
      [book],
    )
  ).rows[0];
  if (
    !baseline ||
    !baseline.complete_declaration ||
    baseline.deductor_tan !== tan
  )
    throw new OperationError(
      "Import and independently review complete FY 2026–27 tax history for this book's TAN, or an explicit reviewed zero declaration. Missing history is not zero.",
      409,
    );
  const imported = (baseline.rows as TdsHistoryFact[]).filter(
    (row) => row.payeeKey === payeeKey,
  );
  const allRuleIds = new Set(
    policy.payload.sections.map(
      (row: { id?: string; section: string }) => row.id || row.section,
    ),
  );
  if (
    imported.some(
      (row) => row.date >= automaticTdsYear.from && !allRuleIds.has(row.ruleId),
    )
  )
    throw new OperationError(
      "Historical rule references for this payee are not mapped to the reviewed pack. Resolve the history mapping before automatic calculation.",
      409,
    );
  const economicKey = reference(
      request.economicKey,
      "Economic / invoice reference",
    ),
    eventKey = financialDocumentId
      ? `DOCUMENT:${financialDocumentId.toUpperCase()}`
      : reference(request.eventKey, "Tax-event reference");
  if (
    imported.some(
      (row) =>
        row.economicKey === economicKey && row.date < automaticTdsYear.from,
    )
  )
    throw new OperationError(
      "This economic reference includes an earlier-year credit/payment. Retain its historical tax treatment through a reviewed allocation workpaper rather than applying the new-year rule again.",
      409,
      "tds_workpaper_required",
    );
  const reversals = (
    await db.query(
      "SELECT r.id,r.entry_date::text AS reversal_date,o.payload->'automaticTds' AS tax FROM tpa.finance_book_vouchers r JOIN tpa.finance_book_vouchers o ON o.book_id=r.book_id AND o.id=r.reversal_of WHERE r.book_id=$1 AND r.status='posted' AND o.payload->'automaticTds'->>'payeeKey'=$2 AND o.payload->'automaticTds'->>'ruleId'=$3 AND o.payload->'automaticTds'->>'reuseAdjustmentEventId' IS NULL",
      [book, payeeKey, rule.id],
    )
  ).rows;
  for (const reversal of reversals) {
    const original = reversal.tax.event,
      correction = imported.find(
        (fact) => fact.eventKey === `REVERSAL:${reversal.id.toUpperCase()}`,
      );
    if (
      baseline.coverage_date < reversal.reversal_date ||
      !correction ||
      correction.economicKey !== original.economicKey ||
      correction.kind !==
        (original.kind === "credit" ? "credit-reversal" : "payment-reversal") ||
      correction.basePaise !== -original.basePaise ||
      BigInt(correction.taxTargetNumerator) !==
        -BigInt(original.taxTargetNumerator) ||
      correction.deductedPaise !== 0
    )
      throw new OperationError(
        "A posted tax-linked reversal requires reviewed history reconciliation before further automatic TDS. Import the retained original facts plus an exact negative-base/liability correction keyed REVERSAL:<reversal voucher ID>; actual deductions remain unchanged and any recovery/refund is reviewed separately.",
        409,
        "tds_reversal_reconciliation_required",
      );
  }
  const posted = (
    await db.query(
      "SELECT id,version,payload->'automaticTds' AS tax FROM tpa.finance_book_vouchers WHERE book_id=$1 AND status='posted' AND id<>coalesce($2::uuid,'00000000-0000-0000-0000-000000000000'::uuid) AND payload->'automaticTds'->>'schemaVersion'='1' AND payload->'automaticTds'->>'payeeKey'=$3 AND payload->'automaticTds'->>'ruleId'=$4 AND payload->'automaticTds'->>'reuseAdjustmentEventId' IS NULL AND (payload->'automaticTds'->'event'->>'date')::date>$5::date ORDER BY id LIMIT 10001",
      [
        book,
        voucherId ? ledgerInput(() => uuid(voucherId)) : null,
        payeeKey,
        rule.id,
        baseline.coverage_date,
      ],
    )
  ).rows;
  if (posted.length > 10000)
    throw new OperationError(
      "The automatic aggregate exceeds 10,000 retained events. Review a new complete history cutover before continuing.",
      409,
    );
  const history = [
    ...imported.filter(
      (row) => row.ruleId === rule.id && row.date >= automaticTdsYear.from,
    ),
    ...posted.map((row) => row.tax.event),
  ];
  if (
    !allocationKind &&
    history.some(
      (fact) => fact.economicKey === economicKey && fact.kind === "credit",
    )
  )
    throw new OperationError(
      "A credit for this economic reference is already in reviewed tax history. Use the original invoice or a reviewed allocation workpaper instead of recording it twice.",
      409,
      "tds_duplicate_economic_credit",
    );
  const revision = createHash("sha256")
    .update(
      JSON.stringify({
        book,
        policy: [policy.id, policy.version],
        company: [company.id, company.version],
        baseline: [baseline.id, baseline.version],
        aliases: aliases.map((alias) => [alias.id, alias.version]),
        posted: posted.map((row) => [row.id, row.version]),
      }),
    )
    .digest("hex");
  if (requireRevision && request.aggregateRevision !== revision)
    throw new OperationError(
      "The TDS aggregate, reviewed history, payee or rule pack changed. Return and re-save this voucher for a fresh independent review.",
      409,
      "tds_aggregate_changed",
    );
  const base = ledgerInput(() =>
    calculateVoucher({ ...raw, withholdingPaise: 0, withholdingNote: "" }),
  );
  let certificate: TdsCertificate | undefined;
  if (details.ldcNumber) {
    if (
      ![
        "ldcFrom",
        "ldcValid",
        "ldcRate",
        "ldcLimit",
        "ldcSource",
        "ldcTan",
        "ldcSection",
      ].every((key) => typeof details[key] === "string" && details[key].trim())
    )
      throw new OperationError(
        "Complete the reviewed certificate dates, rate, ceiling, source, TAN and section before applying a lower deduction.",
        409,
      );
    if (
      details.ldcTan?.toUpperCase() !== tan ||
      ![rule.id, rule.section].some(
        (value) => sectionKey(value) === sectionKey(details.ldcSection),
      )
    )
      throw new OperationError(
        "Review the lower-deduction certificate's deductor TAN and covered section before use.",
        409,
      );
    certificate = {
      number: details.ldcNumber,
      from: details.ldcFrom,
      to: details.ldcValid,
      rateBps: ledgerInput(() => percentageToBps(details.ldcRate || "")),
      maximumBasePaise: ledgerInput(() =>
        rupeesToPaise(details.ldcLimit || "", true),
      ),
      source: details.ldcSource,
      reviewed: true,
    };
  }
  const computed = ledgerInput(() =>
    calculateAutomaticTds({
      rule,
      history,
      event: {
        eventKey,
        economicKey,
        date: triggerDate,
        kind: allocationKind ?? "credit",
        basePaise: rule.basis === "gross" ? base.totalPaise : base.basePaise,
      },
      historyComplete: true,
      coverageThrough: baseline.coverage_date,
      aggregateRevision: revision,
      deductee: deductee === "Individual / HUF" ? "individual-huf" : "other",
      panAvailable: Boolean(payeePan),
      resident: residency === "Resident",
      payablePaise: base.totalPaise,
      certificate,
    }),
  );
  return {
    ...computed,
    schemaVersion: 1,
    enabled: true,
    payeeKey,
    payeeAccountId,
    eventKey,
    economicKey,
    triggerDate,
    triggerKind: allocationKind ?? "credit",
    configuration: {
      id: policy.id,
      version: policy.version,
      effectiveFrom: policy.effective_from,
      caSignedBy: policy.payload.caSignedBy,
      caSignedOn: policy.payload.caSignedOn,
      caSignoffReference: policy.payload.caSignoffReference,
    },
    payer: {
      configurationId: company.id,
      configurationVersion: company.version,
      pan,
      tan,
    },
    payee: {
      name: payee.name,
      pan: payeePan,
      identityReference,
      deductee,
      residency,
      version: payee.version,
    },
    history: {
      id: baseline.id,
      version: baseline.version,
      coverageThrough: baseline.coverage_date,
    },
  };
}
