import { authorized, operation } from "@/lib/operation-api";
import { getDatabase } from "@/lib/database";

type Aggregate = { month: string; source: string; kind: string; status: string; amount_paise: string; entry_count: string };

export async function GET(request: Request) {
  return operation(async () => {
    await authorized(request, "finance:read");
    const months = new URL(request.url).searchParams.get("months") === "6" ? 6 : 12;
    const db = getDatabase();
    const { rows: periods } = await db.query<{ month: string }>(`
      SELECT to_char(month, 'YYYY-MM') AS month
      FROM generate_series(
        date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') - ($1::int - 1) * interval '1 month',
        date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata'), interval '1 month'
      ) month`, [months]);
    const first = periods[0]?.month;
    const last = periods.at(-1)?.month;
    const { rows: finance } = await db.query<Aggregate>(`
      WITH expanded AS (
        SELECT to_char(COALESCE(NULLIF(line.value->>'date', '')::date, f.entry_date), 'YYYY-MM') AS month,
          CASE WHEN f.event_id IS NULL THEN 'other' ELSE 'event' END AS source,
          f.kind, f.status,
          CASE WHEN f.kind IN ('income','expenses')
            THEN COALESCE(NULLIF(line.value->>'amountPaise', '')::bigint, 0)
            ELSE f.amount_paise END AS amount_paise,
          f.id
        FROM tpa.finance_entries f
        LEFT JOIN LATERAL jsonb_array_elements(
          CASE WHEN f.kind IN ('income','expenses') THEN f.lines ELSE '[]'::jsonb END
        ) line ON true
        WHERE f.status IN ('approved','submitted')
      )
      SELECT month, source, kind, status, sum(amount_paise)::text AS amount_paise,
        count(DISTINCT id)::text AS entry_count
      FROM expanded WHERE month BETWEEN $1 AND $2
      GROUP BY month, source, kind, status ORDER BY month, source, kind, status`, [first, last]);
    const { rows: membership } = await db.query<{ month: string; amount_paise: string; entry_count: string }>(`
      SELECT to_char(paid_on, 'YYYY-MM') AS month, sum(amount_paise)::text AS amount_paise,
        count(*)::text AS entry_count
      FROM tpa.membership_payments WHERE to_char(paid_on, 'YYYY-MM') BETWEEN $1 AND $2
      GROUP BY 1 ORDER BY 1`, [first, last]);
    const { rows: pending } = await db.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM tpa.finance_entries WHERE status='submitted'",
    );
    return { months: periods.map(row => row.month), finance, membership, pendingCount: pending[0]?.count ?? 0,
      basis: "Approved event and other entries, plus confirmed membership payments. No ledger or bank balance is implied." };
  });
}
