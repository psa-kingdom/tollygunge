import { gstSupplyInput, gstSupplyError } from "./ledger-gst";
import { rupeesToPaise, percentageToBps } from "./accounting-voucher";
import { ledgerDate } from "./ledger-system";
import type { ImportCells } from "./onboarding-import";
export const legacyTransactionTemplates = {
  Expense: [
    "Entry",
    "Date *",
    "Vendor or Cash / Bank *",
    "Supplier Invoice No.",
    "Nature of Expense *",
    "Description",
    "Amount *",
    "GST Rate %",
    "GST Type",
    "Amount Includes GST",
    "Claim ITC",
    "Round Off",
    "Narration",
    "Voucher No.",
  ],
  Income: [
    "Entry",
    "Date *",
    "Customer or Cash / Bank *",
    "Invoice / Receipt Ref.",
    "Nature of Income *",
    "Description",
    "Amount *",
    "GST Rate %",
    "GST Type",
    "Amount Includes GST",
    "Round Off",
    "Narration",
    "Voucher No.",
  ],
  Journal: [
    "Entry",
    "Date *",
    "Ledger *",
    "Debit",
    "Credit",
    "GST Rate %",
    "GST Type",
    "Reference No.",
    "Narration",
    "Voucher No.",
  ],
  "Closing Balances": [
    "Ledger Name *",
    "Group",
    "Purpose",
    "Sub-Group",
    "Opening Debit",
    "Opening Credit",
    "Closing Debit",
    "Closing Credit",
  ],
  "Outstanding Bills": [
    "Party Name *",
    "Bill No.",
    "Bill Date *",
    "Due Date",
    "Pending Amount *",
  ],
};
const normal = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
export function legacyDate(value: string) {
  if (/^\d{2}-\d{2}-\d{4}$/.test(value))
    value = value.slice(6) + "-" + value.slice(3, 5) + "-" + value.slice(0, 2);
  return ledgerDate(value);
}
type Account = {
  id: string;
  code: string;
  name: string;
  class: string;
  details: Record<string, string>;
};
export type LegacyTransactionGroup = {
  key: string;
  date: string;
  narration: string;
  purpose: "normal";
  lines: {
    accountId: string;
    debitPaise: number;
    creditPaise: number;
    memo: string;
  }[];
  voucher: Record<string, unknown>;
  referenceSource: {
    sheet: string;
    rows: { row: number; values: Record<string, string> }[];
    originalNumber: string;
  };
};
export function legacyTransactions(
  sheets: { name: string; rows: ImportCells }[],
  accounts: Account[],
  options: {
    cgst?: string;
    sgst?: string;
    igst?: string;
    rounding?: string;
    supplierState?: string;
    placeOfSupply?: string;
    taxMode?: string;
  },
) {
  const groups = new Map<string, LegacyTransactionGroup>(),
    errors: { row: number; message: string }[] = [];
  const account = (name: string, classes?: string[]) => {
    const found = accounts.filter(
      (a) =>
        (normal(a.name) === normal(name) || a.code === name) &&
        (!classes || classes.includes(a.class)),
    );
    if (found.length !== 1)
      throw Error(`Map "${name}" to one approved master in this book.`);
    return found[0];
  };
  for (const sheet of sheets) {
    const headers = sheet.rows[0] ?? [],
      keys = headers.map(normal);
    const kind = keys.includes("vendororcashbank")
      ? "expense"
      : keys.includes("customerorcashbank")
        ? "income"
        : keys.includes("ledger") && keys.includes("debit")
          ? "journal"
          : normal(sheet.name).startsWith("expense")
            ? "expense"
            : normal(sheet.name).startsWith("income")
              ? "income"
              : normal(sheet.name).startsWith("journal")
                ? "journal"
                : "";
    if (!kind)
      throw Error(
        `Worksheet ${sheet.name} is not Expense, Income or Journal. Use opening/cutover import for Closing Balances and Outstanding Bills.`,
      );
    for (const [i, cells] of sheet.rows.slice(1).entries()) {
      const row = sheet.rows.sourceRows?.[i + 1] ?? i + 2;
      try {
        if (sheet.rows.cellErrors?.[row])
          throw Error(sheet.rows.cellErrors[row]);
        const get = (...names: string[]) => {
          const index = keys.findIndex((k) => names.map(normal).includes(k));
          return index < 0 ? "" : (cells[index]?.trim() ?? "");
        };
        const date = legacyDate(
            get("Date *", "Date", "Voucher Date", "Invoice Date"),
          ),
          entry = get("Entry", "Entry No.", "Sr No", "S.No."),
          ref = get(
            "Supplier Invoice No.",
            "Invoice / Receipt Ref.",
            "Reference No.",
            "Invoice No.",
            "Bill No.",
          ),
          number = get("Voucher No.", "Voucher Number", "Vch No."),
          narration = get("Narration") || ref || `Imported ${kind} ${date}`,
          party = get(
            "Vendor or Cash / Bank *",
            "Customer or Cash / Bank *",
            "Vendor",
            "Customer",
            "Party",
            "Paid From",
            "Received In",
          ),
          name = get(
            "Nature of Expense *",
            "Nature of Income *",
            "Expense Ledger",
            "Income Ledger",
            "Ledger *",
            "Ledger Name",
            "Account",
            "Particulars",
            "Ledger Account",
          );
        const key =
            `LEGACY:${kind}:${entry || number || [date, party, ref || row].join(":")}`.slice(
              0,
              120,
            ),
          rate = percentageToBps(
            get("GST Rate %", "GST Rate", "GST %").replace(/%$/, " ").trim() ||
              "0",
          ),
          mode = rate
            ? options.taxMode ||
              (/igst|inter/i.test(get("GST Type"))
                ? "igst"
                : /cgst|intra/i.test(get("GST Type"))
                  ? "split"
                  : "")
            : "none";
        if (rate && !["split", "igst"].includes(mode))
          throw Error(
            "Select explicit GST type and reviewed GST accounts before previewing taxable rows.",
          );
        const source = {
          sheet: sheet.name,
          rows: [
            {
              row,
              values: Object.fromEntries(
                headers.map((h, c) => [h, cells[c] ?? ""]),
              ),
            },
          ],
          originalNumber: number,
        };
        let group = groups.get(key);
        if (
          group &&
          (group.date !== date ||
            group.narration !== narration ||
            group.referenceSource.originalNumber !== number)
        )
          throw Error(
            "Rows sharing an entry must use the same date, narration and original number.",
          );
        if (!group) {
          group = {
            key,
            date,
            narration,
            purpose: "normal",
            lines: [],
            referenceSource: source,
            voucher:
              kind === "journal"
                ? { kind, lines: [], documentIds: [] }
                : {
                    kind,
                    counterAccountId: account(party).id,
                    reference: ref,
                    taxMode: mode,
                    inclusive: /^yes$/i.test(get("Amount Includes GST")),
                    recoverable:
                      kind === "expense" && /^yes$/i.test(get("Claim ITC")),
                    rounding:
                      (
                        {
                          nearest: "nearest",
                          up: "up",
                          down: "down",
                          none: "none",
                        } as Record<string, string>
                      )[get("Round Off").toLowerCase()] ?? "none",
                    roundingAccountId: options.rounding ?? "",
                    taxAccountIds:
                      mode === "split"
                        ? [options.cgst ?? "", options.sgst ?? ""]
                        : mode === "igst"
                          ? [options.igst ?? ""]
                          : [],
                    gstSupply: rate
                      ? {
                          supplierState: options.supplierState,
                          placeOfSupply: options.placeOfSupply,
                          supplyType: "domestic",
                        }
                      : undefined,
                    withholdingPaise: 0,
                    items: [],
                    documentIds: [],
                  },
          };
          groups.set(key, group);
        } else group.referenceSource.rows.push(...source.rows);
        if (kind === "journal") {
          const dr = rupeesToPaise(
              get("Debit", "Dr", "Debit Amount", "Dr Amount") || "0",
              true,
            ),
            cr = rupeesToPaise(
              get("Credit", "Cr", "Credit Amount", "Cr Amount") || "0",
              true,
            );
          if (Boolean(dr) === Boolean(cr))
            throw Error(
              "Enter exactly one debit or credit on each journal line.",
            );
          (group.voucher.lines as unknown[]).push({
            accountId: account(name).id,
            debitPaise: dr,
            creditPaise: cr,
            memo: get("Description") || narration,
          });
          if (rate) {
            const master = account(name);
            if (!["asset", "expense", "income"].includes(master.class))
              throw Error(
                "Taxed journal lines require an expense, asset or income master and explicit tax accounts.",
              );
            const supply = gstSupplyInput({
                supplierState: options.supplierState,
                placeOfSupply: options.placeOfSupply,
                supplyType: "domestic",
              }),
              error = gstSupplyError(mode as "split" | "igst", supply, true);
            if (error) throw Error(error);
            const taxIds =
              mode === "split" ? [options.cgst, options.sgst] : [options.igst];
            if (
              taxIds.some(
                (id) =>
                  !id ||
                  !accounts.some(
                    (a) =>
                      a.id === id &&
                      a.class ===
                        (master.class === "income" ? "liability" : "asset"),
                  ),
              )
            )
              throw Error(
                "Choose reviewed input/output tax accounts matching the journal master.",
              );
            const divisor = BigInt(mode === "split" ? 20000 : 10000),
              component = Number(
                (BigInt(dr || cr) * BigInt(rate) + divisor / BigInt(2)) /
                  divisor,
              );
            for (const id of taxIds)
              (group.voucher.lines as unknown[]).push({
                accountId: id,
                debitPaise: dr ? component : 0,
                creditPaise: cr ? component : 0,
                memo: "Legacy journal GST � " + get("Reference No."),
              });
            group.voucher.importGstRates = [
              ...new Set([
                ...((group.voucher.importGstRates as number[]) ?? []),
                rate,
              ]),
            ];
          }
        } else {
          if (
            group.voucher.counterAccountId !== account(party).id ||
            group.voucher.taxMode !== mode
          )
            throw Error("Use one counterparty and GST type per voucher.");
          (group.voucher.items as unknown[]).push({
            accountId: account(name, [kind]).id,
            description: get("Description") || narration,
            amountPaise: rupeesToPaise(
              get("Amount *", "Amount", "Taxable Amount", "Taxable Value"),
            ),
            rateBps: rate,
          });
        }
      } catch (cause) {
        errors.push({
          row,
          message: `${sheet.name}: ${(cause as Error).message}`,
        });
      }
    }
  }
  return { groups: [...groups.values()], errors };
}
