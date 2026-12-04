import { getDatabase } from "@/lib/database";
import { authorized, operation, OperationError } from "@/lib/operation-api";
import { uuid } from "@/domain/operations";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  let download: Response | undefined;
  const result = await operation(async () => {
    await authorized(request, "finance:read");
    const { rows: [file] } = await getDatabase().query(
      "SELECT name,content_type,payload FROM tpa.finance_line_files WHERE id=$1", [uuid((await params).id)],
    );
    if (!file) throw new OperationError("Attachment not found.", 404);
    download = new Response(new Uint8Array(file.payload), { headers: {
      "Content-Type": file.content_type,
      "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(file.name),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    } });
    return null;
  });
  return download ?? result;
}
