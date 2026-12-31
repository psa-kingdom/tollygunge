import { ledgerAmount, ledgerDate, type LedgerUnit } from "./ledger-system";
import { ledgerReportTotals, type LedgerBalance } from "./ledger-overview";

export const analyticalScopes = [
  "mis",
  "ratios",
  "comparatives",
  "ageing",
  "notes",
] as const;
export type AnalyticalScope = (typeof analyticalScopes)[number];
export type AnalysisTable = {
  title: string;
  columns: string[];
  rows: string[][];
  accountIds?: string[];
};
export type LedgerAnalysis = {
  title: string;
  tables: AnalysisTable[];
  notes: string[];
};
export type AgeingEntry = {
  account_id: string;
  due_date?: string;
  voucher_id?: string;
  entry_date: string;
  debit_paise: string;
  credit_paise: string;
  purpose: string;
  number: string | null;
};
export function previousYearDate(date: string) {
  ledgerDate(date);
  const [year, month, day] = date.split("-").map(Number);
  if (year < 2)
    throw Error("Choose a dated period to compare with the previous year.");
  return `${String(year - 1).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(month === 2 && day === 29 ? 28 : day).padStart(2, "0")}`;
}
function ratio(numerator: bigint, denominator: bigint, percent = false) {
  if (denominator <= BigInt(0)) return "Not available";
  const sign = numerator < BigInt(0) ? "−" : "",
    n = numerator < BigInt(0) ? -numerator : numerator;
  const scaled =
    (n * (percent ? BigInt(10000) : BigInt(100)) + denominator / BigInt(2)) /
    denominator;
  return `${sign}${scaled / BigInt(100)}.${String(scaled % BigInt(100)).padStart(2, "0")}${percent ? "%" : " times"}`;
}
/** Reporting classification is explicit: unmatched inputs yield N/A, never invented zeros. */
export function ratioAnalysis(
  balances: LedgerBalance[],
  unit: LedgerUnit,
  decimals: number,
  principalRepaid?: string,
): LedgerAnalysis {
  const totals = ledgerReportTotals(balances);
  const tags = (row: LedgerBalance) =>
    [row.details.ledgerPurpose, row.group_name, row.details.statementHead]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
  const select = (pattern: RegExp, side = 1, opening = false) => {
    const rows = balances.filter(
      (row) =>
        pattern.test(tags(row)) &&
        (side === -1
          ? ["liability", "income"].includes(row.class)
          : ["asset", "expense"].includes(row.class)),
    );
    return rows.length
      ? rows.reduce(
          (sum, row) =>
            sum +
            (opening
              ? BigInt(row.opening_paise)
              : ["expense", "income"].includes(row.class)
                ? BigInt(row.debit_paise) - BigInt(row.credit_paise)
                : BigInt(row.closing_paise)) *
              BigInt(side),
          BigInt(0),
        )
      : null;
  };
  const classified = (nature: string, term: string) => {
    const all = balances.filter(
      (row) => row.class === nature && BigInt(row.closing_paise) !== BigInt(0),
    );
    if (
      all.some(
        (row) =>
          !row.details.currentNonCurrent ||
          row.details.currentNonCurrent === "Not applicable",
      )
    )
      return null;
    return all
      .filter((row) => row.details.currentNonCurrent === term)
      .reduce(
        (sum, row) =>
          sum +
          BigInt(row.closing_paise) *
            (nature === "liability" ? -BigInt(1) : BigInt(1)),
        BigInt(0),
      );
  };
  const ca = classified("asset", "Current"),
    cl = classified("liability", "Current"),
    debt = select(/borrow|loan|overdraft/, -1),
    equity = BigInt(totals.fundsPaise) + BigInt(totals.accumulatedSurplusPaise);
  const revenue = select(
      /revenue from operations|sales accounts|sale of services|sale of goods/,
      -1,
    ),
    pat = BigInt(totals.surplusPaise),
    interest = select(/finance costs|interest on loan/),
    dep = select(/depreciation|amortisation/),
    stock = select(/inventor|stock-in/),
    stockOpen = select(/inventor|stock-in/, 1, true),
    debtors = select(/sundry debtors|customer/),
    debtorsOpen = select(/sundry debtors|customer/, 1, true),
    creditors = select(/sundry creditors|vendor/, -1),
    creditorsOpen = select(/sundry creditors|vendor/, -1, true),
    purchases = select(/purchase accounts|purchase of goods/),
    dtl = select(/deferred tax liabil/, -1);
  const average = (a: bigint | null, b: bigint | null) =>
    a === null || b === null ? null : (a + b) / BigInt(2);
  const avgEquity = balances.some((row) => row.class === "fund")
    ? (equity +
        balances
          .filter((row) => ["fund", "income", "expense"].includes(row.class))
          .reduce((sum, row) => sum - BigInt(row.opening_paise), BigInt(0))) /
      BigInt(2)
    : null;
  const cogs =
    purchases === null || stock === null || stockOpen === null
      ? null
      : purchases + stockOpen - stock;
  const tax = select(/income tax expense|tax expense/);
  const ebit = interest === null || tax === null ? null : pat + interest + tax;
  const definitions: [
    string,
    string,
    bigint | null,
    bigint | null,
    boolean?,
  ][] = [
    ["Current ratio", "Current assets ÷ current liabilities", ca, cl],
    ["Debt-equity ratio", "Borrowings ÷ owners' funds", debt, equity],
    [
      "Interest coverage ratio",
      "Profit before interest and tax ÷ finance costs",
      ebit,
      interest,
    ],
    [
      "Debt service coverage ratio",
      "(Surplus + depreciation + finance costs) ÷ (finance costs + principal repaid)",
      principalRepaid === undefined || dep === null || interest === null
        ? null
        : pat + dep + interest,
      principalRepaid === undefined || interest === null
        ? null
        : interest + BigInt(principalRepaid),
    ],
    [
      "Inventory turnover",
      "Cost of goods sold ÷ average inventories",
      cogs,
      average(stock, stockOpen),
    ],
    [
      "Trade receivables turnover",
      "Operating revenue ÷ average trade receivables",
      revenue,
      average(debtors, debtorsOpen),
    ],
    [
      "Trade payables turnover",
      "Purchases ÷ average trade payables",
      purchases,
      average(creditors, creditorsOpen),
    ],
    [
      "Net capital turnover",
      "Operating revenue ÷ working capital",
      revenue,
      ca === null || cl === null ? null : ca - cl,
    ],
    [
      "Gross profit ratio",
      "(Operating revenue − cost of goods sold) ÷ operating revenue",
      cogs === null || revenue === null ? null : revenue - cogs,
      revenue,
      true,
    ],
    ["Net profit ratio", "Surplus ÷ operating revenue", pat, revenue, true],
    [
      "Return on equity",
      "Surplus ÷ average owners' funds",
      pat,
      avgEquity,
      true,
    ],
    [
      "Return on capital employed",
      "Profit before interest and tax ÷ (owners' funds + borrowings + deferred tax liability)",
      ebit,
      debt === null || dtl === null ? null : equity + debt + dtl,
      true,
    ],
    [
      "Quick ratio",
      "(Current assets − inventories) ÷ current liabilities",
      ca === null || stock === null ? null : ca - stock,
      cl,
    ],
  ];
  const amount = (value: bigint | null) =>
    value === null ? "Not mapped" : ledgerAmount(String(value), unit, decimals);
  return {
    title: "Ratio analysis",
    tables: [
      {
        title: "Reviewed reporting classifications",
        columns: ["Ratio", "Formula", "Numerator", "Denominator", "Result"],
        rows: definitions.map(([name, formula, n, d, percent]) => [
          name,
          formula,
          amount(n),
          amount(d),
          n === null || d === null ? "Not mapped" : ratio(n, d, percent),
        ]),
      },
    ],
    notes: [
      "A missing classification or non-positive denominator is not reported as a zero ratio. Review the master classifications before relying on these measures.",
      "Ratios are for the selected period and are not annualised. Debt service coverage requires a reviewed principal-repayment allocation; use the reviewed principal-allocation declaration on independently posted cash/bank-funded repayment journals; ordinary debit turnover does not establish principal repaid.",
      `Depreciation classified in the ledger: ${amount(dep)}. Operating revenue requires an explicit sales / revenue-from-operations classification.`,
    ],
  };
}

