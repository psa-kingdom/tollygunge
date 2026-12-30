import { ledgerDate } from "./ledger-system";
import { uuid } from "./operations";
export type OpeningTarget = {
  accountId: string;
  debitPaise: number;
  creditPaise: number;
};
export type OpeningCarry = { account_id: string; balance: string };
export function openingTargets(raw: unknown): OpeningTarget[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 500)
    throw Error("Enter 1–500 opening targets.");
  const used = new Set<string>();
  return raw.map((value) => {
    if (!value || typeof value !== "object")
      throw Error("Enter an opening target.");
    const accountId = uuid(value.accountId);
    if (used.has(accountId)) throw Error("Use one opening target per master.");
    used.add(accountId);
    for (const amount of [value.debitPaise, value.creditPaise])
      if (!Number.isSafeInteger(amount) || amount < 0 || amount > 9e12)
        throw Error("Enter non-negative opening amounts in paise.");
    if (value.debitPaise && value.creditPaise)
      throw Error(
        "An opening target has one debit or credit side; explicit zero is allowed.",
      );
    return {
      accountId,
      debitPaise: value.debitPaise,
      creditPaise: value.creditPaise,
    };
  });
}
export function openingDelta(
  targets: OpeningTarget[],
  carry: OpeningCarry[],
  date: string,
) {
  ledgerDate(date);
  const included = new Set(targets.map((row) => row.accountId));
  const missing = carry.filter(
    (row) => BigInt(row.balance) !== BigInt(0) && !included.has(row.account_id),
  );
  if (missing.length)
    throw Error(
      `Include an explicit target for every carried account before preparing. Missing account IDs: ${missing.map((row) => row.account_id).join(", ")}`,
    );
  const targetDifference = targets.reduce(
    (sum, row) => sum + BigInt(row.debitPaise) - BigInt(row.creditPaise),
    BigInt(0),
  );
  if (targetDifference !== BigInt(0))
    throw Error(
      "Opening targets do not balance. Choose explicit counterparts; no suspense or balancing line is added automatically.",
    );
  const previous = new Map(
    carry.map((row) => [row.account_id, BigInt(row.balance)]),
  );
  const lines = targets
    .map((row) => {
      const difference =
        BigInt(row.debitPaise) -
        BigInt(row.creditPaise) -
        (previous.get(row.accountId) ?? BigInt(0));
      if (difference > BigInt(9e12) || difference < BigInt(-9e12))
        throw Error("An opening adjustment exceeds the supported range.");
      return {
        accountId: row.accountId,
        debitPaise: difference > BigInt(0) ? Number(difference) : 0,
        creditPaise: difference < BigInt(0) ? Number(-difference) : 0,
        memo: "Reviewed opening target less existing posted carry",
      };
    })
    .filter((row) => row.debitPaise || row.creditPaise);
  if (lines.length < 2)
    throw Error(
      "Targets already match the posted carry. No opening journal is needed; keep the workpaper as reconciliation evidence.",
    );
  return lines;
}
