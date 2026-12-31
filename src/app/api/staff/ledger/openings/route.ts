import { hasPermission } from "@/domain/access";
import {
  openingTargets,
  openingDelta,
  type OpeningTarget,
} from "@/domain/ledger-opening";
import { ledgerDate } from "@/domain/ledger-system";
import { text, uuid } from "@/domain/operations";
import {
  ledgerContext,
  ledgerInput,
  ledgerHistory,
} from "@/lib/ledger-book-api";
import { ledgerTransaction } from "@/lib/finance-database";
import { openingCarry } from "@/lib/ledger-opening-carry";
import { calculateBookVoucher } from "@/lib/book-voucher";
import { operation, jsonBody, OperationError } from "@/lib/operation-api";

export async function GET(request: Request) {
  return operation(async () => {
    const { book, actor } = await ledgerContext(request),
      date = new URL(request.url).searchParams.get("date") || "";
    if (date) ledgerInput(() => ledgerDate(date));
    return ledgerTransaction(book, async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      const accounts = (
        await db.query(
          "SELECT id,code,name,class,details,status,version,active,tags,created_by FROM tpa.finance_book_accounts WHERE book_id=$1 ORDER BY code",
          [book],
        )
      ).rows;
      const workpapers = (
        await db.query(
          `SELECT w.*,w.entry_date::text AS entry_date,v.status AS voucher_status,v.number AS voucher_number FROM tpa.finance_book_opening_workpapers w LEFT JOIN tpa.finance_book_vouchers v ON v.book_id=w.book_id AND v.id=w.voucher_id WHERE w.book_id=$1 ORDER BY w.created_at DESC LIMIT 50`,
          [book],
        )
      ).rows;
      return {
        book,
        date,
        actorId: actor.id,
        canPrepare: hasPermission(actor.roles, "accounting:prepare"),
        accounts,
        workpapers,
        carry: date ? await openingCarry(db, book, date) : [],
      };
    });
  });
}
export async function POST(request: Request) {
  return operation(async () => {
    const { book, actor } = await ledgerContext(request, true);
    if (!hasPermission(actor.roles, "accounting:prepare"))
      throw new OperationError("Access denied.", 403);
    const body = (await jsonBody(request)) as Record<string, unknown>;
    if (body.action !== "save" && body.action !== "prepare")
      throw new OperationError(
        "Save a workpaper or prepare its balanced opening journal.",
      );
    return ledgerTransaction(book, async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        "finance-ledger:" + book,
      ]);
      let row = body.id
        ? (
            await db.query(
              "SELECT *,entry_date::text AS opening_date FROM tpa.finance_book_opening_workpapers WHERE book_id=$1 AND id=$2 FOR UPDATE",
              [book, ledgerInput(() => uuid(body.id))],
            )
          ).rows[0]
        : undefined;
      if (body.id && !row)
        throw new OperationError(
          "Opening workpaper not found in these books.",
          404,
        );
      if (row && row.created_by !== actor.id)
        throw new OperationError(
          "Only the workpaper preparer can change or prepare it.",
          403,
        );
      if (row?.status === "prepared") {
        if (body.action === "prepare")
          return {
            id: row.id,
            version: row.version,
            voucherId: row.voucher_id,
            status: row.status,
          };
        throw new OperationError(
          "Prepared workpapers are retained. Create a new workpaper for a further reviewed adjustment.",
          409,
        );
      }
      if (row ? row.version !== body.version : body.version !== 0)
        throw new OperationError(
          "The workpaper changed. Reload before continuing.",
          409,
        );
      if (body.action === "save" && row && (await db.query("SELECT 1 FROM tpa.finance_book_reference_cutovers WHERE book_id=$1 AND workpaper_id=$2",[book,row.id])).rowCount) throw new OperationError("Imported cutover targets are retained with their source workbook. Prepare this proposal unchanged; further corrections use a new independently reviewed journal.",409);
      if (body.action === "save") {
        const date = ledgerInput(() => ledgerDate(body.entryDate)),
          targets = ledgerInput(() => openingTargets(body.targets)),
          note = text(body.coverageNote ?? "", "Opening coverage note", 2000);
        const found = (
          await db.query(
            "SELECT id FROM tpa.finance_book_accounts WHERE book_id=$1 AND id=ANY($2::uuid[])",
            [book, targets.map((target) => target.accountId)],
          )
        ).rows;
        if (found.length !== targets.length)
          throw new OperationError("Choose masters belonging to these books.");
        row = (
          await db.query(
            row
              ? "UPDATE tpa.finance_book_opening_workpapers SET entry_date=$3,target_lines=$4,coverage_note=$5,version=version+1 WHERE book_id=$1 AND id=$2 RETURNING *"
              : "INSERT INTO tpa.finance_book_opening_workpapers(book_id,id,entry_date,target_lines,coverage_note,created_by) VALUES($1,coalesce($2::uuid,gen_random_uuid()),$3,$4,$5,$6) RETURNING *",
            row
              ? [book, row.id, date, JSON.stringify(targets), note]
              : [book, null, date, JSON.stringify(targets), note, actor.id],
          )
        ).rows[0];
      } else {
        if (!row)
          throw new OperationError(
            "Save the opening workpaper before preparing a journal.",
          );
        if (row.coverage_note.trim().length < 20)
          throw new OperationError(
            "Explain how existing opening/prior-year coverage has been reconciled (at least 20 characters).",
          );
        const date = row.opening_date,
          targets = row.target_lines as OpeningTarget[];
        const period = (
          await db.query(
            "SELECT id FROM tpa.finance_book_periods WHERE book_id=$1 AND starts_on=$2::date AND status='open' FOR SHARE",
            [book, date],
          )
        ).rows[0];
        if (!period)
          throw new OperationError(
            "Use the first day of an independently opened financial period for the opening journal.",
            409,
          );
        const existing = (
          await db.query(
            `SELECT v.id,v.status FROM tpa.finance_book_vouchers v WHERE v.book_id=$1 AND v.entry_date=$2::date AND v.payload->>'purpose'='opening' AND v.status IN ('draft','returned','submitted','approved','posted') AND NOT EXISTS(SELECT 1 FROM tpa.finance_book_vouchers r WHERE r.book_id=v.book_id AND r.reversal_of=v.id AND r.status='posted')`,
            [book, date],
          )
        ).rows;
        if (existing.length)
          throw new OperationError(
            "An active opening journal already covers this cutover. Review or reverse that journal through its normal workflow before preparing another.",
            409,
          );
        const accounts = (
          await db.query(
            "SELECT id,version FROM tpa.finance_book_accounts WHERE book_id=$1 AND id=ANY($2::uuid[]) AND status='approved' FOR SHARE",
            [book, targets.map((target) => target.accountId)],
          )
        ).rows;
        if (accounts.length !== targets.length)
          throw new OperationError(
            "Approve every selected master before preparing the opening journal.",
            409,
          );
        const carry = await openingCarry(db, book, date),
          lines = ledgerInput(() => openingDelta(targets, carry, date));
        const checked = await calculateBookVoucher(db, book, {
          entryDate: date,
          voucher: { kind: "journal", lines },
        });
        const input = {
          ...checked.result.input,
          purpose: "opening",
          openingWorkpaperId: row.id,
        };
        const voucher = (
          await db.query(
            `INSERT INTO tpa.finance_book_vouchers(book_id,kind,entry_date,narration,payload,calculation,created_by) VALUES($1,'journal',$2,$3,$4,$5,$6) RETURNING *`,
            [
              book,
              date,
              "Opening workpaper: " + row.coverage_note.slice(0, 950),
              input,
              { ...checked.result, input },
              actor.id,
            ],
          )
        ).rows[0];
        for (const [index, line] of checked.result.lines.entries())
          await db.query(
            "INSERT INTO tpa.finance_book_voucher_lines(book_id,voucher_id,line_number,account_id,debit_paise,credit_paise,memo) VALUES($1,$2,$3,$4,$5,$6,$7)",
            [
              book,
              voucher.id,
              index + 1,
              line.accountId,
              line.debitPaise,
              line.creditPaise,
              line.memo,
            ],
          );
        await ledgerHistory(
          db,
          book,
          "voucher",
          voucher.id,
          "opening_prepared",
          actor.id,
          1,
          row.coverage_note,
          voucher,
        );
        row = (
          await db.query(
            "UPDATE tpa.finance_book_opening_workpapers SET status='prepared',voucher_id=$3,carry_balances=$4,account_versions=$5,version=version+1 WHERE book_id=$1 AND id=$2 RETURNING *",
            [
              book,
              row.id,
              voucher.id,
              JSON.stringify(carry),
              Object.fromEntries(
                accounts.map((account) => [account.id, account.version]),
              ),
            ],
          )
        ).rows[0];
      }
      await db.query(
        "INSERT INTO tpa.finance_book_opening_history(book_id,workpaper_id,version,actor_id,snapshot) VALUES($1,$2,$3,$4,$5)",
        [book, row.id, row.version, actor.id, row],
      );
      return {
        id: row.id,
        version: row.version,
        status: row.status,
        voucherId: row.voucher_id,
      };
    });
  });
}
