import { principalRepaymentAllocation } from "@/domain/ledger-principal";
import { gstWorkpaperProof } from "./ledger-gst-workpaper";
import { automaticBookTds } from "./ledger-automatic-tds";
import { calculateVoucher } from "@/domain/accounting-voucher";
import {
  openingDelta,
  type OpeningCarry,
  type OpeningTarget,
} from "@/domain/ledger-opening";
import { openingCarry } from "./ledger-opening-carry";
import {
  approvedGstRates,
  gstSupplyInput,
  gstSupplyError,
} from "@/domain/ledger-gst";
import { ledgerDate } from "@/domain/ledger-system";
import { uuid, text } from "@/domain/operations";
import {
  ledgerInput,
  approvedBookConfiguration,
  ledgerHistory,
} from "./ledger-book-api";
import { OperationError } from "./operation-api";
import type { PoolClient } from "pg";
export async function calculateBookVoucher(
  db: PoolClient,
  book: string,
  body: Record<string, unknown>,
  allowArchived = false,
) {
  const date = ledgerInput(() => ledgerDate(body.entryDate));
  const period = (
    await db.query(
      "SELECT id FROM tpa.finance_book_periods WHERE book_id=$1 AND starts_on<=$2::date AND ends_on>=$2::date AND status='open' FOR SHARE",
      [book, date],
    )
  ).rows[0];
  if (!period)
    throw new OperationError(
      "Open and independently approve a financial period for this voucher date first.",
      409,
    );
  let raw = body.voucher as Record<string, unknown>;
  if (!raw || typeof raw !== "object")
    throw new OperationError("Enter voucher details.");
  const automaticTds = await automaticBookTds(
    db,
    book,
    date,
    raw,
    body.id,
    body.requireTdsRevision === true,
  );
  if (raw.automaticTds && !automaticTds) {
    raw = { ...raw };
    delete raw.automaticTds;
  }
  if (automaticTds?.requiresAdjustment && !automaticTds.workpaperId)
    throw new OperationError(
      "The automatic TDS result requires a reviewed adjustment workpaper before ordinary submission.",
      409,
      "tds_adjustment_required",
      { tdsAdjustment: JSON.stringify(automaticTds) },
    );
  if (automaticTds)
    raw = {
      ...raw,
      withholdingPaise: automaticTds.withholdingPaise,
      withholdingNote: automaticTds.basis.slice(0, 300),
    };
  const category = text(raw.category ?? "", "Voucher category code", 20);
  if (!/^[A-Z0-9_-]*$/.test(category))
    throw new OperationError(
      "Use uppercase letters, digits, underscores or hyphens in the voucher category.",
    );
  let result;
  if (raw.kind === "journal") {
    if (
      !Array.isArray(raw.lines) ||
      raw.lines.length < 2 ||
      raw.lines.length > 500
    )
      throw new OperationError("Enter 2–500 journal lines.");
    const lines = raw.lines.map((value) => {
      const row = value as Record<string, unknown>;
      if (!row || typeof row !== "object")
        throw new OperationError("Enter journal lines.");
      const debit = Number(row.debitPaise),
        credit = Number(row.creditPaise);
      if (
        !Number.isSafeInteger(row.debitPaise) ||
        !Number.isSafeInteger(row.creditPaise) ||
        debit < 0 ||
        credit < 0 ||
        debit > 9e12 ||
        credit > 9e12 ||
        debit > 0 === credit > 0
      )
        throw new OperationError(
          "Each line must contain a valid debit or credit in paise.",
        );
      return {
        accountId: uuid(row.accountId),
        debitPaise: debit,
        creditPaise: credit,
        memo: text(row.memo ?? "", "Line description", 300),
      };
    });
    const debit = lines.reduce(
        (total, line) => total + BigInt(line.debitPaise),
        BigInt(0),
      ),
      credit = lines.reduce(
        (total, line) => total + BigInt(line.creditPaise),
        BigInt(0),
      );
    if (debit !== credit || debit > BigInt(9e12))
      throw new OperationError(
        "Journal debits and credits must balance within the supported range.",
      );
    result = {
      input: { ...raw, kind: "journal" as const },
      lines,
      totalPaise: Number(debit),
      taxPaise: 0,
      netPaise: Number(debit),
    };
  } else result = ledgerInput(() => calculateVoucher(raw));
  if (raw.openingWorkpaperId) {
    const paper = (
      await db.query(
        "SELECT *,entry_date::text AS opening_date FROM tpa.finance_book_opening_workpapers WHERE book_id=$1 AND id=$2 FOR SHARE",
        [book, ledgerInput(() => uuid(raw.openingWorkpaperId))],
      )
    ).rows[0];
    if (
      !paper ||
      paper.status !== "prepared" ||
      paper.voucher_id !== body.id ||
      paper.opening_date !== date
    )
      throw new OperationError(
        "The opening journal must retain its prepared workpaper and cutover date.",
        409,
      );
    const carry = await openingCarry(db, book, date);
    const fingerprint = (rows: OpeningCarry[]) =>
      JSON.stringify(rows.map((row) => [row.account_id, row.balance]));
    if (fingerprint(carry) !== fingerprint(paper.carry_balances))
      throw new OperationError(
        "Posted carry changed after this opening workpaper was prepared. Withdraw the unposted journal and prepare a reconciled workpaper.",
        409,
      );
    const expected = ledgerInput(() =>
      openingDelta(paper.target_lines as OpeningTarget[], carry, date),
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
    if (amounts(expected) !== amounts(result.lines))
      throw new OperationError(
        "Opening journal amounts must match the retained target-and-carry workpaper.",
        409,
      );
    const versions = (
      await db.query(
        "SELECT id,version FROM tpa.finance_book_accounts WHERE book_id=$1 AND id=ANY($2::uuid[]) AND status='approved'",
        [book, Object.keys(paper.account_versions)],
      )
    ).rows;
    if (
      versions.length !== Object.keys(paper.account_versions).length ||
      versions.some(
        (account) => paper.account_versions[account.id] !== account.version,
      )
    )
      throw new OperationError(
        "An opening master changed after workpaper preparation. Withdraw the unposted journal and prepare a fresh reviewed workpaper.",
        409,
      );
  }
  const ids = [...new Set(result.lines.map((line) => line.accountId))];
  const accounts = (
    await db.query(
      "SELECT id,code,class,name,group_name,details FROM tpa.finance_book_accounts WHERE book_id=$1 AND id=ANY($2::uuid[]) AND status='approved' AND (active OR $3) FOR SHARE",
      [book, ids, allowArchived],
    )
  ).rows;
  if (accounts.length !== ids.length)
    throw new OperationError(
      "Choose reviewed accounts belonging to these books.",
    );
  if (
    raw.principalRepaymentReviewed !== undefined &&
    typeof raw.principalRepaymentReviewed !== "boolean"
  )
    throw new OperationError(
      "Choose whether the principal allocation was reviewed.",
    );
  if (raw.principalRepaymentReviewed === true) {
    if (raw.kind !== "journal")
      throw new OperationError(
        "Review principal allocations on the balanced repayment journal.",
      );
    ledgerInput(() => principalRepaymentAllocation(result.lines, accounts));
  }
  const accountClass = (id: string) =>
    accounts.find((row) => row.id === id)?.class;
  if (raw.kind !== "journal") {
    const v = (result as ReturnType<typeof calculateVoucher>).input;
    if (v.items.some((item) => accountClass(item.accountId) !== v.kind))
      throw new OperationError("Item accounts must match the voucher type.");
    if (!["asset", "liability"].includes(accountClass(v.counterAccountId)))
      throw new OperationError(
        "Choose an asset or liability settlement master.",
      );
    if (
      result.taxPaise &&
      (v.kind === "income" || v.recoverable) &&
      v.taxAccountIds.some(
        (id) =>
          accountClass(id) !== (v.kind === "expense" ? "asset" : "liability"),
      )
    )
      throw new OperationError(
        "Choose the matching input/output tax accounts.",
      );
    if (
      v.withholdingPaise &&
      accountClass(v.withholdingAccountId) !==
        (v.kind === "expense" ? "liability" : "asset")
    )
      throw new OperationError("Choose the matching withholding account.");

    if (
      v.roundingAccountId &&
      !["income", "expense"].includes(accountClass(v.roundingAccountId))
    )
      throw new OperationError("Choose an income or expense rounding account.");
  }
  const documentIds = raw.documentIds ?? [];
  if (!Array.isArray(documentIds) || documentIds.length > 10)
    throw new OperationError("Choose up to ten approved supporting documents.");
  const linked = [
    ...new Set(documentIds.map((id) => ledgerInput(() => uuid(id)))),
  ];
  if (linked.length) {
    const found = await db.query(
      "SELECT id,source_receipt_id,posting_required,amount_paise::text,tax_paise::text,document_date::text FROM tpa.finance_book_documents WHERE book_id=$1 AND id=ANY($2::uuid[]) AND status='approved' FOR SHARE",
      [book, linked],
    );
    if (found.rowCount !== linked.length)
      throw new OperationError(
        "Supporting documents must belong to these books and have three-person approval.",
      );
    const financial = found.rows.filter((doc) => doc.posting_required);
    if (financial.length > 1)
      throw new OperationError(
        "Use one posting-required financial document per voucher. Other evidence can be reference-only.",
      );
    for (const doc of found.rows) {
      if (
        doc.source_receipt_id &&
        doc.source_receipt_id !== body.sourceReceiptId
      )
        throw new OperationError(
          "Prepare imported documents through Sources & ownership to retain their source link.",
          409,
        );
    }
    if (
      financial[0] &&
      (financial[0].amount_paise !== String(result.totalPaise) ||
        financial[0].document_date !== date)
    )
      throw new OperationError(
        "The voucher date and total must match its approved financial document.",
        409,
      );
    if (
      financial[0] &&
      raw.kind !== "journal" &&
      financial[0].tax_paise !== String(result.taxPaise)
    )
      throw new OperationError(
        "The voucher GST total must match its approved financial document.",
        409,
      );
  }
  if (linked.length) {
    const duplicate = await db.query(
      "SELECT 1 FROM tpa.finance_book_voucher_documents l JOIN tpa.finance_book_vouchers v ON v.book_id=l.book_id AND v.id=l.voucher_id WHERE l.book_id=$1 AND l.document_id=ANY($2::uuid[]) AND ($3::uuid IS NULL OR v.id<>$3::uuid) AND v.status IN ('submitted','approved','posted')",
      [book, linked, body.id ? ledgerInput(() => uuid(body.id)) : null],
    );
    if (duplicate.rowCount)
      throw new OperationError(
        "A supporting document is already attached to another active voucher.",
        409,
      );
  }
  if (body.sourceReceiptId) {
    const source = (
      await db.query(
        "SELECT source_date::text,amount_paise::text,posting_required FROM tpa.finance_book_source_receipts WHERE book_id=$1 AND id=$2",
        [book, ledgerInput(() => uuid(body.sourceReceiptId))],
      )
    ).rows[0];
    if (
      !source ||
      !source.posting_required ||
      source.source_date !== date ||
      String(result.totalPaise) !== source.amount_paise
    )
      throw new OperationError(
        "A source voucher retains its reviewed source date and total amount.",
        409,
      );
  }
  const policy = await approvedBookConfiguration(db, book, "tds", date);
  const supply =
    raw.kind !== "journal"
      ? ledgerInput(() => gstSupplyInput(raw.gstSupply))
      : undefined;
  if (raw.kind !== "journal") {
    const v = (result as ReturnType<typeof calculateVoucher>).input;
    if (v.taxMode !== "none") {
      if (!policy || !policy.payload.gstApplicable)
        throw new OperationError(
          "Approve the tax configuration effective on the voucher date first.",
        );
      if (
        v.items.some(
          (item) =>
            item.rateBps !== 0 &&
            !approvedGstRates(policy.payload).includes(item.rateBps),
        )
      )
        throw new OperationError(
          "Voucher rates must match the reviewed effective-date tax policy.",
        );
      const supplyError = gstSupplyError(
        v.taxMode,
        supply,
        policy.payload.requireGstSupply === true,
      );
      if (supplyError) throw new OperationError(supplyError);
    }
    if (v.withholdingPaise && !automaticTds && !policy?.payload.enabled)
      throw new OperationError(
        "Approve withholding applicability for this date first.",
      );
  }
  const gstWorkpaper = await gstWorkpaperProof(db, book, raw, body.id, date);
  const usesTax =
    raw.kind !== "journal" &&
    (raw.taxMode !== "none" ||
      (!automaticTds && Number(raw.withholdingPaise) > 0));
  return {
    result: {
      ...result,
      input: {
        ...result.input,
        category,
        ...(raw.principalRepaymentReviewed === true
          ? { principalRepaymentReviewed: true }
          : {}),
        ...(gstWorkpaper ? { gstWorkpaper } : {}),
        documentIds: linked,
        ...(supply ? { gstSupply: supply } : {}),
        ...(automaticTds
          ? { automaticTds, withholdingAccountId: raw.withholdingAccountId }
          : {}),
      },
      accounts,
    },
    date,
    policy: gstWorkpaper
      ? gstWorkpaper.facts.policy
      : usesTax && policy
        ? {
            id: policy.id,
            version: policy.version,
            effectiveFrom: policy.effective_from,
            approvedAt: policy.approved_at,
            payload: policy.payload,
          }
        : null,
  };
}

export async function voucherDocumentLinks(
  db: PoolClient,
  book: string,
  voucherId: string,
  documentIds: unknown,
) {
  await db.query(
    "DELETE FROM tpa.finance_book_voucher_documents WHERE book_id=$1 AND voucher_id=$2",
    [book, voucherId],
  );
  for (const id of (documentIds || []) as string[])
    await db.query(
      "INSERT INTO tpa.finance_book_voucher_documents(book_id,voucher_id,document_id) VALUES($1,$2,$3)",
      [book, voucherId, id],
    );
}
export async function createSourceVoucher(
  db: PoolClient,
  book: string,
  actor: string,
  body: Record<string, unknown>,
) {
  const { result, date, policy } = await calculateBookVoucher(db, book, body);
  const row = (
    await db.query(
      `INSERT INTO tpa.finance_book_vouchers(book_id,kind,entry_date,narration,payload,calculation,policy_snapshot,created_by,source_receipt_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [
        book,
        result.input.kind,
        date,
        text(body.narration, "Narration", 1000, 3),
        result.input,
        result,
        policy ?? {},
        actor,
        uuid(body.sourceReceiptId),
      ],
    )
  ).rows[0];
  for (const [index, line] of result.lines.entries())
    await db.query(
      "INSERT INTO tpa.finance_book_voucher_lines(book_id,voucher_id,line_number,account_id,debit_paise,credit_paise,memo) VALUES($1,$2,$3,$4,$5,$6,$7)",
      [
        book,
        row.id,
        index + 1,
        line.accountId,
        line.debitPaise,
        line.creditPaise,
        line.memo,
      ],
    );
  await voucherDocumentLinks(db, book, row.id, result.input.documentIds);
  await ledgerHistory(
    db,
    book,
    "voucher",
    row.id,
    "source_prepared",
    actor,
    row.version,
    "Reviewed source import",
    row,
  );
  return row;
}
