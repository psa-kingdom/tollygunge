export type FinanceOverviewData = {
  months: string[];
  finance: { month: string; source: string; kind: string; status: string; amount_paise: string }[];
  membership: { month: string; amount_paise: string }[];
  pendingCount: number;
  basis: string;
};

function paise(value: string) {
  if (!/^\d+$/.test(value)) throw new Error("Invalid finance amount.");
  const amount = Number(value);
  if (!Number.isSafeInteger(amount)) throw new Error("Finance amount exceeds display range.");
  return amount;
}

export function operationalFinanceOverview(data: FinanceOverviewData) {
  const months = data.months.map(month => ({ month, membership: 0, event: 0, other: 0, refunds: 0, expenses: 0 }));
  const byMonth = new Map(months.map(row => [row.month, row]));
  for (const row of data.membership) {
    const month = byMonth.get(row.month);
    if (month) month.membership += paise(row.amount_paise);
  }
  for (const row of data.finance) {
    if (row.status !== "approved") continue;
    const month = byMonth.get(row.month);
    if (!month) continue;
    const amount = paise(row.amount_paise);
    if (row.kind === "refund") month.refunds += amount;
    else if (row.kind === "expenses") month.expenses += amount;
    else if (row.kind === "receipt" || row.kind === "income") {
      if (row.source === "event") month.event += amount;
      else month.other += amount;
    }
  }
  const total = (field: "membership" | "event" | "other" | "refunds" | "expenses") =>
    months.reduce((sum, month) => sum + month[field], 0);
  const membership = total("membership"), event = total("event"), other = total("other"),
    refunds = total("refunds"), expenses = total("expenses"),
    receipts = membership + event + other;
  return { months, membership, event, other, refunds, expenses, receipts,
    net: receipts - refunds - expenses, pendingCount: data.pendingCount };
}
