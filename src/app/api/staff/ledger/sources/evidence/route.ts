import { ledgerContext } from "@/lib/ledger-book-api";
import { financeDatabase } from "@/lib/finance-database";
import { operation, transaction, OperationError } from "@/lib/operation-api";
import { privateDocumentDownload } from "@/lib/private-storage";
import { uuid } from "@/domain/operations";
export async function GET(request: Request) {
  let download: Response | undefined;
  const result = await operation(async () => {
    const { book } = await ledgerContext(request),
      q = new URL(request.url).searchParams;
    const id = uuid(q.get("receipt")),
      fileId = uuid(q.get("file"));
    const receipt = (
      await (
        await financeDatabase(book)
      ).query(
        "SELECT source_kind,source_id,snapshot FROM tpa.finance_book_source_receipts WHERE book_id=$1 AND id=$2",
        [book, id],
      )
    ).rows[0];
    if (
      !receipt ||
      !Array.isArray(receipt.snapshot.evidence) ||
      !receipt.snapshot.evidence.some(
        (file: { id: string }) => file.id === fileId,
      )
    )
      throw new OperationError(
        "Source evidence not found in these books.",
        404,
      );
    const file = await transaction(async (db) => {
      const assigned = (
        await db.query(
          "SELECT 1 FROM tpa.finance_source_transfers WHERE id=$1 AND book_id=$2 AND cancelled_at IS NULL",
          [id, book],
        )
      ).rowCount;
      if (!assigned)
        throw new OperationError("Source ownership is unavailable.", 404);
      if (receipt.source_kind === "finance_document")
        return (
          await db.query(
            "SELECT name,content_type,payload FROM tpa.finance_document_evidence WHERE id=$1 AND document_id=$2",
            [fileId, receipt.source_id],
          )
        ).rows[0];
      if (receipt.source_kind === "finance_entry")
        return (
          await db.query(
            "SELECT id FROM tpa.finance_proofs WHERE id=$1 AND entry_id=$2",
            [fileId, receipt.source_id],
          )
        ).rows[0];
      return null;
    });
    if (!file) throw new OperationError("Evidence not found.", 404);
    if (file.payload)
      download = new Response(new Uint8Array(file.payload), {
        headers: {
          "Content-Type": file.content_type,
          "Content-Disposition":
            "attachment; filename*=UTF-8''" + encodeURIComponent(file.name),
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    else
      download = new Response(null, {
        status: 302,
        headers: {
          Location: await privateDocumentDownload(fileId),
          "Cache-Control": "private, no-store",
        },
      });
    return null;
  });
  return download ?? result;
}
