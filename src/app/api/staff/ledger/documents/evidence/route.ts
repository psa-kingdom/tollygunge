import { ledgerContext } from "@/lib/ledger-book-api";
import { hasPermission } from "@/domain/access";
import { ledgerTransaction as transaction } from "@/lib/finance-database";
import { boundedBody } from "@/domain/request-body";
import {
  matchesFileSignature,
  validateDocument,
  MAX_DOCUMENT_BYTES,
} from "@/domain/documents";
import { text, uuid } from "@/domain/operations";
import { operation, OperationError, audit } from "@/lib/operation-api";

export async function POST(request: Request) {
  return operation(async () => {
    const { actor, book } = await ledgerContext(request, true);
    if (!hasPermission(actor.roles, "finance_documents:prepare"))
      throw new OperationError("Access denied.", 403);
    const contentType = request.headers.get("content-type") || "";
    if (!contentType.startsWith("multipart/form-data"))
      throw new OperationError("Choose a document file.");
    const bytes = await boundedBody(request, MAX_DOCUMENT_BYTES + 65536);
    const form = await new Response(bytes as BodyInit, {
      headers: { "Content-Type": contentType },
    }).formData();
    const file = form.get("file");
    if (!(file instanceof File))
      throw new OperationError("Choose a PDF, JPEG or PNG file.");
    try {
      validateDocument("supporting", file.type, file.size);
    } catch (error) {
      throw new OperationError((error as Error).message);
    }
    const payload = Buffer.from(await file.arrayBuffer());
    if (!matchesFileSignature(payload, file.type))
      throw new OperationError("File signature does not match its type.");
    const id = uuid(form.get("documentId"));
    const version = Number(form.get("version"));
    if (!Number.isSafeInteger(version) || version < 1)
      throw new OperationError(
        "Refresh the document before attaching evidence.",
      );
    const name = text(file.name, "File name", 240, 1);
    return transaction(book, async (client) => {
      const found = await client.query<{
        status: string;
        created_by: string;
        version: number;
      }>(
        "SELECT status,created_by,version FROM tpa.finance_book_documents WHERE id=$1 FOR UPDATE",
        [id],
      );
      const doc = found.rows[0];
      if (!doc) throw new OperationError("Document not found.", 404);
      if (doc.version !== version)
        throw new OperationError(
          "Document changed. Refresh and try again.",
          409,
        );
      if (
        doc.created_by !== actor.id ||
        !["draft", "returned"].includes(doc.status)
      )
        throw new OperationError(
          "Only the creator can attach evidence before submission.",
          403,
        );
      const added = await client.query<{ id: string }>(
        `INSERT INTO tpa.finance_book_document_evidence
        (document_id,name,content_type,byte_size,payload,uploaded_by,book_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [id, name, file.type, file.size, payload, actor.id, book],
      );
      await client.query(
        "UPDATE tpa.finance_book_documents SET updated_at=now(),version=version+1 WHERE id=$1",
        [id],
      );
      await client.query(
        `INSERT INTO tpa.finance_book_document_history(document_id,from_status,to_status,actor_id,note,book_id)
        VALUES($1,$2,$2,$3,'Evidence attached',$4)`,
        [id, doc.status, actor.id, book],
      );
      await audit(client, actor.id, "finance.document_evidence_added", id);
      return { id: added.rows[0].id, documentId: id, version: version + 1 };
    });
  });
}
