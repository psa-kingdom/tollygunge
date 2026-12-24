import { getDatabase } from "@/lib/database";
import { uuid } from "@/domain/operations";
import { operation, OperationError } from "@/lib/operation-api";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return operation(async () => {
    const { id } = await params;
    const { rows: [event] } = await getDatabase().query(
      `SELECT id,title,description,location,starts_at,ends_at,organiser,cpe_hours,speakers,
       fee_paise,status,booking_closed,completed_at,archived_at,registration_starts_at,registration_ends_at,
       EXISTS(SELECT 1 FROM tpa.event_banners b WHERE b.event_id=e.id) AS has_banner
       FROM tpa.events e WHERE id=$1 AND status='published' AND visibility='public' AND deleted_at IS NULL`,
      [uuid(id)],
    );
    if (!event) throw new OperationError("Event not found.", 404);
    const resources=(await getDatabase().query("SELECT id,title,description,type,content_type FROM tpa.event_assets WHERE event_id=$1 AND status='published' AND eligibility='public' ORDER BY uploaded_at DESC,id",[event.id])).rows;
    return {...event,resources};
  });
}
