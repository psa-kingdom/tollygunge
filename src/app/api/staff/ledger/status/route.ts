import { authorized, operation } from "@/lib/operation-api";
import { hasPermission } from "@/domain/access";
import { financeDatabaseReadiness } from "@/lib/finance-database";
export async function GET(request: Request) {
  return operation(async () => {
    const actor = await authorized(request, "finance:read");
    const configured = !!(
      process.env.FINANCE_ASSOCIATION_DATABASE_URL &&
      process.env.FINANCE_STUDY_CIRCLE_DATABASE_URL
    );
    if (configured) await financeDatabaseReadiness();
    return {
      configured,
      separateDatabases: configured,
      canEnter: hasPermission(actor.roles, "accounting:read"),
      canPrepare: hasPermission(actor.roles, "accounting:prepare"),
      legacyAvailable: process.env.FINANCE_DATABASES_REQUIRED !== "true",
    };
  });
}
