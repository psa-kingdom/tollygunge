import "server-only";
import { ledgerBook, ledgerDate } from "@/domain/ledger-system";
import { authorized, OperationError } from "./operation-api";
import type { PoolClient } from "pg";
import { syncFinanceActor } from "./finance-database";
export async function ledgerContext(request: Request, write = false) {
  const actor = await authorized(request, "accounting:read", write);
  let book;
  try {
    book = ledgerBook(new URL(request.url).searchParams.get("book"));
  } catch (error) {
    throw new OperationError((error as Error).message);
  }
  if (write) await syncFinanceActor(book, actor.id);
  return { actor, book };
}
export function ledgerInput<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    throw new OperationError((error as Error).message);
  }
}
export async function approvedBookConfiguration(
  db: PoolClient,
  book: string,
  kind: string,
  date: string,
  lock = true,
) {
  ledgerInput(() => ledgerDate(date));
  return (
    await db.query(
      `SELECT id,version,payload,effective_from::text,approved_at FROM tpa.finance_book_configuration
  WHERE book_id=$1 AND kind=$2 AND status='approved' AND effective_from<=$3::date ORDER BY effective_from DESC LIMIT 1 ${lock ? "FOR SHARE" : ""}`,
      [book, kind, date],
    )
  ).rows[0];
}
export async function ledgerHistory(
  db: PoolClient,
  book: string,
  kind: string,
  id: string,
  action: string,
  actor: string,
  version: number,
  reason: string,
  snapshot: unknown,
) {
  await db.query(
    `INSERT INTO tpa.finance_book_history(book_id,entity_kind,entity_id,action,actor_id,version,reason,snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
    [book, kind, id, action, actor, version, reason, snapshot],
  );
}
