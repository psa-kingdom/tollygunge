import { ledgerContext } from "@/lib/ledger-book-api";
import { financeDatabase } from "@/lib/finance-database";
import { operation, OperationError } from "@/lib/operation-api";
import { uuid } from "@/domain/operations";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  let download: Response | undefined;
  const response = await operation(async () => {
    const { book } = await ledgerContext(request);
    const file = (
      await (
        await financeDatabase(book)
      ).query(
        "SELECT name,content_type,payload FROM tpa.finance_book_document_evidence WHERE book_id=$1 AND id=$2",
        [book, uuid((await params).id)],
      )
    ).rows[0];
    if (!file)
      throw new OperationError("Evidence not found in these books.", 404);
    download = new Response(new Uint8Array(file.payload), {
      headers: {
        "Content-Type": file.content_type,
        "Content-Disposition":
          "attachment; filename*=UTF-8''" + encodeURIComponent(file.name),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
    return null;
  });
  return download ?? response;
}
