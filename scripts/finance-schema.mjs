import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
export async function migrateFinanceDatabase(pool, book) {
  if (!["association", "study-circle"].includes(book))
    throw Error("Invalid finance database identity");
  const db = await pool.connect();
  try {
    await db.query("SELECT pg_advisory_lock(894212037)");
    const identityExists = (
      await db.query(
        "SELECT to_regclass('tpa.finance_database_identity') AS present",
      )
    ).rows[0].present;
    if (
      identityExists &&
      (
        await db.query(
          "SELECT book_id FROM tpa.finance_database_identity WHERE singleton",
        )
      ).rows[0]?.book_id !== book
    )
      throw Error("Finance database identity is immutable");
    await db.query(`CREATE SCHEMA IF NOT EXISTS tpa;
   CREATE TABLE IF NOT EXISTS public."user"(id TEXT PRIMARY KEY);
   CREATE TABLE IF NOT EXISTS public.finance_migrations(name TEXT PRIMARY KEY,checksum TEXT NOT NULL,applied_at TIMESTAMPTZ NOT NULL DEFAULT now());
   CREATE TABLE IF NOT EXISTS tpa.audit_events(id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor_user_id TEXT REFERENCES public."user"(id),action TEXT NOT NULL,entity_id TEXT,recorded_at TIMESTAMPTZ NOT NULL DEFAULT now());`);
    for (const name of (
      await readdir(new URL("../migrations/finance/", import.meta.url))
    )
      .filter((name) => name.endsWith(".sql"))
      .sort()) {
      const sql = await readFile(
          new URL("../migrations/finance/" + name, import.meta.url),
          "utf8",
        ),
        checksum = createHash("sha256")
          .update(sql.replace(/\r\n/g, "\n"))
          .digest("hex");
      const applied = (
        await db.query(
          "SELECT checksum FROM public.finance_migrations WHERE name=$1",
          [name],
        )
      ).rows[0];
      if (applied) {
        if (applied.checksum !== checksum)
          throw Error("Applied finance migration changed: " + name);
        continue;
      }
      await db.query("BEGIN");
      try {
        await db.query(sql);
        await db.query(
          "INSERT INTO public.finance_migrations(name,checksum) VALUES($1,$2)",
          [name, checksum],
        );
        await db.query("COMMIT");
      } catch (error) {
        await db.query("ROLLBACK");
        throw error;
      }
    }
    const current = (
      await db.query(
        "SELECT to_regclass('tpa.finance_database_identity') AS present",
      )
    ).rows[0].present;
    if (!current) {
      await db.query("BEGIN");
      try {
        await db.query("DELETE FROM tpa.finance_books WHERE id<>$1", [book]);
        await db.query(
          `CREATE TABLE tpa.finance_database_identity(singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK(singleton),book_id TEXT NOT NULL UNIQUE REFERENCES tpa.finance_books(id));`,
        );
        await db.query(
          "INSERT INTO tpa.finance_database_identity(book_id) VALUES($1)",
          [book],
        );
        await db.query(`CREATE FUNCTION tpa.check_finance_database_scope() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN IF NEW.book_id IS DISTINCT FROM (SELECT book_id FROM tpa.finance_database_identity WHERE singleton) THEN RAISE EXCEPTION 'Wrong organisation database'; END IF; RETURN NEW; END $$;`);
        const tables = (
          await db.query(
            "SELECT table_name FROM information_schema.columns WHERE table_schema='tpa' AND column_name='book_id' AND table_name<>'finance_database_identity'",
          )
        ).rows;
        for (const { table_name: name } of tables) {
          if (!/^[a-z_]+$/.test(name)) throw Error("Invalid schema identifier");
          await db.query(
            `CREATE TRIGGER finance_database_scope BEFORE INSERT OR UPDATE ON tpa.${name} FOR EACH ROW EXECUTE FUNCTION tpa.check_finance_database_scope()`,
          );
        }
        await db.query("COMMIT");
      } catch (error) {
        await db.query("ROLLBACK");
        throw error;
      }
    }
    const scoped = (
      await db.query(
        "SELECT c.table_name FROM information_schema.columns c WHERE c.table_schema='tpa' AND c.column_name='book_id' AND c.table_name<>'finance_database_identity' AND NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=('tpa.'||c.table_name)::regclass AND tgname='finance_database_scope')",
      )
    ).rows;
    for (const { table_name: name } of scoped) {
      if (!/^[a-z_]+$/.test(name)) throw Error("Invalid schema identifier");
      await db.query(
        `CREATE TRIGGER finance_database_scope BEFORE INSERT OR UPDATE ON tpa.${name} FOR EACH ROW EXECUTE FUNCTION tpa.check_finance_database_scope()`,
      );
    }
    if (
      (
        await db.query(
          "SELECT book_id FROM tpa.finance_database_identity WHERE singleton",
        )
      ).rows[0]?.book_id !== book
    )
      throw Error("Finance database identity is immutable");
  } finally {
    await db.query("SELECT pg_advisory_unlock(894212037)");
    db.release();
  }
}
export async function grantFinanceDatabase(pool, role) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(role))
    throw Error("Invalid database role");
  const tables = JSON.parse(
    await readFile(
      new URL("./security/finance-permissions.json", import.meta.url),
      "utf8",
    ),
  );
  await pool.query(
    `REVOKE ALL ON ALL TABLES IN SCHEMA public,tpa FROM "${role}"`,
  );
  await pool.query(
    `REVOKE ALL ON ALL SEQUENCES IN SCHEMA public,tpa FROM "${role}"`,
  );
  await pool.query(`GRANT USAGE ON SCHEMA public,tpa TO "${role}"`);
  for (const [table, verbs] of Object.entries(tables))
    await pool.query(`GRANT ${verbs.join(",")} ON TABLE ${table} TO "${role}"`);
  await pool.query(
    `GRANT USAGE ON SEQUENCE tpa.audit_events_id_seq TO "${role}"`,
  );
}
