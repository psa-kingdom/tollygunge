import "server-only";
import type { PoolClient } from "pg";
import type { AutomaticTdsSnapshot } from "./ledger-automatic-tds";
import { calculateVoucher } from "@/domain/accounting-voucher";
import { ledgerInput } from "./ledger-book-api";
import { OperationError } from "./operation-api";
import { uuid } from "@/domain/operations";
export async function tdsWorkpaperProof(
  db: PoolClient,
  book: string,
  date: string,
  raw: Record<string, unknown>,
  voucherId: unknown,
  requireRevision: boolean,
  recalculate: (
    proposal: Record<string, unknown>,
    allocation?: "advance" | "payment",
  ) => Promise<AutomaticTdsSnapshot | undefined>,
) {
  const request = raw.automaticTds as Record<string, unknown>;
  const paper = (
    await db.query(
      "SELECT w.*,v.status AS journal_status,v.reviewed_by AS journal_reviewer FROM tpa.finance_book_tds_workpapers w LEFT JOIN tpa.finance_book_vouchers v ON v.book_id=w.book_id AND v.id=w.journal_id WHERE w.book_id=$1 AND w.id=$2 FOR SHARE OF w",
      [book, ledgerInput(() => uuid(request.workpaperId))],
    )
  ).rows[0];
  if (!paper || paper.proposal.entryDate !== date)
    throw new OperationError(
      "The tax workpaper and original trigger date must remain linked.",
      409,
    );
  const stored = paper.calculation as AutomaticTdsSnapshot;
  if (raw.kind === "journal") {
    if (
      paper.journal_id !== voucherId ||
      !["prepared", "resumed"].includes(paper.status)
    )
      throw new OperationError(
        "This tax journal does not belong to the prepared workpaper.",
        409,
      );
    const amounts = (
      lines: { accountId: string; debitPaise: number; creditPaise: number }[],
    ) =>
      JSON.stringify(
        lines.map((line) => [
          line.accountId,
          line.debitPaise,
          line.creditPaise,
        ]),
      );
    if (
      !Array.isArray(raw.lines) ||
      amounts(raw.lines) !== amounts(paper.treatment_lines)
    )
      throw new OperationError(
        "Tax journal lines must retain the explicitly reviewed treatment.",
        409,
      );
    const fresh = await recalculate(
      paper.proposal,
      paper.proposal.allocationKind,
    );
    if (!fresh || fresh.aggregateRevision !== stored.aggregateRevision)
      throw new OperationError(
        "The tax aggregate changed after workpaper preparation. Withdraw the unposted tax journal and prepare a fresh workpaper.",
        409,
        "tds_aggregate_changed",
      );
    if (fresh.withholdingPaise !== stored.withholdingPaise)
      throw new OperationError(
        "The calculated deduction changed. Obtain a fresh independent treatment review.",
        409,
      );
    return { ...stored, workpaperId: paper.id };
  }
  if (paper.original_voucher_id !== voucherId || paper.status !== "resumed")
    throw new OperationError(
      "Resume the original voucher from its reviewed tax workpaper.",
      409,
    );
  const signature = (value: Record<string, unknown>) => {
    const result = ledgerInput(() =>
      calculateVoucher({ ...value, withholdingPaise: 0, withholdingNote: "" }),
    );
    return JSON.stringify({
      kind: result.input.kind,
      items: result.input.items,
      counter: result.input.counterAccountId,
      taxMode: result.input.taxMode,
      inclusive: result.input.inclusive,
      recoverable: result.input.recoverable,
      taxAccounts: result.input.taxAccountIds,
      rounding: result.input.rounding,
      roundingAccount: result.input.roundingAccountId,
      total: result.totalPaise,
      documents: [...result.input.documentIds].sort(),
    });
  };
  if (signature(raw) !== signature(paper.proposal.voucher))
    throw new OperationError(
      "The resumed invoice must retain the financial proposal reviewed in its tax workpaper.",
      409,
    );
  if (paper.treatment === "separate-recovery") {
    if (
      paper.journal_status !== "posted" ||
      !paper.journal_reviewer ||
      paper.journal_reviewer === paper.created_by
    )
      throw new OperationError(
        "Independently review and post the balanced tax recovery journal before resuming the invoice.",
        409,
      );
    return {
      ...stored,
      withholdingPaise: 0,
      requiresAdjustment: false,
      workpaperId: paper.id,
      reuseAdjustmentEventId: paper.journal_id,
      basis:
        stored.basis +
        " Full withholding was recorded once in the independently posted recovery journal. This invoice carries no second deduction.",
    };
  }
  if (
    paper.treatment !== "reviewed-current-deduction" ||
    !paper.reviewed_by ||
    paper.reviewed_by === paper.created_by
  )
    throw new OperationError(
      "Obtain independent approval of the tax exception before resuming.",
      409,
    );
  const fresh = await recalculate(paper.proposal, undefined);
  if (
    !fresh ||
    fresh.aggregateRevision !== stored.aggregateRevision ||
    fresh.withholdingPaise !== stored.withholdingPaise
  )
    throw new OperationError(
      "The approved exception aggregate changed. Prepare a fresh workpaper before submission.",
      409,
      "tds_aggregate_changed",
    );
  return {
    ...stored,
    requiresAdjustment: false,
    workpaperId: paper.id,
    approvedException: true,
  };
}
