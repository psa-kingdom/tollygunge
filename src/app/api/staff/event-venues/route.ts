import { text } from "@/domain/operations";
import { getDatabase } from "@/lib/database";
import { authorized, jsonBody, operation } from "@/lib/operation-api";

export async function GET(request: Request) {
  return operation(async () => {
    await authorized(request, "events:manage");
    const result = await getDatabase().query<{ name: string }>(
      "SELECT name FROM tpa.event_venues ORDER BY lower(name),name",
    );
    return result.rows.map(row => row.name);
  });
}

export async function POST(request: Request) {
  return operation(async () => {
    await authorized(request, "events:manage", true);
    const body = await jsonBody(request, 1024);
    const name = text(body.name, "Venue or meeting link", 200, 1);
    await getDatabase().query("INSERT INTO tpa.event_venues(name) VALUES($1) ON CONFLICT DO NOTHING", [name]);
    return { saved: true };
  });
}
