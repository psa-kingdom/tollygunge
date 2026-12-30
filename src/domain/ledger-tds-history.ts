import { rupeesToPaise, percentageToBps } from "./accounting-voucher";
import { ledgerDate } from "./ledger-system";
import type { ImportCells } from "./onboarding-import";
import type { TdsFact } from "./ledger-tds";
export type TdsHistoryFact = TdsFact & {
  payeeKey: string;
  ruleId: string;
  source: string;
  sourceRow?: number;
  deductorTan: string;
};
export const tdsHistoryColumns = [
  "Date",
  "Deductor TAN",
  "Payee PAN",
  "No-PAN identity reference",
  "Rule ID",
  "Tax-event reference",
  "Economic reference",
  "Trigger",
  "Credit/payment base INR",
  "Deferred / liable base INR",
  "Reviewed rate %",
  "Already deducted INR",
  "Source reference",
  "Exact liability numerator (optional)",
];
export function tdsPayeeKey(pan: string, identityReference = "") {
  if (pan.trim()) {
    const canonical = pan.trim().toUpperCase();
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(canonical))
      throw Error(
        "Enter a valid reviewed payee PAN or an explicit no-PAN identity reference.",
      );
    return "PAN:" + canonical;
  }
  const reference = identityReference.trim().toUpperCase();
  if (reference.length < 3 || reference.length > 100)
    throw Error(
      "A payee without PAN needs a stable, reviewed identity reference shared by its aliases.",
    );
  return "NO-PAN:" + reference;
}
export function validateTdsHistoryFacts(
  raw: unknown,
  coverageThrough: string,
  deductorTan: string,
): TdsHistoryFact[] {
  ledgerDate(coverageThrough);
  if (coverageThrough < "2026-03-31" || coverageThrough > "2027-03-31")
    throw Error(
      "Historical coverage must end between 31 March 2026 and 31 March 2027.",
    );
  if (!/^[A-Z]{4}[0-9]{5}[A-Z]$/.test(deductorTan))
    throw Error("Enter the selected book's reviewed TAN.");
  if (!Array.isArray(raw) || raw.length > 500)
    throw Error("Supply at most 500 reviewed historical tax facts.");
  const keys = new Set<string>();
  return raw.map((value) => {
    if (!value || typeof value !== "object")
      throw Error("Enter historical tax facts.");
    const row = value as TdsHistoryFact;
    ledgerDate(row.date);
    if (row.date > coverageThrough)
      throw Error("A historical row falls after the declared coverage date.");
    if (row.deductorTan !== deductorTan)
      throw Error(
        "A historical row belongs to another TAN. Keep the two books' tax history separate.",
      );
    if (
      !/^(PAN:[A-Z]{5}[0-9]{4}[A-Z]|NO-PAN:.{3,100})$/.test(row.payeeKey) ||
      row.payeeKey !== row.payeeKey.toUpperCase()
    )
      throw Error(
        "Every historical row needs a canonical reviewed payee identity.",
      );
    for (const field of [
      "ruleId",
      "eventKey",
      "economicKey",
      "source",
    ] as const)
      if (
        typeof row[field] !== "string" ||
        !row[field].trim() ||
        row[field].length > (field === "source" ? 1000 : 160)
      )
        throw Error(
          "Keep the rule, event, economic and source references with every historical row.",
        );
    if (
      ![
        "credit",
        "payment",
        "advance",
        "credit-reversal",
        "payment-reversal",
      ].includes(row.kind)
    )
      throw Error(
        "Choose credit, payment or advance for historical tax triggers.",
      );
    if (
      ["credit-reversal", "payment-reversal"].includes(row.kind)
        ? row.basePaise >= 0 ||
          row.deductedPaise !== 0 ||
          Number(row.taxTargetNumerator)>0
        : row.basePaise < 0 || row.taxTargetNumerator.startsWith("-")
    )
      throw Error(
        "Credit reversals use a negative reviewed base/liability and retain actual deductions unchanged.",
      );
    for (const amount of [Math.abs(row.basePaise), row.deductedPaise])
      if (!Number.isSafeInteger(amount) || amount < 0 || amount > 9e12)
        throw Error(
          "Use non-negative historical amounts within the supported range.",
        );
    if (
      typeof row.taxTargetNumerator !== "string" ||
      !/^-?\d{1,32}$/.test(row.taxTargetNumerator)
    )
      throw Error("Retain an exact reviewed deferred-liability basis.");
    const key = row.payeeKey + ":" + row.ruleId + ":" + row.eventKey;
    if (keys.has(key))
      throw Error(
        "Duplicate historical tax-event references must be resolved before review.",
      );
    keys.add(key);
    return {
      date: row.date,
      deductorTan: row.deductorTan,
      payeeKey: row.payeeKey,
      ruleId: row.ruleId,
      eventKey: row.eventKey,
      economicKey: row.economicKey,
      kind: row.kind,
      basePaise: row.basePaise,
      taxTargetNumerator: row.taxTargetNumerator,
      deductedPaise: row.deductedPaise,
      source: row.source,
      ...(row.sourceRow ? { sourceRow: row.sourceRow } : {}),
    };
  });
}
export function parseTdsHistory(cells: ImportCells) {
  if (
    cells.length < 2 ||
    cells.length > 501 ||
    ![tdsHistoryColumns.length, tdsHistoryColumns.length - 1].includes(
      cells[0].length,
    ) ||
    tdsHistoryColumns
      .slice(0, cells[0].length)
      .some((heading, index) => heading !== cells[0][index]?.trim())
  )
    throw Error(
      "Use the tax-history template with unchanged headings and 1–500 rows.",
    );
  const errors: { row: number; message: string }[] = [],
    rows: TdsHistoryFact[] = [];
  for (const [index, values] of cells.slice(1).entries()) {
    const n = cells.sourceRows?.[index + 1] ?? index + 2,
      v = values.map((value) => value.trim());
    try {
      if (cells.cellErrors?.[n]) throw Error(cells.cellErrors[n]);
      const signed = (value: string) =>
        value.startsWith("-")
          ? -rupeesToPaise(value.slice(1), true)
          : rupeesToPaise(value, true);
      const base = signed(v[8]),
        deferred = signed(v[9]),
        rate = percentageToBps(v[10]),
        deducted = rupeesToPaise(v[11], true);
      if (Math.abs(deferred) > Math.abs(base))
        throw Error(
          "Reviewed deferred/liable base cannot exceed this event's recorded base.",
        );
      const row: TdsHistoryFact = {
        date: ledgerDate(v[0]),
        deductorTan: v[1].toUpperCase(),
        payeeKey: tdsPayeeKey(v[2], v[3]),
        ruleId: v[4],
        eventKey: v[5].trim().normalize("NFC").toUpperCase(),
        economicKey: v[6].trim().normalize("NFC").toUpperCase(),
        kind: v[7].toLowerCase() as TdsFact["kind"],
        basePaise: base,
        taxTargetNumerator: v[13] || String(BigInt(deferred) * BigInt(rate)),
        deductedPaise: deducted,
        source: v[12],
        sourceRow: n,
      };
      validateTdsHistoryFacts([row], "2027-03-31", row.deductorTan);
      rows.push(row);
    } catch (cause) {
      errors.push({ row: n, message: (cause as Error).message });
    }
  }
  return { rows, errors, valid: errors.length === 0 };
}
