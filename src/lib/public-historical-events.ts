import "server-only";
import { getDatabase } from "./database";
export type PublicHistoricalEvent = { date: string; title: string; description: string; location: string; speakers: string; photoAssetId?: string };
// Deliberately read only event metadata, never the private attendance workbook.
export async function publicHistoricalEvents(month = ""): Promise<PublicHistoricalEvent[]> {
  if (!process.env.DATABASE_URL) return [];
  const db = getDatabase();
  if (!(await db.query("SELECT to_regclass('tpa.historical_event_details') AS relation")).rows[0].relation) return [];
  return (await db.query<PublicHistoricalEvent>(`SELECT h.source_date::text AS date,h.title,h.description,h.location,h.speakers,
  (SELECT a.id FROM tpa.events e JOIN tpa.event_assets a ON a.event_id=e.id
   WHERE e.historical_finance_date=h.source_date AND e.deleted_at IS NULL AND e.visibility='public'
     AND a.type='photos' AND a.status='published' AND a.eligibility='public' AND a.content_type IN ('image/jpeg','image/png')
   ORDER BY a.uploaded_at DESC,a.id LIMIT 1) AS "photoAssetId"
  FROM tpa.historical_event_details h WHERE h.deleted_at IS NULL AND h.source_date<=(now() AT TIME ZONE 'Asia/Kolkata')::date
    AND ($1::text='' OR to_char(h.source_date,'YYYY-MM')=$1) ORDER BY h.source_date DESC`, [month])).rows;
}
