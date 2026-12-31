import { ledgerAmount, type LedgerBook } from "./ledger-system";

/** Group whole rupees without converting exact paise to a floating-point number. */
export function ledgerOverviewMoney(paise: string) {
  const [whole, fraction] = ledgerAmount(paise).split(".");
  const negative = whole.startsWith("-");
  const grouped = new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 0,
  }).format(BigInt(negative ? whole.slice(1) : whole));
  return `${negative ? "−" : ""}₹${grouped}.${fraction}`;
}

export type LedgerBalance = {
  id: string;
  code: string;
  name: string;
  class: string;
  group_name: string;
  details: Record<string, string>;
  opening_paise: string;
  debit_paise: string;
  credit_paise: string;
  closing_paise: string;
  [key: string]: unknown;
};

/** Shared by reports and the overview, including contra entries and reversals. */
export function ledgerReportTotals(balances: LedgerBalance[]) {
  const total = (classes: string[], key: string, sign = 1) =>
    balances
      .filter((row) => classes.includes(row.class))
      .reduce(
        (sum, row) => sum + BigInt(String(row[key])) * BigInt(sign),
        BigInt(0),
      );
  const income =
    total(["income"], "credit_paise") - total(["income"], "debit_paise");
  const expense =
    total(["expense"], "debit_paise") - total(["expense"], "credit_paise");
  return {
    incomePaise: String(income),
    expensePaise: String(expense),
    surplusPaise: String(income - expense),
    assetsPaise: String(total(["asset"], "closing_paise")),
    liabilitiesPaise: String(total(["liability"], "closing_paise", -1)),
    fundsPaise: String(total(["fund"], "closing_paise", -1)),
    accumulatedSurplusPaise: String(
      -total(["income", "expense"], "closing_paise"),
    ),
  };
}

export type LedgerDestination = {
  /** Set only after the complete outgoing proposal was persisted successfully. */
  afterSave?: true;
  module:
    | "Overview"
    | "Vouchers"
    | "Pending"
    | "Daybook"
    | "Settings"
    | "Master creation"
    | "Opening workpapers"
    | "TDS workpapers"
    | "GST workpapers"
    | "Chart of accounts"
    | "Reports"
    | "Import"
    | "Events";
  area?: string;
  filter?: string;
  search?: string;
  allDates?: boolean;
  recordId?: string;
  from?: string;
  to?: string;
};
export type LedgerOverviewData = {
  book: LedgerBook;
  from: string;
  to: string;
  asOf: string;
  closedPeriod: string | null;
  totals: ReturnType<typeof ledgerReportTotals>;
  permissions: {
    prepare: boolean;
    review: boolean;
    post: boolean;
    configure: boolean;
  };
  queue: { drafts: number; review: number; approved: number; returned: number };
  readiness: {
    id: string;
    label: string;
    complete: boolean;
    destination: LedgerDestination;
  }[];
  trend: { month: string; income_paise: string; expense_paise: string }[];
  trendFrom: string;
  recent: {
    id: string;
    number: string;
    kind: string;
    entry_date: string;
    narration: string;
    total_paise: string;
  }[];
  events: {
    id: string;
    name: string;
    income_paise: string;
    expense_paise: string;
    vouchers: number;
  }[];
  coverage: { linked: number; unlinked: number; eventCount: number };
  sources: {
    pendingOwnership: number;
    awaitingTransfer: number;
    inTransit: number;
  } | null;
};
