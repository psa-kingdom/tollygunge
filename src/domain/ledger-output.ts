export const escapeLedgerHtml = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const small = [
  "Zero",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const tens = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
];
function words(n: number): string {
  if (n < 20) return small[n];
  if (n < 100)
    return tens[Math.floor(n / 10)] + (n % 10 ? " " + small[n % 10] : "");
  if (n < 1000)
    return (
      small[Math.floor(n / 100)] +
      " Hundred" +
      (n % 100 ? " " + words(n % 100) : "")
    );
  return (
    words(Math.floor(n / 1000)) +
    " Thousand" +
    (n % 1000 ? " " + words(n % 1000) : "")
  );
}
export function ledgerAmountWords(value: string | number) {
  const amount = BigInt(value),
    absolute = amount < BigInt(0) ? -amount : amount,
    rupees = absolute / BigInt(100),
    paise = Number(absolute % BigInt(100));
  if (rupees > BigInt(90000000000))
    throw Error("Amount in words exceeds the supported voucher range.");
  let rest = rupees;
  const parts: string[] = [];
  for (const [divisor, label] of [
    [10000000, "Crore"],
    [100000, "Lakh"],
    [1000, "Thousand"],
  ] as const) {
    const part = rest / BigInt(divisor);
    if (part) parts.push(words(Number(part)) + " " + label);
    rest %= BigInt(divisor);
  }
  if (rest || !parts.length) parts.push(words(Number(rest)));
  return (
    (amount < BigInt(0) ? "Minus " : "") +
    "Rupees " +
    parts.join(" ") +
    (paise ? " and " + words(paise) + " Paise" : "") +
    " only"
  );
}
