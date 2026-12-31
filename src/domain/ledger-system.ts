import { organiserNames } from "./event-organiser";

export const ledgerBooks = [
  { id: "association", organiser: "TPA", name: organiserNames.TPA },
  {
    id: "study-circle",
    organiser: "CA CP Study Circle",
    name: organiserNames["CA CP Study Circle"],
  },
] as const;
export type LedgerBook = (typeof ledgerBooks)[number]["id"];
export function ledgerBook(value: unknown): LedgerBook {
  if (!ledgerBooks.some((book) => book.id === value))
    throw Error("Choose the association or study circle books.");
  return value as LedgerBook;
}
export function ledgerDate(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value.startsWith("0000-")
  )
    throw Error("Use a valid date in YYYY-MM-DD format.");
  const parsed = new Date(value + "T00:00:00Z");
  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== value
  )
    throw Error("Use a valid date in YYYY-MM-DD format.");
  return value;
}
export type NumberSeries = {
  prefix: string;
  category: string;
  pattern: string;
  width: number;
  start: number;
  reset: "never" | "year" | "month";
  yearStartMonth: number;
};
export function validateNumberSeries(value: NumberSeries) {
  for (const [name, part] of [
    ["prefix", value.prefix],
    ["category", value.category],
  ])
    if (
      typeof part !== "string" ||
      !/^[A-Z0-9_-]{0,20}$/.test(part) ||
      (name === "prefix" && !part)
    )
      throw Error(
        "Use uppercase letters, digits, underscores or hyphens in numbering codes.",
      );
  if (
    !Number.isSafeInteger(value.width) ||
    value.width < 1 ||
    value.width > 12 ||
    !Number.isSafeInteger(value.start) ||
    value.start < 1 ||
    value.start > 999999999999
  )
    throw Error("Choose a sequence start and width from 1 to 12 digits.");
  if (
    !["never", "year", "month"].includes(value.reset) ||
    !Number.isSafeInteger(value.yearStartMonth) ||
    value.yearStartMonth < 1 ||
    value.yearStartMonth > 12
  )
    throw Error("Choose a reset period and financial-year starting month.");
  if (
    typeof value.pattern !== "string" ||
    value.pattern.length > 160 ||
    !value.pattern.includes("{sequence}") ||
    !/^[A-Z0-9_./{}-]+$/i.test(value.pattern)
  )
    throw Error("Choose a numbering pattern containing {sequence}.");
  const tokens = [...value.pattern.matchAll(/\{([^{}]+)\}/g)].map(
    (match) => match[1],
  );
  if (
    tokens.some(
      (token) =>
        ![
          "prefix",
          "category",
          "date",
          "yyyy",
          "yy",
          "mm",
          "dd",
          "fy",
          "sequence",
        ].includes(token),
    ) ||
    value.pattern.replace(/\{[^{}]+\}/g, "").match(/[{}]/)
  )
    throw Error("Use the supported numbering fields.");
  if (
    value.reset !== "never" &&
    !tokens.some((token) => ["date", "yyyy", "yy", "fy"].includes(token))
  )
    throw Error("Include a year or date when restarting the sequence.");
  if (
    value.reset === "month" &&
    !tokens.some((token) => ["date", "mm"].includes(token))
  )
    throw Error("Include a month or full date for a monthly sequence.");
  if (
    value.reset === "year" &&
    value.yearStartMonth !== 1 &&
    !tokens.some((token) => ["fy", "date"].includes(token)) &&
    !tokens.includes("mm")
  )
    throw Error(
      "Include a financial year, full date or month when restarting at a financial-year boundary.",
    );
}
export function voucherNumber(
  series: NumberSeries,
  date: string,
  sequence: number,
) {
  validateNumberSeries(series);
  ledgerDate(date);
  if (
    !Number.isSafeInteger(sequence) ||
    sequence < 1 ||
    sequence > 999999999999
  )
    throw Error("Voucher sequence is outside the supported range.");
  const [year, month, day] = date.split("-");
  const start = Number(year) - (Number(month) < series.yearStartMonth ? 1 : 0);
  const parts: Record<string, string> = {
    prefix: series.prefix,
    category: series.category,
    date,
    yyyy: year,
    yy: year.slice(-2),
    mm: month,
    dd: day,
    fy: `${start}-${String(start + 1).slice(-2)}`,
    sequence: String(sequence).padStart(series.width, "0"),
  };
  const number = series.pattern.replace(
    /\{([^{}]+)\}/g,
    (_, token) => parts[token],
  );
  if (number.length > 180) throw Error("Voucher number is too long.");
  return {
    number,
    bucket:
      series.reset === "never"
        ? "all"
        : series.reset === "month"
          ? `${year}-${month}`
          : String(start),
  };
}
export const ledgerUnits = [
  { id: "rupees", label: "INR", divisor: BigInt(100) },
  { id: "hundreds", label: "INR in hundreds", divisor: BigInt(10000) },
  { id: "thousands", label: "INR in thousands", divisor: BigInt(100000) },
  { id: "lakhs", label: "INR in lakhs", divisor: BigInt(10000000) },
  { id: "crores", label: "INR in crores", divisor: BigInt(1000000000) },
] as const;
export type LedgerUnit = (typeof ledgerUnits)[number]["id"];
/** Exact display conversion; never change the stored integer-paise amount. */
export function ledgerAmount(
  paise: string | bigint,
  unit: LedgerUnit = "rupees",
  decimals = 2,
) {
  const selected = ledgerUnits.find((row) => row.id === unit);
  if (
    !selected ||
    !Number.isSafeInteger(decimals) ||
    decimals < 0 ||
    decimals > 4
  )
    throw Error("Choose a display unit and precision.");
  const amount = BigInt(paise),
    absolute = amount < BigInt(0) ? -amount : amount,
    scale = BigInt(10) ** BigInt(decimals);
  const rounded =
    (absolute * scale + selected.divisor / BigInt(2)) / selected.divisor;
  return `${amount < BigInt(0) && rounded > BigInt(0) ? "-" : ""}${rounded / scale}${decimals ? "." + String(rounded % scale).padStart(decimals, "0") : ""}`;
}
export type DatedPolicy = {
  id: string;
  version: number;
  effectiveFrom: string;
  effectiveTo?: string | null;
  status: string;
};
export function policyForDate<T extends DatedPolicy>(
  policies: readonly T[],
  date: string,
): T | undefined {
  ledgerDate(date);
  const active = policies.filter(
    (policy) =>
      policy.status === "approved" &&
      ledgerDate(policy.effectiveFrom) <= date &&
      (!policy.effectiveTo || ledgerDate(policy.effectiveTo) >= date),
  );
  active.sort(
    (a, b) =>
      b.effectiveFrom.localeCompare(a.effectiveFrom) || b.version - a.version,
  );
  if (
    active.length > 1 &&
    active[0].effectiveFrom === active[1].effectiveFrom &&
    active[0].version === active[1].version
  )
    throw Error("Overlapping policy versions need independent correction.");
  return active[0];
}
export function ledgerSearch(
  query: string,
  item: {
    code: string;
    name: string;
    tags?: readonly string[];
    purpose?: string;
    group?: string;
  },
) {
  const normalize = (text: string) =>
    text
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .replace(/[·,]/g, " ")
      .toLocaleLowerCase("en-IN");
  const content = normalize(
    [item.code, item.name, item.purpose, item.group, ...(item.tags || [])]
      .filter(Boolean)
      .join(" "),
  );
  return normalize(query)
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .every((token) => content.includes(token));
}
