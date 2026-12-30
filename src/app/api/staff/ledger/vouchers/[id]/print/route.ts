import { uuid } from "@/domain/operations";
import { ledgerBooks, ledgerAmount } from "@/domain/ledger-system";
import {
  escapeLedgerHtml as esc,
  ledgerAmountWords,
} from "@/domain/ledger-output";
import {
  ledgerContext,
  approvedBookConfiguration,
} from "@/lib/ledger-book-api";
import { ledgerTransaction } from "@/lib/finance-database";
import { getDatabase } from "@/lib/database";
import { operation, OperationError } from "@/lib/operation-api";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  let output: Response | undefined;
  const result = await operation(async () => {
    const { book } = await ledgerContext(request),
      id = uuid((await params).id);
    const { voucher, company, lines } = await ledgerTransaction(
      book,
      async (db) => {
        await db.query(
          "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
        );
        const voucher = (
          await db.query(
            "SELECT *,entry_date::text FROM tpa.finance_book_vouchers WHERE book_id=$1 AND id=$2",
            [book, id],
          )
        ).rows[0];
        if (!voucher)
          throw new OperationError("Voucher not found in these books.", 404);
        const company =
          voucher.numbering_snapshot?.company ??
          (
            await approvedBookConfiguration(
              db,
              book,
              "company",
              voucher.entry_date,
              false,
            )
          )?.payload ??
          {};
        const lines = (
          await db.query(
            "SELECT a.code,a.name,l.memo,l.debit_paise::text,l.credit_paise::text FROM tpa.finance_book_voucher_lines l JOIN tpa.finance_book_accounts a ON a.book_id=l.book_id AND a.id=l.account_id WHERE l.book_id=$1 AND l.voucher_id=$2 ORDER BY l.line_number",
            [book, id],
          )
        ).rows;
        return { voucher, company, lines };
      },
    );
    const people = (
      await getDatabase().query(
        'SELECT id,name FROM public."user" WHERE id=ANY($1::text[])',
        [
          [voucher.created_by, voucher.reviewed_by, voucher.posted_by].filter(
            Boolean,
          ),
        ],
      )
    ).rows;
    const name = (id: string | null) =>
      people.find((p) => p.id === id)?.name ||
      (id ? "Staff reference " + id.slice(0, 8) : "Pending");
    const accountNames = voucher.calculation.accounts as
      { id: string; code: string; name: string }[] | undefined;
    const posting =
      voucher.status === "posted"
        ? "Posted voucher"
        : voucher.status === "approved"
          ? "Approved; awaiting posting"
          : "Review copy; not posted";
    const title =
      (voucher.number || "Unnumbered draft") +
      " - " +
      voucher.kind +
      " voucher";
    const basis = voucher.policy_snapshot?.effectiveFrom
      ? `Tax policy effective ${voucher.policy_snapshot.effectiveFrom}, version ${voucher.policy_snapshot.version}.`
      : "No calculated tax policy applied; journal tax entries require explicit review.";
    const total = String(voucher.calculation.totalPaise);
    const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>body{font:14px/1.5 Arial;margin:32px;color:#142e40;max-width:850px}header{border-bottom:2px solid #b9975b;padding-bottom:16px}h1{font-size:23px;margin-bottom:4px}table{width:100%;border-collapse:collapse}th,td{padding:9px;border-bottom:1px solid #d9e0e5;text-align:left}td:nth-last-child(-n+2),th:nth-last-child(-n+2){text-align:right}section{margin:22px 0}.status{padding:10px;border:1px solid #9badb9}small{color:#526477}tr{break-inside:avoid}@media print{button{display:none}body{margin:0}h2{break-after:avoid}}</style><header><p>${esc(ledgerBooks.find((b) => b.id === book)!.name)}</p><h1>${esc(company.name || ledgerBooks.find((b) => b.id === book)!.name)}</h1><p>${esc(company.address || "")}</p><p>${esc(company.registrationType || "")} ${esc(company.registrationNumber || "")} ${company.gstin ? "GSTIN " + esc(company.gstin) : ""}</p></header><section><h2>${esc(title)}</h2><p class="status">${esc(posting)}</p><p>Date: ${esc(voucher.entry_date)}; reference: ${esc(voucher.payload.reference || "Not provided")}</p><p>${esc(voucher.narration)}</p></section><table><thead><tr><th>Ledger</th><th>Description</th><th>Debit INR</th><th>Credit INR</th></tr></thead><tbody>${lines
      .map((line, i) => {
        const saved = accountNames?.find(
          (a) => a.id === voucher.calculation.lines[i]?.accountId,
        );
        return `<tr><td>${esc(saved?.code || line.code)} ${esc(saved?.name || line.name)}</td><td>${esc(line.memo)}</td><td>${ledgerAmount(line.debit_paise)}</td><td>${ledgerAmount(line.credit_paise)}</td></tr>`;
      })
      .join(
        "",
      )}</tbody></table><section><h2>INR ${ledgerAmount(total)}</h2><p>${esc(ledgerAmountWords(total))}</p><p>${esc(basis)}</p>${voucher.payload.withholdingNote ? `<p>Confirmed withholding basis: ${esc(voucher.payload.withholdingNote)}</p>` : ""}<p>Prepared by: ${esc(name(voucher.created_by))}<br>Reviewed by: ${esc(name(voucher.reviewed_by))}<br>Posted by: ${esc(name(voucher.posted_by))}</p>${voucher.reversal_of ? "<p>Linked reversal; the original voucher remains in history.</p>" : ""}${voucher.source_receipt_id ? "<p>Linked to an approved website-source ownership snapshot.</p>" : ""}<small>Amounts are stored in paise. This printout does not execute a payment.</small></section><button onclick="window.print()">Print / Save PDF</button></html>`;
    output = new Response(html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Disposition": `attachment; filename="${book}-voucher-${id}.html"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
    return null;
  });
  return output ?? result;
}
