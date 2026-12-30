import "server-only";
import type { PoolClient } from "pg";
import { uuid } from "@/domain/operations";
import { OperationError } from "./operation-api";
export type GstStage = {
  voucherId: string;
  date: string;
  lines: {
    accountId: string;
    debitPaise: number;
    creditPaise: number;
    memo: string;
  }[];
};
export async function gstWorkpaperProof(
  db: PoolClient,
  book: string,
  raw: Record<string, unknown>,
  id: unknown,
  date: string,
) {
  if (!raw.gstWorkpaper) return undefined;
  const request = raw.gstWorkpaper as Record<string, unknown>,
    paper = (
      await db.query(
        "SELECT * FROM tpa.finance_book_gst_workpapers WHERE book_id=$1 AND id=$2 FOR SHARE",
        [book, uuid(request.id)],
      )
    ).rows[0];
  const stage = paper?.stages[String(request.stage)] as GstStage | undefined;
  if (
    !stage ||
    stage.voucherId !== id ||
    stage.date !== date ||
    raw.kind !== "journal"
  )
    throw new OperationError(
      "Retain the linked GST stage, date and journal.",
      409,
    );
  const signature = (
    lines: { accountId: string; debitPaise: number; creditPaise: number }[],
  ) =>
    JSON.stringify(
      lines.map((l) => [l.accountId, l.debitPaise, l.creditPaise]),
    );
  if (
    !Array.isArray(raw.lines) ||
    signature(raw.lines) !== signature(stage.lines)
  )
    throw new OperationError(
      "GST journal lines must match the retained workpaper treatment.",
      409,
    );
  const source = (
    await db.query(
      "SELECT status,entry_date::text AS invoice_date FROM tpa.finance_book_vouchers WHERE book_id=$1 AND id=$2 AND NOT EXISTS(SELECT 1 FROM tpa.finance_book_vouchers r WHERE r.book_id=$1 AND r.reversal_of=$2 AND r.status='posted')",
      [book, paper.source_voucher_id],
    )
  ).rows[0];
  if (source?.status !== "posted" || source.invoice_date > date)
    throw new OperationError(
      "The source invoice must remain posted and unreversed.",
      409,
    );
  for (const required of request.stage === "claim"
    ? ["accrual", "payment"]
    : request.stage === "payment"
      ? ["accrual"]
      : []) {
    const previous = paper.stages[required] as GstStage | undefined;
    if (
      !previous ||
      previous.date > date ||
      !(
        await db.query(
          "SELECT 1 FROM tpa.finance_book_vouchers v WHERE v.book_id=$1 AND v.id=$2 AND v.status='posted' AND NOT EXISTS(SELECT 1 FROM tpa.finance_book_vouchers r WHERE r.book_id=v.book_id AND r.reversal_of=v.id AND r.status='posted')",
          [book, previous.voucherId],
        )
      ).rowCount
    )
      throw new OperationError(
        `Independently post the ${required} journal before this GST stage.`,
        409,
      );
  }
  if (request.stage === "claim" && paper.facts.itcEligible !== true)
    throw new OperationError(
      "This reviewed treatment does not permit ITC.",
      409,
    );
  return { id: paper.id, stage: String(request.stage), facts: paper.facts };
}
