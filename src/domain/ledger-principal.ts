type Line = { accountId: string; debitPaise: number; creditPaise: number };
type Master = {
  id: string;
  class: string;
  group_name: string;
  details: Record<string, string>;
};
/** Explicit reviewed cash-principal allocation; liability turnover alone is not debt service. */
export function principalRepaymentAllocation(
  lines: Line[],
  accounts: Master[],
) {
  const classification = (a: Master) =>
    [a.group_name, a.details?.ledgerPurpose].join(" ");
  const loans = new Set(
    accounts
      .filter(
        (a) =>
          a.class === "liability" &&
          /borrow|loan|overdraft/i.test(classification(a)),
      )
      .map((a) => a.id),
  );
  const banks = new Set(
    accounts
      .filter(
        (a) => a.class === "asset" && /cash|bank/i.test(classification(a)),
      )
      .map((a) => a.id),
  );
  const principal = lines
    .filter((l) => loans.has(l.accountId))
    .reduce(
      (sum, l) => sum + BigInt(l.debitPaise) - BigInt(l.creditPaise),
      BigInt(0),
    );
  const paid = lines
    .filter((l) => banks.has(l.accountId))
    .reduce(
      (sum, l) => sum + BigInt(l.creditPaise) - BigInt(l.debitPaise),
      BigInt(0),
    );
  if (
    principal <= BigInt(0) ||
    lines.some((l) => loans.has(l.accountId) && l.creditPaise > 0) ||
    paid < principal
  )
    throw Error(
      "A reviewed principal repayment needs a positive loan-liability debit funded by an approved cash/bank credit. Keep interest in its separate expense ledger; noncash conversions and refinancing are not classified automatically.",
    );
  return String(principal);
}
