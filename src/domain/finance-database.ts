import { ledgerBook, type LedgerBook } from "./ledger-system";
export function financeDatabaseConnection(
  book: LedgerBook,
  env: Record<string, string | undefined>,
) {
  ledgerBook(book);
  const keys = {
    association: "FINANCE_ASSOCIATION_DATABASE_URL",
    "study-circle": "FINANCE_STUDY_CIRCLE_DATABASE_URL",
  } as const;
  const parse = (key: string) => {
    try {
      const url = new URL(env[key] || "");
      if (
        !["postgres:", "postgresql:"].includes(url.protocol) ||
        !url.hostname ||
        url.pathname.length < 2
      )
        throw Error();
      return url;
    } catch {
      throw Error("Both organisation finance databases must be configured.");
    }
  };
  const association = parse(keys.association),
    study = parse(keys["study-circle"]);
  const identity = (url: URL) =>
    `${url.hostname.toLowerCase()}:${url.port || 5432}${decodeURIComponent(url.pathname)}`;
  if (identity(association) === identity(study))
    throw Error("Association and Study Circle require distinct databases.");
  if (env.DATABASE_URL) {
    const core = new URL(env.DATABASE_URL);
    if ([association, study].some((url) => identity(url) === identity(core)))
      throw Error(
        "Finance databases must be separate from the website database.",
      );
  }
  const url = book === "association" ? association : study;
  return { url: url.href, name: decodeURIComponent(url.pathname.slice(1)) };
}
