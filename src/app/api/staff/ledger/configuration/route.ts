import {
  ledgerTransaction as transaction,
  syncFinanceActor,
} from "@/lib/finance-database";
import { hasPermission } from "@/domain/access";
import { ledgerBook, ledgerDate, ledgerBooks } from "@/domain/ledger-system";
import { configurationInput } from "@/domain/ledger-configuration";
import { uuid, text } from "@/domain/operations";
import {
  authorized,
  operation,
  jsonBody,
  OperationError,
  audit,
} from "@/lib/operation-api";

function book(request: Request) {
  try {
    return ledgerBook(new URL(request.url).searchParams.get("book"));
  } catch (error) {
    throw new OperationError((error as Error).message);
  }
}
export async function GET(request: Request) {
  return operation(async () => {
    const actor = await authorized(request, "accounting:read"),
      bookId = book(request);
    const on = new URL(request.url).searchParams.get("on");
    if (on)
      try {
        ledgerDate(on);
      } catch (error) {
        throw new OperationError((error as Error).message);
      }
    return transaction(bookId, async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      const configurations = (
        await db.query(
          `SELECT id,book_id,kind,effective_from::text,payload,status,version,created_by,reviewed_by,approved_at
   FROM tpa.finance_book_configuration WHERE book_id=$1 ORDER BY effective_from DESC,created_at DESC`,
          [bookId],
        )
      ).rows;
      const history = (
        await db.query(
          `SELECT configuration_id,version,action,actor_id,reason,recorded_at FROM tpa.finance_book_configuration_history WHERE book_id=$1 ORDER BY recorded_at DESC LIMIT 200`,
          [bookId],
        )
      ).rows;
      return {
        book: ledgerBooks.find((row) => row.id === bookId),
        configurations,
        history,
        actorId: actor.id,
        permissions: {
          configure: hasPermission(actor.roles, "accounting:configure"),
          review: hasPermission(actor.roles, "accounting:review"),
        },
      };
    });
  });
}
export async function POST(request: Request) {
  return operation(async () => {
    const actor = await authorized(request, "accounting:read", true),
      bookId = book(request),
      body = (await jsonBody(request)) as Record<string, unknown>;
    await syncFinanceActor(bookId, actor.id);
    const action = String(body.action);
    if (!["save", "submit", "approve", "return", "reject"].includes(action))
      throw new OperationError("Choose a configuration action.");
    if (
      !hasPermission(
        actor.roles,
        ["save", "submit"].includes(action)
          ? "accounting:configure"
          : "accounting:review",
      )
    )
      throw new OperationError("Access denied.", 403);
    return transaction(bookId, async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        "finance-ledger:" + bookId,
      ]);
      let id: string,
        version: number,
        payload: unknown,
        kind: unknown,
        effectiveFrom: unknown,
        status: string;
      const reason = text(body.reason ?? "", "Review reason", 1000);
      if (["return", "reject"].includes(action) && reason.trim().length < 3)
        throw new OperationError(
          "Record a reason for returning or rejecting this configuration.",
        );
      if (!body.id) {
        if (action !== "save" || body.version !== 0)
          throw new OperationError(
            "New configuration starts as a draft at version zero.",
          );
        let input;
        try {
          input = configurationInput(
            body.kind,
            body.payload,
            body.effectiveFrom,
          );
        } catch (error) {
          throw new OperationError((error as Error).message);
        }
        ({ kind, payload, effectiveFrom } = input);
        status = "draft";
        version = 1;
        id = (
          await db.query(
            `INSERT INTO tpa.finance_book_configuration(book_id,kind,effective_from,payload,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$5) RETURNING id`,
            [bookId, kind, effectiveFrom, payload, actor.id],
          )
        ).rows[0].id;
      } else {
        id = uuid(body.id);
        const row = (
          await db.query(
            "SELECT *,effective_from::text AS effective_date FROM tpa.finance_book_configuration WHERE book_id=$1 AND id=$2 FOR UPDATE",
            [bookId, id],
          )
        ).rows[0];
        if (!row)
          throw new OperationError(
            "Configuration not found in the selected books.",
            404,
          );
        if (!Number.isSafeInteger(body.version) || row.version !== body.version)
          throw new OperationError(
            "Configuration changed. Reload before continuing.",
            409,
          );
        ({ payload, kind } = row);
        effectiveFrom = row.effective_date;
        version = row.version + 1;
        if (["save", "submit"].includes(action)) {
          if (
            row.created_by !== actor.id ||
            !["draft", "returned"].includes(row.status)
          )
            throw new OperationError(
              "Only the preparer can edit or submit an unreviewed draft.",
              403,
            );
          if (action === "save") {
            let input;
            try {
              input = configurationInput(
                row.kind,
                body.payload,
                body.effectiveFrom,
              );
            } catch (error) {
              throw new OperationError((error as Error).message);
            }
            payload = input.payload;
            effectiveFrom = input.effectiveFrom;
          }
          status = action === "save" ? "draft" : "submitted";
        } else {
          if (row.status !== "submitted" || row.created_by === actor.id)
            throw new OperationError(
              "A different authorized reviewer must review a submitted configuration.",
              403,
            );
          status =
            action === "approve"
              ? "approved"
              : action === "return"
                ? "returned"
                : "rejected";
        }
        await db.query(
          `UPDATE tpa.finance_book_configuration SET payload=$3,effective_from=$4,status=$5,version=$6,updated_by=$7,
    reviewed_by=CASE WHEN $5 IN ('approved','returned','rejected') THEN $7 ELSE NULL END,
    approved_at=CASE WHEN $5='approved' THEN now() ELSE NULL END WHERE book_id=$1 AND id=$2`,
          [bookId, id, payload, effectiveFrom, status, version, actor.id],
        );
      }
      await db.query(
        `INSERT INTO tpa.finance_book_configuration_history(book_id,configuration_id,version,action,actor_id,reason,payload)
   VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [
          bookId,
          id,
          version,
          !body.id
            ? "created"
            : action === "save"
              ? "saved"
              : action === "submit"
                ? "submitted"
                : action === "approve"
                  ? "approved"
                  : action === "return"
                    ? "returned"
                    : "rejected",
          actor.id,
          reason,
          payload,
        ],
      );
      await audit(
        db,
        actor.id,
        `finance_book.configuration_${action}`,
        `${bookId}:${id}`,
      );
      return { bookId, id, version, status, kind };
    });
  });
}
