import "server-only";
import { Pool, type PoolClient } from "pg";
import { databaseOptions } from "./database-options";
import { financeDatabaseConnection } from "@/domain/finance-database";
import type { LedgerBook } from "@/domain/ledger-system";
import { OperationError } from "./operation-error";
const globals = globalThis as unknown as {
  financePools?: Map<string, Pool>;
  financeChecks?: Map<Pool, Promise<void>>;
};
export async function financeDatabase(book: LedgerBook) {
  let connection;
  try {
    connection = financeDatabaseConnection(book, process.env);
  } catch (error) {
    throw new OperationError((error as Error).message, 503);
  }
  const pools: Map<string, Pool> = (globals.financePools ??= new Map<
      string,
      Pool
    >()),
    checks: Map<Pool, Promise<void>> = (globals.financeChecks ??= new Map<
      Pool,
      Promise<void>
    >());
  let pool = pools.get(book);
  if (!pool) {
    pool = new Pool({
      ...databaseOptions({ ...process.env, DATABASE_URL: connection.url }),
      max: 2,
      statement_timeout: 15000,
      idle_in_transaction_session_timeout: 20000,
    });
    pools.set(book, pool);
  }
  if (!checks.has(pool)) {
    const checked = pool
      .query(
        "SELECT current_database() AS name,book_id FROM tpa.finance_database_identity WHERE singleton=true",
      )
      .then((result) => {
        if (
          result.rows.length !== 1 ||
          result.rows[0].name !== connection.name ||
          result.rows[0].book_id !== book
        )
          throw Error("Finance database identity mismatch.");
      })
      .catch(() => {
        checks.delete(pool!);
        throw new OperationError(
          "The selected finance database is unavailable or has the wrong organisation identity.",
          503,
        );
      });
    checks.set(pool, checked);
  }
  await checks.get(pool);
  return pool;
}
export async function syncFinanceActor(book: LedgerBook, id: string) {
  const db = await financeDatabase(book);
  // Identity references only. Authentication, passwords and role administration stay in the website DB.
  await db.query(
    'INSERT INTO public."user"(id) VALUES($1) ON CONFLICT(id) DO NOTHING',
    [id],
  );
}
export async function ledgerTransaction<T>(
  book: LedgerBook,
  work: (client: PoolClient) => Promise<T>,
) {
  const client = await (await financeDatabase(book)).connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
export async function financeDatabaseReadiness() {
  await Promise.all(
    (["association", "study-circle"] as const).map(async (book) => {
      await (await financeDatabase(book)).query("SELECT 1");
    }),
  );
  return {
    association: "ready",
    studyCircle: "ready",
    separateDatabases: true,
  };
}
