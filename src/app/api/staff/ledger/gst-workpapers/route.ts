import { hasPermission } from "@/domain/access";
import { ledgerDate } from "@/domain/ledger-system";
import {
  approvedGstRates,
  gstSupplyInput,
  gstSupplyError,
} from "@/domain/ledger-gst";
import { uuid, text } from "@/domain/operations";
import {
  ledgerContext,
  ledgerInput,
  approvedBookConfiguration,
  ledgerHistory,
} from "@/lib/ledger-book-api";
import { ledgerTransaction } from "@/lib/finance-database";
import { calculateBookVoucher } from "@/lib/book-voucher";
import { operation, jsonBody, OperationError } from "@/lib/operation-api";
import type { GstStage } from "@/lib/ledger-gst-workpaper";
export async function GET(request: Request) {
  return operation(async () => {
    const { book, actor } = await ledgerContext(request);
    return ledgerTransaction(book, async (db) => ({
      actorId: actor.id,
      canPrepare: hasPermission(actor.roles, "accounting:prepare"),
      accounts: (
        await db.query(
          "SELECT * FROM tpa.finance_book_accounts WHERE book_id=$1 AND status='approved' AND active ORDER BY code",
          [book],
        )
      ).rows,
      invoices: (
        await db.query(
          "SELECT id,number,narration,entry_date::text FROM tpa.finance_book_vouchers WHERE book_id=$1 AND status='posted' AND kind='expense' AND coalesce(payload->>'taxMode','none')='none' ORDER BY entry_date DESC LIMIT 200",
          [book],
        )
      ).rows,
      workpapers: (
        await db.query(
          "SELECT w.*,v.number,v.narration,(SELECT jsonb_object_agg(s.key,j.status) FROM jsonb_each(w.stages) s LEFT JOIN tpa.finance_book_vouchers j ON j.book_id=w.book_id AND j.id=(s.value->>'voucherId')::uuid) AS stage_status FROM tpa.finance_book_gst_workpapers w JOIN tpa.finance_book_vouchers v ON v.book_id=w.book_id AND v.id=w.source_voucher_id WHERE w.book_id=$1 ORDER BY w.created_at DESC LIMIT 100",
          [book],
        )
      ).rows,
    }));
  });
}
export async function POST(request: Request) {
  return operation(async () => {
    const { book, actor } = await ledgerContext(request, true),
      body = (await jsonBody(request)) as Record<string, unknown>;
    if (!hasPermission(actor.roles, "accounting:prepare"))
      throw new OperationError("Access denied.", 403);
    return ledgerTransaction(book, async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        "finance-ledger:" + book,
      ]);
      let row: {
        id: string;
        version: number;
        created_by: string;
        source_voucher_id: string;
        facts: {
          amounts: number[];
          itcEligible: boolean;
          policy: unknown;
          reason: string;
        };
        stages: Record<string, GstStage>;
      };
      if (body.action === "create") {
        const source = (
          await db.query(
            "SELECT *,entry_date::text AS invoice_date FROM tpa.finance_book_vouchers WHERE book_id=$1 AND id=$2 FOR SHARE",
            [book, ledgerInput(() => uuid(body.sourceVoucherId))],
          )
        ).rows[0];
        if (
          !source ||
          source.kind !== "expense" ||
          source.status !== "posted" ||
          source.payload.taxMode !== "none"
        )
          throw new OperationError(
            "Choose a posted expense invoice recorded without supplier-charged GST. RCM must not increase the vendor invoice.",
          );
        const policy = await approvedBookConfiguration(
            db,
            book,
            "tds",
            source.invoice_date,
          ),
          rate = Number(body.rateBps),
          mode = String(body.taxMode),
          supply = ledgerInput(() => gstSupplyInput(body.gstSupply));
        if (
          !policy?.payload.gstApplicable ||
          !approvedGstRates(policy.payload).includes(rate) ||
          rate <= 0
        )
          throw new OperationError(
            "Choose a positive GST rate approved for the source invoice date.",
          );
        const supplyError = gstSupplyError(
          mode as "split" | "igst",
          supply,
          true,
        );
        if (!["split", "igst"].includes(mode) || supplyError)
          throw new OperationError(
            supplyError || "Choose CGST + SGST or IGST.",
          );
        const base = Number(source.calculation.basePaise),
          component = Number(
            (BigInt(base) * BigInt(rate) +
              BigInt(mode === "split" ? 10000 : 5000)) /
              BigInt(mode === "split" ? 20000 : 10000),
          ),
          amounts = mode === "split" ? [component, component] : [component];
        if (typeof body.itcEligible !== "boolean")
          throw new OperationError("Record reviewed ITC eligibility.");
        const facts = {
          basePaise: base,
          rateBps: rate,
          taxMode: mode,
          gstSupply: supply,
          amounts,
          itcEligible: body.itcEligible,
          reason: text(
            body.reason,
            "RCM applicability and ITC review basis",
            2000,
            20,
          ),
          policy: {
            id: policy.id,
            version: policy.version,
            payload: policy.payload,
          },
        };
        const existing = (
          await db.query(
            "SELECT * FROM tpa.finance_book_gst_workpapers WHERE book_id=$1 AND source_voucher_id=$2",
            [book, source.id],
          )
        ).rows[0];
        if (existing) return existing;
        row = (
          await db.query(
            "INSERT INTO tpa.finance_book_gst_workpapers(book_id,source_voucher_id,created_by,facts) VALUES($1,$2,$3,$4) RETURNING *",
            [book, source.id, actor.id, facts],
          )
        ).rows[0];
      } else if (body.action === "prepare") {
        row = (
          await db.query(
            "SELECT * FROM tpa.finance_book_gst_workpapers WHERE book_id=$1 AND id=$2 FOR UPDATE",
            [book, ledgerInput(() => uuid(body.id))],
          )
        ).rows[0];
        if (!row || row.created_by !== actor.id)
          throw new OperationError(
            "Only the GST workpaper preparer creates its stage journals.",
            403,
          );
        if (row.version !== body.version)
          throw new OperationError("GST workpaper changed. Reload.", 409);
        const stage = String(body.stage),
          date = ledgerInput(() => ledgerDate(body.entryDate));
        if (!["accrual", "payment", "claim"].includes(stage))
          throw new OperationError("Choose the GST stage.");
        if (row.stages[stage])
          return {
            id: row.id,
            version: row.version,
            voucherId: row.stages[stage].voucherId,
          };
        if (stage === "claim" && !row.facts.itcEligible)
          throw new OperationError(
            "ITC is disallowed in this reviewed treatment.",
          );
        const ids = (value: unknown) => {
          if (
            !Array.isArray(value) ||
            value.length !== row.facts.amounts.length
          )
            throw new OperationError(
              "Choose an explicit account for each GST component.",
            );
          return value.map((v) => ledgerInput(() => uuid(v)));
        };
        const debit = ids(body.debitAccountIds),
          credit = ids(body.creditAccountIds),
          accounts = (
            await db.query(
              "SELECT id,class FROM tpa.finance_book_accounts WHERE book_id=$1 AND id=ANY($2::uuid[]) AND status='approved' AND active",
              [book, [...debit, ...credit]],
            )
          ).rows,
          cls = (id: string) => accounts.find((a) => a.id === id)?.class;
        if (
          debit.some(
            (id: string) =>
              ![
                stage === "accrual" && !row.facts.itcEligible
                  ? "expense"
                  : stage === "payment"
                    ? "liability"
                    : "asset",
              ].includes(cls(id)),
          ) ||
          credit.some(
            (id: string) =>
              cls(id) !== (stage === "accrual" ? "liability" : "asset"),
          ) ||
          debit.some((id: string) => credit.includes(id))
        )
          throw new OperationError(
            "Use reviewed accounts matching accrual, actual bank payment and eligible input-credit treatment. No circular balancing accounts.",
          );
        const accrual = row.stages.accrual as GstStage | undefined,
          payment = row.stages.payment as GstStage | undefined;
        if (
          stage === "payment" &&
          (!accrual ||
            JSON.stringify(debit) !==
              JSON.stringify(
                accrual.lines
                  .filter((l) => l.creditPaise)
                  .map((l) => l.accountId),
              ))
        )
          throw new OperationError(
            "Payment must debit the same RCM liabilities accrued.",
          );
        if (
          stage === "claim" &&
          (!payment ||
            !accrual ||
            JSON.stringify(credit) !==
              JSON.stringify(
                accrual.lines
                  .filter((l) => l.debitPaise)
                  .map((l) => l.accountId),
              ))
        )
          throw new OperationError(
            "Claim must release the same RCM input-credit suspense accounts after payment.",
          );
        const paymentReference =
          stage === "payment"
            ? text(
                body.paymentReference,
                "Actual tax payment / challan reference",
                300,
                3,
              )
            : "";
        const lines = row.facts.amounts.flatMap((amount: number, i: number) => [
            {
              accountId: debit[i],
              debitPaise: amount,
              creditPaise: 0,
              memo: `RCM ${stage}`,
            },
            {
              accountId: credit[i],
              debitPaise: 0,
              creditPaise: amount,
              memo: `RCM ${stage}`,
            },
          ]),
          checked = await calculateBookVoucher(db, book, {
            entryDate: date,
            voucher: { kind: "journal", lines },
          }),
          input = {
            ...checked.result.input,
            gstWorkpaper: { id: row.id, stage },
          },
          result = { ...checked.result, input };
        const voucher = (
          await db.query(
            "INSERT INTO tpa.finance_book_vouchers(book_id,kind,entry_date,narration,payload,calculation,policy_snapshot,created_by) VALUES($1,'journal',$2,$3,$4,$5,$6,$7) RETURNING *",
            [
              book,
              date,
              `RCM ${stage} · ${row.source_voucher_id}`,
              input,
              result,
              row.facts.policy,
              actor.id,
            ],
          )
        ).rows[0];
        for (const [i, l] of lines.entries())
          await db.query(
            "INSERT INTO tpa.finance_book_voucher_lines(book_id,voucher_id,line_number,account_id,debit_paise,credit_paise,memo) VALUES($1,$2,$3,$4,$5,$6,$7)",
            [
              book,
              voucher.id,
              i + 1,
              l.accountId,
              l.debitPaise,
              l.creditPaise,
              l.memo,
            ],
          );
        row = (
          await db.query(
            "UPDATE tpa.finance_book_gst_workpapers SET stages=stages||$3::jsonb,version=version+1 WHERE book_id=$1 AND id=$2 RETURNING *",
            [
              book,
              row.id,
              JSON.stringify({
                [stage]: {
                  voucherId: voucher.id,
                  date,
                  lines,
                  paymentReference,
                },
              }),
            ],
          )
        ).rows[0];
        await calculateBookVoucher(db, book, {
          id: voucher.id,
          entryDate: date,
          voucher: input,
        });
        await ledgerHistory(
          db,
          book,
          "voucher",
          voucher.id,
          "gst_stage_prepared",
          actor.id,
          1,
          row.facts.reason,
          voucher,
        );
      } else
        throw new OperationError(
          "Create a GST workpaper or prepare its next stage.",
        );
      await db.query(
        "INSERT INTO tpa.finance_book_gst_workpaper_history(book_id,workpaper_id,version,actor_id,snapshot) VALUES($1,$2,$3,$4,$5)",
        [book, row.id, row.version, actor.id, row],
      );
      return row;
    });
  });
}
