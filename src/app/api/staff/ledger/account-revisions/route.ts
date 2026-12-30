import { masterDetails } from "@/domain/ledger-master-profile";
import { ledgerTransaction as transaction } from "@/lib/finance-database";
import { hasPermission } from "@/domain/access";
import { text, uuid } from "@/domain/operations";
import {
  ledgerContext,
  ledgerHistory,
  ledgerInput,
} from "@/lib/ledger-book-api";
import { operation, jsonBody, OperationError } from "@/lib/operation-api";
export async function GET(request: Request) {
  return operation(async () => {
    const { book } = await ledgerContext(request);
    return transaction(book, async (db) => ({
      revisions: (
        await db.query(
          "SELECT r.*,a.code FROM tpa.finance_book_account_revisions r JOIN tpa.finance_book_accounts a ON a.book_id=r.book_id AND a.id=r.account_id WHERE r.book_id=$1 ORDER BY r.created_at DESC LIMIT 1000",
          [book],
        )
      ).rows,
    }));
  });
}
export async function POST(request: Request) {
  return operation(async () => {
    const { book, actor } = await ledgerContext(request, true),
      body = (await jsonBody(request)) as Record<string, unknown>,
      action = String(body.action);
    if (!["save", "submit", "approve", "return", "reject"].includes(action))
      throw new OperationError("Choose a master amendment action.");
    const prepare =
      hasPermission(actor.roles, "accounting:prepare") ||
      hasPermission(actor.roles, "accounting:configure");
    if (
      ["save", "submit"].includes(action)
        ? !prepare
        : !hasPermission(actor.roles, "accounting:review")
    )
      throw new OperationError("Access denied.", 403);
    const reason = text(body.reason ?? "", "Review reason", 1000);
    if (["return", "reject"].includes(action) && reason.length < 3)
      throw new OperationError("Enter a review reason.");
    return transaction(book, async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        "finance-ledger:" + book,
      ]);
      let row = body.id
        ? (
            await db.query(
              "SELECT * FROM tpa.finance_book_account_revisions WHERE book_id=$1 AND id=$2 FOR UPDATE",
              [book, uuid(body.id)],
            )
          ).rows[0]
        : undefined;
      if (body.id && !row)
        throw new OperationError("Amendment not found in these books.", 404);
      if (row && row.version !== body.version)
        throw new OperationError(
          "Amendment changed. Reload before continuing.",
          409,
        );
      if (!row && (action !== "save" || body.version !== 0))
        throw new OperationError("Start with an amendment draft.");
      const account = (
        await db.query(
          "SELECT * FROM tpa.finance_book_accounts WHERE book_id=$1 AND id=$2 FOR UPDATE",
          [book, uuid(row?.account_id ?? body.accountId)],
        )
      ).rows[0];
      if (!account || account.status !== "approved")
        throw new OperationError(
          "Choose an approved master from these books.",
          404,
        );
      if (
        ["save", "submit", "approve"].includes(action) &&
        row &&
        row.base_version !== account.version
      )
        throw new OperationError(
          "The approved master changed. Reject this stale proposal and prepare a new amendment.",
          409,
        );
      if (action === "save") {
        if (
          row &&
          (row.created_by !== actor.id ||
            !["draft", "returned"].includes(row.status))
        )
          throw new OperationError(
            "Only the preparer can edit an unreviewed amendment.",
            403,
          );
        const v = body.payload as Record<string, unknown>;
        if (
          !v ||
          typeof v !== "object" ||
          Array.isArray(v) ||
          typeof v.active !== "boolean" ||
          !Array.isArray(v.tags) ||
          v.tags.length > 30
        )
          throw new OperationError("Enter amendment details and availability.");
        const payload = {
          name: text(v.name, "Master name", 160, 1),
          groupName: text(v.groupName ?? "", "Group", 120),
          tags: [
            ...new Set(v.tags.map((tag) => text(tag, "Search tag", 60, 1))),
          ],
          active: v.active,
          details: ledgerInput(() => masterDetails(v.details ?? {})),
        };
        if (
          !payload.details ||
          typeof payload.details !== "object" ||
          Array.isArray(payload.details) ||
          JSON.stringify(payload.details).length > 20000
        )
          throw new OperationError("Enter master details under 20 KB.");
        row = (
          await db.query(
            row
              ? "UPDATE tpa.finance_book_account_revisions SET payload=$3,status='draft',version=version+1,reviewed_by=NULL WHERE book_id=$1 AND id=$2 RETURNING *"
              : "INSERT INTO tpa.finance_book_account_revisions(book_id,account_id,payload,base_version,created_by) VALUES($1,$2,$3,$4,$5) RETURNING *",
            row
              ? [book, row.id, payload]
              : [book, account.id, payload, account.version, actor.id],
          )
        ).rows[0];
      } else {
        if (
          action === "submit"
            ? row.created_by !== actor.id ||
              !["draft", "returned"].includes(row.status)
            : row.created_by === actor.id || row.status !== "submitted"
        )
          throw new OperationError("Use independent amendment review.", 403);
        const status = {
          submit: "submitted",
          approve: "approved",
          return: "returned",
          reject: "rejected",
        }[action];
        row = (
          await db.query(
            "UPDATE tpa.finance_book_account_revisions SET status=$3,version=version+1,reviewed_by=$4 WHERE book_id=$1 AND id=$2 RETURNING *",
            [book, row.id, status, action === "submit" ? null : actor.id],
          )
        ).rows[0];
        if (action === "approve") {
          const p = row.payload;
          const updated = (
            await db.query(
              "UPDATE tpa.finance_book_accounts SET name=$3,group_name=$4,tags=$5,details=$6,active=$7,applied_revision=$8,version=version+1 WHERE book_id=$1 AND id=$2 RETURNING *",
              [
                book,
                account.id,
                p.name,
                p.groupName,
                p.tags,
                p.details,
                p.active,
                row.id,
              ],
            )
          ).rows[0];
          await ledgerHistory(
            db,
            book,
            "account",
            account.id,
            "amendment_applied",
            actor.id,
            updated.version,
            reason,
            updated,
          );
        }
      }
      await ledgerHistory(
        db,
        book,
        "account-revision",
        row.id,
        action,
        actor.id,
        row.version,
        reason,
        row,
      );
      return { id: row.id, status: row.status, version: row.version };
    });
  });
}
