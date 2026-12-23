import { authorized, operation } from "@/lib/operation-api";
import { getDatabase } from "@/lib/database";
import type { Speaker } from "@/domain/event-flow";

// Existing saved event records are the shared speaker library. Selecting a
// speaker copies a snapshot; later edits never alter past events or their photos.
export async function GET(request: Request) {
  return operation(async () => {
    await authorized(request, "events:manage");
    const rows = (await getDatabase().query("SELECT speakers FROM tpa.events WHERE deleted_at IS NULL ORDER BY created_at DESC,id")).rows;
    const speakers = new Map<string, Speaker>();
    for (const row of rows) for (const speaker of (row.speakers ?? []) as Speaker[]) {
      const key = speaker.name.trim().toLowerCase();
      if (key && !speakers.has(key)) speakers.set(key, speaker);
    }
    return { speakers: [...speakers.values()].sort((a, b) => a.name.localeCompare(b.name)) };
  });
}
