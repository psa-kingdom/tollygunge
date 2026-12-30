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
    const { actor, book } = await ledgerContext(request),
      query = new URL(request.url).searchParams;
    const q = (query.get("q") || "").trim();
    const id = query.get("id") || "";
    if (id) uuid(id);
    if (q.length > 160)
      throw new OperationError("Use a search up to 160 characters.");
    return transaction(book, async (db) => {
      const accounts = (
        await db.query(
          `SELECT id,code,name,class,group_name,tags,details,status,version,created_by,reviewed_by,active FROM tpa.finance_book_accounts
   WHERE book_id=$1 AND (NOT $3::boolean OR (status='approved' AND active))
   AND ($4='' OR id=nullif($4,'')::uuid)
   AND NOT EXISTS(SELECT 1 FROM unnest($2::text[]) token WHERE strpos(lower(concat_ws(' ',code,name,group_name,array_to_string(tags,' '))),lower(token))=0)
   ORDER BY code LIMIT 1001`,
          [
            book,
            q.split(/\s+/).filter(Boolean),
            query.get("approved") === "true",
            id,
          ],
        )
      ).rows;
      return {
        accounts: accounts.slice(0, 1000),
        hasMore: accounts.length > 1000,
        actorId: actor.id,
        permissions: {
          prepare:
            hasPermission(actor.roles, "accounting:configure") ||
            hasPermission(actor.roles, "accounting:prepare"),
          review: hasPermission(actor.roles, "accounting:review"),
        },
      };
    });
  });
}
export async function POST(request: Request) {
  return operation(async () => {
    const { actor, book } = await ledgerContext(request, true),
      body = (await jsonBody(request)) as Record<string, unknown>,
      action = String(body.action);
    if (!["save", "submit", "approve", "return", "reject"].includes(action))
      throw new OperationError("Choose a master action.");
    const prepare =
      hasPermission(actor.roles, "accounting:configure") ||
      hasPermission(actor.roles, "accounting:prepare");
    if (
      ["save", "submit"].includes(action)
        ? !prepare
        : !hasPermission(actor.roles, "accounting:review")
    )
      throw new OperationError("Access denied.", 403);
    const reason = text(body.reason ?? "", "Review reason", 1000);
    if (["return", "reject"].includes(action) && reason.trim().length < 3)
      throw new OperationError("Enter a review reason.");
    return transaction(book, async (db) => {
      let row;
      if (body.id) {
        row = (
          await db.query(
            "SELECT * FROM tpa.finance_book_accounts WHERE book_id=$1 AND id=$2 FOR UPDATE",
            [book, uuid(body.id)],
          )
        ).rows[0];
        if (!row)
          throw new OperationError("Master not found in these books.", 404);
        if (row.version !== body.version)
          throw new OperationError(
            "Master changed. Reload before continuing.",
            409,
          );
      } else if (action !== "save" || body.version !== 0)
        throw new OperationError("New masters start as drafts.");
      if (action === "save") {
        if (
          row &&
          (row.created_by !== actor.id ||
            !["draft", "returned"].includes(row.status))
        )
          throw new OperationError(
            "Only the preparer edits an unreviewed master.",
            403,
          );
        const code = text(body.code, "Master code", 32, 1),
          name = text(body.name, "Master name", 160, 1),
          group = text(body.groupName ?? "", "Group", 120);
        if (
          !["asset", "liability", "fund", "income", "expense"].includes(
            String(body.class),
          )
        )
          throw new OperationError("Choose an account class.");
        if (!Array.isArray(body.tags) || body.tags.length > 30)
          throw new OperationError("Enter up to 30 search tags.");
        const tags = [
          ...new Set(body.tags.map((tag) => text(tag, "Search tag", 60, 1))),
        ];
        const details = ledgerInput(() => masterDetails(body.details ?? {}));
        if (
          typeof details !== "object" ||
          !details ||
          Array.isArray(details) ||
          JSON.stringify(details).length > 20000
        )
          throw new OperationError("Enter master details under 20 KB.");
        row = body.id
          ? (
              await db.query(
                `UPDATE tpa.finance_book_accounts SET code=$3,name=$4,class=$5,group_name=$6,tags=$7,details=$8,status='draft',version=version+1,reviewed_by=NULL WHERE book_id=$1 AND id=$2 RETURNING *`,
                [book, row.id, code, name, body.class, group, tags, details],
              )
            ).rows[0]
          : (
              await db.query(
                `INSERT INTO tpa.finance_book_accounts(book_id,code,name,class,group_name,tags,details,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
                [book, code, name, body.class, group, tags, details, actor.id],
              )
            ).rows[0];
      } else {
        if (
          action === "submit"
            ? row.created_by !== actor.id ||
              !["draft", "returned"].includes(row.status)
            : row.created_by === actor.id || row.status !== "submitted"
        )
          throw new OperationError(
            "Use the independent master review workflow.",
            403,
          );
        const status = {
          submit: "submitted",
          approve: "approved",
          return: "returned",
          reject: "rejected",
        }[action]!;
        row = (
          await db.query(
            `UPDATE tpa.finance_book_accounts SET status=$3,version=version+1,reviewed_by=$4 WHERE book_id=$1 AND id=$2 RETURNING *`,
            [book, row.id, status, action === "submit" ? null : actor.id],
          )
        ).rows[0];
      }
      await ledgerHistory(
        db,
        book,
        "account",
        row.id,
        action,
        actor.id,
        row.version,
        reason,
        row,
      );
      return { id: row.id, version: row.version, status: row.status };
    });
  });
}
