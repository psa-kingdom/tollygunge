import type { PoolClient } from "pg";
import { hasPermission } from "@/domain/access";
import { ledgerDate } from "@/domain/ledger-system";
import { uuid, text } from "@/domain/operations";
import { calculateVoucher } from "@/domain/accounting-voucher";
import {
  ledgerContext,
  ledgerInput,
  ledgerHistory,
} from "@/lib/ledger-book-api";
import { ledgerTransaction } from "@/lib/finance-database";
import {
  automaticBookTds,
  type AutomaticTdsSnapshot,
} from "@/lib/ledger-automatic-tds";
import { calculateBookVoucher, voucherDocumentLinks } from "@/lib/book-voucher";
import { operation, jsonBody, OperationError } from "@/lib/operation-api";
type Checked = Awaited<ReturnType<typeof calculateBookVoucher>>;
async function draft(
  db: PoolClient,
  book: string,
  actor: string,
  date: string,
  narration: string,
  checked: Checked,
  sourceId?: string,
) {
  const row = (
    await db.query(
      "INSERT INTO tpa.finance_book_vouchers(book_id,kind,entry_date,narration,payload,calculation,policy_snapshot,created_by,source_receipt_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *",
      [
        book,
        checked.result.input.kind,
        date,
        narration,
        checked.result.input,
        checked.result,
        checked.policy ?? {},
        actor,
        sourceId ?? null,
      ],
    )
  ).rows[0];
  for (const [index, line] of checked.result.lines.entries())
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
  await voucherDocumentLinks(
    db,
    book,
    row.id,
    checked.result.input.documentIds ?? [],
  );
  await ledgerHistory(
    db,
    book,
    "voucher",
    row.id,
    "tax_workpaper_prepared",
    actor,
    row.version,
    "Retained tax treatment",
    row,
  );
  return row;
}
export async function GET(request: Request) {
  return operation(async () => {
    const { book, actor } = await ledgerContext(request),
      id = new URL(request.url).searchParams.get("id");
    if (id) ledgerInput(() => uuid(id));
    return ledgerTransaction(book, async (db) => ({
      book,
      actorId: actor.id,
      permissions: {
        prepare: hasPermission(actor.roles, "accounting:prepare"),
        review: hasPermission(actor.roles, "accounting:review"),
      },
      workpapers: (
        await db.query(
          "SELECT w.*,j.status AS journal_status,j.number AS journal_number,o.status AS original_status FROM tpa.finance_book_tds_workpapers w LEFT JOIN tpa.finance_book_vouchers j ON j.book_id=w.book_id AND j.id=w.journal_id LEFT JOIN tpa.finance_book_vouchers o ON o.book_id=w.book_id AND o.id=w.original_voucher_id WHERE w.book_id=$1 AND ($2='' OR w.id=nullif($2,'')::uuid) ORDER BY w.created_at DESC LIMIT 100",
          [book, id ?? ""],
        )
      ).rows,
      accounts: (
        await db.query(
          "SELECT * FROM tpa.finance_book_accounts WHERE book_id=$1 AND status='approved' AND active ORDER BY code",
          [book],
        )
      ).rows,
    }));
  });
}
export async function POST(request: Request) {
  return operation(async () => {
    const { book, actor } = await ledgerContext(request, true),
      body = (await jsonBody(request, 512 * 1024)) as Record<string, unknown>,
      action = String(body.action);
    if (
      ![
        "create",
        "save",
        "prepare",
        "submit",
        "approve",
        "return",
        "resume",
        "supersede",
      ].includes(action)
    )
      throw new OperationError("Choose a tax workpaper action.");
    if (
      !hasPermission(
        actor.roles,
        ["approve", "return"].includes(action)
          ? "accounting:review"
          : "accounting:prepare",
      )
    )
      throw new OperationError("Access denied.", 403);
    return ledgerTransaction(book, async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        "finance-ledger:" + book,
      ]);
      let row;
      if (action === "create") {
        const date = ledgerInput(() => ledgerDate(body.entryDate)),
          narration = text(body.narration, "Original narration", 1000, 3),
          voucher = body.voucher as Record<string, unknown>;
        const allocation =
          body.allocationKind === undefined
            ? undefined
            : body.allocationKind === "advance" ||
                body.allocationKind === "payment"
              ? body.allocationKind
              : undefined;
        if (body.allocationKind && !allocation)
          throw new OperationError("Choose advance or payment allocation.");
        const calculation = await automaticBookTds(
          db,
          book,
          date,
          voucher,
          body.sourceVoucherId,
          false,
          allocation,
        );
        if (!calculation)
          throw new OperationError(
            "Choose a reviewed automatic TDS rule and payee before preparing a tax workpaper.",
          );
        if (allocation && voucher.taxMode !== "none")
          throw new OperationError(
            "Use the reviewed payment/advance base without adding invoice GST a second time. Record GST liabilities through their separate reviewed tax journal.",
          );
        const sourceVoucherId = body.sourceVoucherId
          ? ledgerInput(() => uuid(body.sourceVoucherId))
          : null;
        let sourceVersion: number | undefined;
        if (sourceVoucherId) {
          const source = (
            await db.query(
              "SELECT version,created_by,status FROM tpa.finance_book_vouchers WHERE book_id=$1 AND id=$2 FOR UPDATE",
              [book, sourceVoucherId],
            )
          ).rows[0];
          if (
            !source ||
            source.created_by !== actor.id ||
            !["draft", "returned"].includes(source.status)
          )
            throw new OperationError(
              "Choose your unposted source draft for this workpaper.",
              403,
            );
          sourceVersion = source.version;
        }
        const plain = {
          ...voucher,
          automaticTds: undefined,
          withholdingPaise: 0,
          withholdingNote: "",
        };
        if (allocation) ledgerInput(() => calculateVoucher(plain));
        else
          await calculateBookVoucher(db, book, {
            id: sourceVoucherId,
            entryDate: date,
            voucher: plain,
          });
        const existing = (
          await db.query(
            "SELECT id,version,status FROM tpa.finance_book_tds_workpapers WHERE book_id=$1 AND calculation->>'payeeKey'=$2 AND calculation->>'ruleId'=$3 AND calculation->>'eventKey'=$4 AND status<>'superseded'",
            [
              book,
              calculation.payeeKey,
              calculation.ruleId,
              calculation.eventKey,
            ],
          )
        ).rows[0];
        if (existing) return existing;
        row = (
          await db.query(
            "INSERT INTO tpa.finance_book_tds_workpapers(book_id,proposal,calculation,created_by,original_voucher_id,treatment) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
            [
              book,
              {
                entryDate: date,
                narration,
                voucher,
                allocationKind: allocation,
                sourceVoucherVersion: sourceVersion,
              },
              calculation,
              actor.id,
              sourceVoucherId,
              allocation ??
                (calculation.withholdingPaise > 0
                  ? "separate-recovery"
                  : "reviewed-current-deduction"),
            ],
          )
        ).rows[0];
      } else {
        row = (
          await db.query(
            "SELECT w.*,j.status AS journal_status,j.reviewed_by AS journal_reviewer,o.status AS original_status FROM tpa.finance_book_tds_workpapers w LEFT JOIN tpa.finance_book_vouchers j ON j.book_id=w.book_id AND j.id=w.journal_id LEFT JOIN tpa.finance_book_vouchers o ON o.book_id=w.book_id AND o.id=w.original_voucher_id WHERE w.book_id=$1 AND w.id=$2 FOR UPDATE OF w",
            [book, ledgerInput(() => uuid(body.id))],
          )
        ).rows[0];
        if (!row)
          throw new OperationError(
            "Tax workpaper not found in these books.",
            404,
          );
        if (action === "resume" && row.status === "resumed")
          return {
            id: row.id,
            version: row.version,
            status: row.status,
            voucherId: row.original_voucher_id ?? row.journal_id,
          };
        if (row.version !== body.version)
          throw new OperationError(
            "The tax workpaper changed. Reload before continuing.",
            409,
          );
        if (
          !["approve", "return"].includes(action) &&
          row.created_by !== actor.id
        )
          throw new OperationError(
            "Only the preparer changes or resumes this tax workpaper.",
            403,
          );
        const proposal = row.proposal as {
          entryDate: string;
          narration: string;
          voucher: Record<string, unknown>;
          allocationKind?: "advance" | "payment";
          sourceVoucherVersion?: number;
        };
        const stored = row.calculation as AutomaticTdsSnapshot;
        if (action === "supersede") {
          if (
            row.journal_status === "posted" ||
            row.original_status === "posted" ||
            (row.journal_id &&
              !["cancelled", "rejected"].includes(row.journal_status)) ||
            (row.original_voucher_id &&
              !["cancelled", "rejected"].includes(row.original_status))
          )
            throw new OperationError(
              "Withdraw unposted linked drafts first. Posted tax facts require a new reviewed adjustment and cannot be superseded.",
              409,
            );
          row = (
            await db.query(
              "UPDATE tpa.finance_book_tds_workpapers SET status='superseded',version=version+1 WHERE book_id=$1 AND id=$2 RETURNING *",
              [book, row.id],
            )
          ).rows[0];
        } else if (action === "save") {
          if (row.status !== "draft")
            throw new OperationError(
              "Only a draft treatment can be edited.",
              409,
            );
          const treatment = String(body.treatment);
          if (
            ![
              "separate-recovery",
              "reviewed-current-deduction",
              "advance",
              "payment",
            ].includes(treatment) ||
            (proposal.allocationKind && treatment !== proposal.allocationKind)
          )
            throw new OperationError(
              "Choose the treatment matching this tax event.",
            );
          const note = text(
            body.treatmentNote,
            "Reviewed treatment / recovery note",
            2000,
            20,
          );
          const account = (value: unknown) =>
            value ? ledgerInput(() => uuid(value)) : null;
          row = (
            await db.query(
              "UPDATE tpa.finance_book_tds_workpapers SET treatment=$3,treatment_note=$4,recovery_account_id=$5,tds_account_id=$6,bank_account_id=$7,version=version+1 WHERE book_id=$1 AND id=$2 RETURNING *",
              [
                book,
                row.id,
                treatment,
                note,
                account(body.recoveryAccountId),
                account(body.tdsAccountId),
                account(body.bankAccountId),
              ],
            )
          ).rows[0];
        } else if (action === "return") {
          if (row.status !== "submitted" || row.created_by === actor.id)
            throw new OperationError(
              "A different reviewer returns a submitted exception.",
              403,
            );
          text(body.reason, "Return reason", 2000, 3);
          row = (
            await db.query(
              "UPDATE tpa.finance_book_tds_workpapers SET status='draft',reviewed_by=NULL,version=version+1 WHERE book_id=$1 AND id=$2 RETURNING *",
              [book, row.id],
            )
          ).rows[0];
        } else {
          const fresh =
            action === "resume" && row.treatment === "separate-recovery"
              ? stored
              : await automaticBookTds(
                  db,
                  book,
                  proposal.entryDate,
                  proposal.voucher,
                  row.original_voucher_id,
                  false,
                  proposal.allocationKind,
                );
          if (
            !fresh ||
            fresh.aggregateRevision !== stored.aggregateRevision ||
            fresh.withholdingPaise !== stored.withholdingPaise
          )
            throw new OperationError(
              "The aggregate changed after this proposal. Withdraw linked unposted drafts, supersede the stale workpaper and create a fresh proposal.",
              409,
              "tds_aggregate_changed",
            );
          if (action === "submit" || action === "approve") {
            if (
              row.treatment !== "reviewed-current-deduction" ||
              fresh.withholdingPaise >=
                calculateVoucher({
                  ...proposal.voucher,
                  withholdingPaise: 0,
                  withholdingNote: "",
                }).totalPaise
            )
              throw new OperationError(
                "A deduction meeting/exceeding payable needs the separate balanced recovery journal.",
                409,
              );
            if (
              action === "submit"
                ? row.status !== "draft" ||
                  row.treatment_note.trim().length < 20
                : row.status !== "submitted" || row.created_by === actor.id
            )
              throw new OperationError(
                "Use the independent exception review workflow.",
                403,
              );
            row = (
              await db.query(
                "UPDATE tpa.finance_book_tds_workpapers SET status=$3,reviewed_by=$4,version=version+1 WHERE book_id=$1 AND id=$2 RETURNING *",
                [
                  book,
                  row.id,
                  action === "submit" ? "submitted" : "approved",
                  action === "approve" ? actor.id : null,
                ],
              )
            ).rows[0];
          } else if (action === "prepare") {
            if (
              row.status !== "draft" ||
              row.treatment_note.trim().length < 20 ||
              row.treatment === "reviewed-current-deduction"
            )
              throw new OperationError(
                "Save the explicit journal treatment and recovery note first.",
              );
            const gross = ledgerInput(() =>
                calculateVoucher({
                  ...proposal.voucher,
                  withholdingPaise: 0,
                  withholdingNote: "",
                }),
              ).totalPaise,
              amount = fresh.withholdingPaise;
            const accounts = (
              await db.query(
                "SELECT id,class FROM tpa.finance_book_accounts WHERE book_id=$1 AND id=ANY($2::uuid[]) AND status='approved' AND active FOR SHARE",
                [
                  book,
                  [
                    row.recovery_account_id,
                    row.tds_account_id,
                    row.bank_account_id,
                  ].filter(Boolean),
                ],
              )
            ).rows;
            const cls = (id: string) =>
              accounts.find((account) => account.id === id)?.class;
            if (!["asset", "liability"].includes(cls(row.recovery_account_id)))
              throw new OperationError(
                "Choose an explicit reviewed recovery/advance/settlement account.",
              );
            if (amount && cls(row.tds_account_id) !== "liability")
              throw new OperationError(
                "Choose a reviewed TDS payable liability account.",
              );
            let lines;
            if (row.treatment === "separate-recovery") {
              if (amount <= 0)
                throw new OperationError(
                  "There is no positive recovery journal to post. Use a reviewed current-deduction exception and retain historical amounts without an automatic refund.",
                );
              lines = [
                {
                  accountId: row.recovery_account_id,
                  debitPaise: amount,
                  creditPaise: 0,
                  memo: row.treatment_note,
                },
                {
                  accountId: row.tds_account_id,
                  debitPaise: 0,
                  creditPaise: amount,
                  memo: "Full calculated TDS recovery; no cap",
                },
              ];
            } else {
              if (
                !proposal.allocationKind ||
                amount > gross ||
                cls(row.bank_account_id) !== "asset" ||
                (row.treatment === "advance" &&
                  cls(row.recovery_account_id) !== "asset")
              )
                throw new OperationError(
                  "Choose the reviewed bank and advance/settlement accounts. A payment allocation cannot create a negative bank payout.",
                );
              lines = [
                {
                  accountId: row.recovery_account_id,
                  debitPaise: gross,
                  creditPaise: 0,
                  memo: row.treatment_note,
                },
                ...(gross > amount
                  ? [
                      {
                        accountId: row.bank_account_id,
                        debitPaise: 0,
                        creditPaise: gross - amount,
                        memo: "Actual net payment / advance",
                      },
                    ]
                  : []),
                ...(amount
                  ? [
                      {
                        accountId: row.tds_account_id,
                        debitPaise: 0,
                        creditPaise: amount,
                        memo: "Calculated withholding",
                      },
                    ]
                  : []),
              ];
            }
            if (
              new Set(lines.map((line) => line.accountId)).size !== lines.length
            )
              throw new OperationError(
                "Use distinct treatment accounts; no circular balancing entry is permitted.",
              );
            const checked = await calculateBookVoucher(db, book, {
              entryDate: proposal.entryDate,
              voucher: { kind: "journal", lines },
            });
            const input = {
                ...checked.result.input,
                automaticTds: { ...fresh, workpaperId: row.id },
              },
              prepared = { ...checked, result: { ...checked.result, input } };
            const journal = await draft(
              db,
              book,
              actor.id,
              proposal.entryDate,
              `TDS workpaper: ${proposal.narration}`.slice(0, 1000),
              prepared,
            );
            row = (
              await db.query(
                "UPDATE tpa.finance_book_tds_workpapers SET status='prepared',journal_id=$3,treatment_lines=$4,version=version+1 WHERE book_id=$1 AND id=$2 RETURNING *",
                [book, row.id, journal.id, JSON.stringify(lines)],
              )
            ).rows[0];
          } else if (action === "resume") {
            if (proposal.allocationKind)
              throw new OperationError(
                "The posted allocation journal is the completed advance/payment record. Open it to review its retained tax event.",
              );
            if (
              row.treatment === "separate-recovery"
                ? row.status !== "prepared" ||
                  row.journal_status !== "posted" ||
                  !row.journal_reviewer ||
                  row.journal_reviewer === row.created_by
                : row.status !== "approved" ||
                  !row.reviewed_by ||
                  row.reviewed_by === row.created_by
            )
              throw new OperationError(
                "Complete independent review and the required journal posting before resuming the original invoice.",
                409,
              );
            // Recovery has already recorded the economic event; validate its immutable proof instead of recalculating it again.
            let original = row.original_voucher_id
              ? (
                  await db.query(
                    "SELECT * FROM tpa.finance_book_vouchers WHERE book_id=$1 AND id=$2 FOR UPDATE",
                    [book, row.original_voucher_id],
                  )
                ).rows[0]
              : undefined;
            if (
              original &&
              (original.created_by !== actor.id ||
                !["draft", "returned"].includes(original.status) ||
                original.version !== proposal.sourceVoucherVersion)
            )
              throw new OperationError(
                "The original draft changed. Preserve it and review a new linked proposal before resuming.",
                409,
              );
            const plain = {
              ...proposal.voucher,
              automaticTds: undefined,
              withholdingPaise: 0,
              withholdingNote: "",
            };
            const base = await calculateBookVoucher(db, book, {
              id: original?.id,
              entryDate: proposal.entryDate,
              voucher: plain,
            });
            if (!original)
              original = await draft(
                db,
                book,
                actor.id,
                proposal.entryDate,
                proposal.narration,
                base,
              );
            row = (
              await db.query(
                "UPDATE tpa.finance_book_tds_workpapers SET status='resumed',original_voucher_id=$3,version=version+1 WHERE book_id=$1 AND id=$2 RETURNING *",
                [book, row.id, original.id],
              )
            ).rows[0];
            const resumed = await calculateBookVoucher(db, book, {
              id: original.id,
              entryDate: proposal.entryDate,
              voucher: {
                ...proposal.voucher,
                automaticTds: {
                  ...stored,
                  workpaperId: row.id,
                  ...(row.treatment === "separate-recovery"
                    ? { reuseAdjustmentEventId: row.journal_id }
                    : {}),
                },
              },
            });
            await db.query(
              "DELETE FROM tpa.finance_book_voucher_lines WHERE book_id=$1 AND voucher_id=$2",
              [book, original.id],
            );
            original = (
              await db.query(
                "UPDATE tpa.finance_book_vouchers SET payload=$3,calculation=$4,policy_snapshot=$5,status='draft',reviewed_by=NULL,version=version+1 WHERE book_id=$1 AND id=$2 RETURNING *",
                [
                  book,
                  original.id,
                  resumed.result.input,
                  resumed.result,
                  resumed.policy ?? {},
                ],
              )
            ).rows[0];
            for (const [index, line] of resumed.result.lines.entries())
              await db.query(
                "INSERT INTO tpa.finance_book_voucher_lines(book_id,voucher_id,line_number,account_id,debit_paise,credit_paise,memo) VALUES($1,$2,$3,$4,$5,$6,$7)",
                [
                  book,
                  original.id,
                  index + 1,
                  line.accountId,
                  line.debitPaise,
                  line.creditPaise,
                  line.memo,
                ],
              );
            await voucherDocumentLinks(
              db,
              book,
              original.id,
              resumed.result.input.documentIds ?? [],
            );
            await ledgerHistory(
              db,
              book,
              "voucher",
              original.id,
              "tax_workpaper_resumed",
              actor.id,
              original.version,
              row.treatment_note,
              original,
            );
          }
        }
      }
      await db.query(
        "INSERT INTO tpa.finance_book_tds_workpaper_history(book_id,workpaper_id,version,actor_id,snapshot) VALUES($1,$2,$3,$4,$5)",
        [book, row.id, row.version, actor.id, row],
      );
      return {
        id: row.id,
        version: row.version,
        status: row.status,
        journalId: row.journal_id,
        voucherId: row.original_voucher_id,
      };
    });
  });
}
