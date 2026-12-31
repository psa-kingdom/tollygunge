import { automaticTdsRules } from "@/domain/ledger-tds-starters";
import { automaticTdsYear } from "@/domain/ledger-tds";
import { ledgerDate } from "@/domain/ledger-system";
import {
  ledgerContext,
  ledgerInput,
  approvedBookConfiguration,
} from "@/lib/ledger-book-api";
import { ledgerTransaction } from "@/lib/finance-database";
import { operation } from "@/lib/operation-api";
export async function GET(request: Request) {
  return operation(async () => {
    const { book } = await ledgerContext(request),
      date = ledgerInput(() =>
        ledgerDate(new URL(request.url).searchParams.get("date")),
      );
    return ledgerTransaction(book, async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      const policy = await approvedBookConfiguration(
          db,
          book,
          "tds",
          date,
          false,
        ),
        company = await approvedBookConfiguration(
          db,
          book,
          "company",
          date,
          false,
        );
      const history =
        (
          await db.query(
            "SELECT id,version,coverage_through::text,deductor_tan FROM tpa.finance_book_tds_history_batches WHERE book_id=$1 AND status='approved' ORDER BY approved_at DESC,id DESC LIMIT 1",
            [book],
          )
        ).rows[0] ?? null;
      const supported =
        date >= automaticTdsYear.from && date <= automaticTdsYear.to;
      const rules =
        supported && policy
          ? ledgerInput(() => automaticTdsRules(policy.payload))
          : [];
      return {
        book,
        date,
        supported,
        year: automaticTdsYear.code,
        rules,
        history,
        company: {
          name: company?.payload.name ?? "",
          tan: company?.payload.tan ?? "",
          pan: company?.payload.pan ?? "",
        },
        configuration: policy
          ? {
              id: policy.id,
              version: policy.version,
              automaticEnabled: policy.payload.automaticEnabled === true,
              caSignedBy: policy.payload.caSignedBy ?? "",
              caSignedOn: policy.payload.caSignedOn ?? "",
            }
          : null,
      };
    });
  });
}