export function fifoAgeing(
  balances: LedgerBalance[],
  entries: AgeingEntry[],
  asOf: string,
  unit: LedgerUnit,
  decimals: number,
): LedgerAnalysis {
  ledgerDate(asOf);
  const rows: string[][] = [],
    accountIds: string[] = [];
  const calendarGroups = {
    receivables: new Map<string, bigint[]>(),
    payables: new Map<string, bigint[]>(),
  };
  const advances = { receivables: BigInt(0), payables: BigInt(0) };
  const addMonths = (date: string, months: number) => {
    const [year, month, day] = date.split("-").map(Number),
      last = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, month - 1 + months, Math.min(day, last)))
      .toISOString()
      .slice(0, 10);
  };
  for (const account of balances.filter((row) =>
    /sundry debtors|sundry creditors|customer|vendor/i.test(
      [row.group_name, row.details.ledgerPurpose].join(" "),
    ),
  )) {
    const side = account.class === "liability" ? -BigInt(1) : BigInt(1);
    const items = entries.filter((row) => row.account_id === account.id);
    let settlements = items.reduce((sum, row) => {
      const n = (BigInt(row.debit_paise) - BigInt(row.credit_paise)) * side;
      return sum + (n < BigInt(0) ? -n : BigInt(0));
    }, BigInt(0));
    const buckets = Array<bigint>(8).fill(BigInt(0));
    const creditDays = Number(
      account.details.paymentTerms?.match(/^Net (\d+) days$/i)?.[1] ??
        (account.details.paymentTerms === "Immediate" ? 0 : NaN),
    );
    const nature = account.class === "liability" ? "payables" : "receivables",
      limits = nature === "payables" ? [12, 24, 36] : [6, 12, 24, 36];
    const assessment = account.details.dueStatus || "Assessment not reviewed";
    const msme =
      account.details.msmeApplicable === "true" &&
      ["Micro", "Small"].includes(account.details.msmeType);
    const category =
      nature === "receivables"
        ? assessment
        : (/^Disputed/i.test(assessment) ? "Disputed dues: " : "") +
          (msme ? "MSME" : "Others");
    const calendar =
      calendarGroups[nature].get(category) ??
      Array<bigint>(limits.length + 3).fill(BigInt(0));
    calendarGroups[nature].set(category, calendar);
    for (const item of items) {
      let outstanding =
        (BigInt(item.debit_paise) - BigInt(item.credit_paise)) * side;
      if (outstanding <= BigInt(0)) continue;
      const applied = settlements < outstanding ? settlements : outstanding;
      outstanding -= applied;
      settlements -= applied;
      if (!outstanding) continue;
      const due =
        item.due_date ||
        (item.purpose === "opening"
          ? account.details.openingDue
          : Number.isFinite(creditDays)
            ? new Date(
                Date.parse(item.entry_date + "T00:00:00Z") +
                  creditDays * 86400000,
              )
                .toISOString()
                .slice(0, 10)
            : "");
      const calendarBucket = !due
        ? calendar.length - 1
        : due > asOf
          ? 0
          : 1 +
            limits.filter((months) => addMonths(due, months) <= asOf).length;
      calendar[calendarBucket] += outstanding;
      if (!due) {
        buckets[7] += outstanding;
        continue;
      }
      const days = Math.floor(
        (Date.parse(asOf + "T00:00:00Z") - Date.parse(due + "T00:00:00Z")) /
          86400000,
      );
      const bucket =
        days < 0
          ? 0
          : days <= 30
            ? 1
            : days <= 60
              ? 2
              : days <= 90
                ? 3
                : days <= 180
                  ? 4
                  : days <= 365
                    ? 5
                    : 6;
      buckets[bucket] += outstanding;
    }
    const net = buckets.reduce((sum, n) => sum + n, BigInt(0)) - settlements;
    advances[nature] += settlements;
    if (net !== BigInt(account.closing_paise) * side)
      throw Error(
        "Ageing does not reconcile with the posted account balance. Narrow the report or review imported opening coverage.",
      );
    rows.push([
      account.code + " · " + account.name,
      account.class === "liability" ? "Payable" : "Receivable",
      ...buckets.map((n) => ledgerAmount(String(n), unit, decimals)),
      ledgerAmount(String(settlements), unit, decimals),
      ledgerAmount(String(net), unit, decimals),
    ]);
    accountIds.push(account.id);
  }
  return {
    title: "Receivables and payables ageing",
    tables: [
      {
        title: "FIFO allocation at report end",
        columns: [
          "Account",
          "Nature",
          "Not due",
          "0–30 overdue",
          "31–60",
          "61–90",
          "91–180",
          "181–365",
          "Over 365",
          "Due date unknown",
          "Unallocated advances",
          "Net balance",
        ],
        rows,
        accountIds,
      },
      ...(["receivables", "payables"] as const).map((nature) => {
        const labels =
          nature === "receivables"
            ? [
                "Not due",
                "Less than 6 months",
                "6 months to 1 year",
                "1 to 2 years",
                "2 to 3 years",
                "More than 3 years",
                "Due date unknown",
              ]
            : [
                "Not due",
                "Less than 1 year",
                "1 to 2 years",
                "2 to 3 years",
                "More than 3 years",
                "Due date unknown",
              ];
        const totals = Array<bigint>(labels.length).fill(BigInt(0));
        const disclosureRows = [...calendarGroups[nature]].map(
          ([assessment, values]) => {
            values.forEach((n, i) => {
              totals[i] += n;
            });
            return [
              assessment,
              ...values.map((n) => ledgerAmount(String(n), unit, decimals)),
              ledgerAmount(
                String(values.reduce((sum, n) => sum + n, BigInt(0))),
                unit,
                decimals,
              ),
            ];
          },
        );
        disclosureRows.push([
          "Gross outstanding",
          ...totals.map((n) => ledgerAmount(String(n), unit, decimals)),
          ledgerAmount(
            String(totals.reduce((sum, n) => sum + n, BigInt(0))),
            unit,
            decimals,
          ),
        ]);
        disclosureRows.push([
          "Less: unallocated advances",
          ...labels.map(() => ""),
          ledgerAmount(String(advances[nature]), unit, decimals),
        ]);
        disclosureRows.push([
          "Net after advances",
          ...labels.map(() => ""),
          ledgerAmount(
            String(
              totals.reduce((sum, n) => sum + n, BigInt(0)) - advances[nature],
            ),
            unit,
            decimals,
          ),
        ]);
        return {
          title:
            nature === "receivables"
              ? "Trade receivables — disputed and doubtful assessments"
              : "Trade payables — MSME and disputed dues",
          columns: ["Reviewed classification", ...labels, "Total"],
          rows: disclosureRows,
        };
      }),
    ],
    notes: [
      "Posted vouchers through report end only. Settlements are allocated to the oldest posted charges (FIFO); this is not invoice-specific settlement matching.",
      "Due dates use the posted financial date plus the reviewed payment terms. Imported opening charges require their original opening due date; absent terms or due dates remain explicitly unknown.",
      "Unallocated advances are shown separately. Net totals reconcile to each posted account; proposed and pending records are excluded.",
      "Disclosure buckets use calendar-month anniversaries of the reviewed due date. MSME classification includes reviewed Micro/Small flags; Medium enterprises appear under Others. Missing receivable assessments and due dates remain explicit.",
    ],
  };
}
