import { rupeesToPaise } from "./accounting-voucher";
import { legacyDate } from "./ledger-legacy-transactions";
import type { ImportCells } from "./onboarding-import";
type Master = {
  id: string;
  name: string;
  code: string;
  class: string;
  details: Record<string, string>;
};
export type ReferenceClosing = {
  accountId: string;
  openingPaise: string;
  closingPaise: string;
};
export type ReferenceBill = {
  accountId: string;
  reference: string;
  date: string;
  due: string;
  amountPaise: number;
};
const key = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
export function referenceCutover(
  sheets: { name: string; rows: ImportCells }[],
  accounts: Master[],
  from: string,
  to: string,
) {
  legacyDate(from);
  legacyDate(to);
  if (from > to) throw Error("Choose the prior financial period in order.");
  const balances: ReferenceClosing[] = [],
    bills: ReferenceBill[] = [],
    sourceRows: unknown[] = [],
    errors: { row: number; message: string }[] = [];
  const master = (name: string) => {
    const found = accounts.filter(
      (a) => key(a.name) === key(name) || a.code === name,
    );
    if (found.length !== 1)
      throw Error(
        `Approve one matching master for "${name}" before importing cutover balances.`,
      );
    return found[0];
  };
  for (const sheet of sheets) {
    const headers = sheet.rows[0] ?? [],
      heads = headers.map(key),
      isBill =
        heads.includes("pendingamount") ||
        key(sheet.name) === "outstandingbills",
      isBalance = heads.includes("closingdebit") || heads.includes("closingdr");
    if (!isBill && !isBalance)
      throw Error(
        `Use Closing Balances and Outstanding Bills worksheets; found ${sheet.name}.`,
      );
    for (const [i, cells] of sheet.rows.slice(1).entries()) {
      const row = sheet.rows.sourceRows?.[i + 1] ?? i + 2;
      try {
        if (sheet.rows.cellErrors?.[row])
          throw Error(sheet.rows.cellErrors[row]);
        const get = (...names: string[]) => {
            const index = heads.findIndex((h) => names.map(key).includes(h));
            return cells[index]?.trim() ?? "";
          },
          name = get(
            "Party Name *",
            "Ledger Name *",
            "Ledger Name",
            "Party",
            "Name",
          );
        if (/^(grand )?total:?$/i.test(name)) continue;
        const a = master(name);
        sourceRows.push({
          sheet: sheet.name,
          row,
          values: Object.fromEntries(
            headers.map((h, c) => [h, cells[c] ?? ""]),
          ),
        });
        if (isBill) {
          if (!["asset", "liability"].includes(a.class))
            throw Error(
              "Outstanding bills need an approved customer/supplier balance-sheet master.",
            );
          const date = legacyDate(get("Bill Date *", "Date", "Invoice Date")),
            dueRaw = get("Due Date", "Due On"),
            due = dueRaw ? legacyDate(dueRaw) : "",
            reference = get("Bill No.", "Invoice No.");
          if (!reference || date > to)
            throw Error(
              "Each outstanding bill needs a stable bill reference and date on/before prior-year end.",
            );
          if (
            bills.some((b) => b.accountId === a.id && b.reference === reference)
          )
            throw Error("Duplicate bill reference for this party.");
          bills.push({
            accountId: a.id,
            reference,
            date,
            due,
            amountPaise: rupeesToPaise(
              get("Pending Amount *", "Amount", "Balance", "Outstanding"),
            ),
          });
        } else {
          if (balances.some((b) => b.accountId === a.id))
            throw Error("Give each closing master once.");
          const signed = (dr: string, cr: string) => {
            const d = rupeesToPaise(dr || "0", true),
              c = rupeesToPaise(cr || "0", true);
            if (d && c)
              throw Error("Choose either debit or credit for a balance.");
            return String(BigInt(d) - BigInt(c));
          };
          balances.push({
            accountId: a.id,
            openingPaise: signed(
              get("Opening Debit", "Opening Dr"),
              get("Opening Credit", "Opening Cr"),
            ),
            closingPaise: signed(
              get("Closing Debit", "Closing Dr", "Debit", "Dr"),
              get("Closing Credit", "Closing Cr", "Credit", "Cr"),
            ),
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
  if (!balances.length)
    errors.push({
      row: 0,
      message:
        "Provide Closing Balances with every carried master and explicit counterparts.",
    });
  for (const field of ["openingPaise", "closingPaise"] as const)
    if (
      balances.reduce((s, b) => s + BigInt(b[field]), BigInt(0)) !== BigInt(0)
    )
      errors.push({
        row: 0,
        message: `Prior-year ${field === "openingPaise" ? "opening" : "closing"} balances do not balance. No suspense is added.`,
      });
  for (const id of new Set(bills.map((b) => b.accountId))) {
    const a = accounts.find((a) => a.id === id)!,
      closing = balances.find((b) => b.accountId === id);
    if (
      !closing ||
      BigInt(closing.closingPaise) *
        (a.class === "liability" ? -BigInt(1) : BigInt(1)) !==
        bills
          .filter((b) => b.accountId === id)
          .reduce((s, b) => s + BigInt(b.amountPaise), BigInt(0))
    )
      errors.push({
        row: 0,
        message: `Outstanding bills for ${a.name} must exactly reconcile to its closing balance.`,
      });
  }
  return { balances, bills, sourceRows, errors, valid: errors.length === 0 };
}
