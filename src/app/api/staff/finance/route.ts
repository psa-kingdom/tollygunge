import { createHash, randomUUID } from "node:crypto";
import { boundedBody } from "@/domain/request-body";
import { matchesFileSignature, validateDocument } from "@/domain/documents";
import { importCells } from "@/domain/onboarding-import";
import { financeToday } from "@/domain/finance";
import { text } from "@/domain/operations";
import {
  authorized,
  operation,
  jsonBody,
  transaction,
  OperationError,
} from "@/lib/operation-api";
import { createReceipt, financeMutation, financeRead, financeWriter } from "@/lib/finance";
import { ensureHistoricalFinanceEvent, historicalFinanceDate, historicalFinanceEvents } from "@/lib/finance-events";
import { uuid } from "@/domain/operations";
import { canWriteFinance, financeReviewScope } from "@/domain/access";
export async function GET(r: Request) {
  return operation(async () => {
    const actor = await authorized(r, "finance:read");
    return {
      ...(await financeRead(new URL(r.url).searchParams)),
      actorId: actor.id,
      reviewer: financeReviewScope(actor.roles) !== "member",
      reviewScope: financeReviewScope(actor.roles),
      canWriteExpenses: canWriteFinance(actor.roles, true),
      canEditSubmittedSheets: actor.roles.includes("administrator"),
    };
  });
}
export async function POST(r: Request) {
  return operation(async () => {
    const actor = await authorized(r, "finance:read", true);
    const multipart = r.headers.get("content-type")?.startsWith("multipart/form-data");
    const form = multipart ? await new Response(await boundedBody(r, 15 * 1024 * 1024) as BodyInit,
      { headers: { "Content-Type": r.headers.get("content-type")! } }).formData() : null;
    const i = form ? JSON.parse(String(form.get("details"))) as Record<string, unknown> : await jsonBody(r);
    if (i.action === "category.add") {
      if (!canWriteFinance(actor.roles, true)) throw new OperationError("You cannot manage finance categories.", 403);
      if (i.kind !== "income" && i.kind !== "expenses") throw new OperationError("Choose a category type.");
      const name = text(i.name, "Category name", 160, 1);
      return transaction(async client => {
        await client.query("INSERT INTO tpa.finance_categories(kind,name) VALUES($1,$2) ON CONFLICT DO NOTHING", [i.kind, name]);
        return { saved: true };
      });
    }
    const id = i.eventId == null ? null : uuid(i.eventId);
    const date = id ? historicalFinanceDate(id) : "";
    const historical = date ? (await historicalFinanceEvents(date)).find(event => event.id === id) : undefined;
    if (date && !historical) throw new OperationError("Historical event not found.", 404);

    return transaction(async (client) => {
      if (historical && !["approve", "return"].includes(i.action)) {
        financeWriter(actor, i.action);
        await ensureHistoricalFinanceEvent(client, actor.id, historical);
      }
      if (i.action === "participant.import") {
        financeWriter(actor);
        if (!id) throw new OperationError("Choose an event.");
        const file = form?.get("file");
        if (!(file instanceof File) || file.size > 5242880) throw new OperationError("Choose an Excel or CSV file up to 5 MB.");
        const cells = await importCells(new Uint8Array(await file.arrayBuffer()), file.name);
        const headers = cells[0]?.map(value => value.trim().toLowerCase()) ?? [];
        const columns = ["participant name", "email", "amount", "collection mode"];
        if (cells.length < 2 || cells.length > 1001 || columns.some(column => !headers.includes(column)))
          throw new OperationError("Include Participant name, Email, Amount, and Collection mode. Payment timestamp is optional.");
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,9171))", [id]);
        let imported = 0;
        for (const [index, row] of cells.slice(1).entries()) {
          const field = (name: string) => row[headers.indexOf(name)]?.trim() ?? "";
          try {
            const name = field("participant name");
            const email = field("email").toLowerCase();
            if (!email) throw new OperationError("Enter the participant email.");
            const amount = field("amount").replaceAll(",", "");
            if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) throw new OperationError("Enter the amount in rupees.");
            const timestamp = field("payment timestamp");
            const paymentAt = timestamp && !/[Zz]$|[+-]\d{2}:?\d{2}$/.test(timestamp)
              ? timestamp.replace(" ", "T") + (timestamp.length === 10 ? "T00:00:00" : "") + "+05:30" : timestamp;
            const paymentDate = paymentAt ? new Date(paymentAt) : null;
            if (paymentDate && !Number.isFinite(paymentDate.getTime())) throw new OperationError("Use an ISO payment timestamp such as 2026-12-04T14:30:00+05:30.");
            const key = createHash("sha256").update(JSON.stringify([id,email,amount,field("collection mode"),paymentAt])).digest("hex");
            const entryId = `${key.slice(0,8)}-${key.slice(8,12)}-4${key.slice(13,16)}-a${key.slice(17,20)}-${key.slice(20,32)}`;
            if ((await client.query("SELECT 1 FROM tpa.finance_entries WHERE id=$1", [entryId])).rowCount) continue;
            const amountPaise = Math.round(Number(amount) * 100);
            const matches = (await client.query(`
              SELECT r.id,r.payment_status FROM tpa.event_registrations r
              JOIN tpa.event_registration_contacts contact ON contact.registration_id=r.id
              WHERE r.event_id=$1 AND lower(contact.email)=$2 AND r.status='registered' AND r.fee_paise=$3
              ORDER BY r.id LIMIT 2`, [id,email,amountPaise])).rows;
            if (matches.some(registration => registration.payment_status === "paid")) continue;
            if (matches.length > 1) throw new OperationError("Multiple registrations match this email and fee.");
            const registrationId = matches[0]?.id;
            if (registrationId && (await client.query(
              "SELECT 1 FROM tpa.finance_entries WHERE registration_id=$1 AND kind='receipt' AND status IN ('draft','submitted','approved')",
              [registrationId],
            )).rowCount) continue;
            await createReceipt(client, actor, { eventId: id, id: entryId, participantName: name, participantEmail: email,
              registrationId, reference: "Spreadsheet payment", note: "Imported participant income.",
              amountPaise, method: field("collection mode"), paymentAt,
              date: paymentDate ? paymentDate.toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"}) : financeToday() });
            imported++;
          } catch (error) {
            throw new OperationError(`Row ${cells.sourceRows?.[index + 1] ?? index + 2}: ${(error as Error).message}`);
          }
        }
        return { imported };
      }
      const files: { id: string; name: string; contentType: string; bytes: Buffer }[] = [];
      if (Array.isArray(i.lines)) {
        const isSheet = ["sheet.add","sheet.save","income.add","income.save"].includes(String(i.action));
        if (!isSheet) throw new OperationError("Attachments belong to income or expense lines.");
        for (const [index, line] of i.lines.entries()) {
          const file = form?.get("file-" + index);
          if (!(file instanceof File) || !file.size) {
            if (line.attachmentId) {
              const allowed = await client.query(`SELECT 1 FROM tpa.finance_entries e
                WHERE e.event_id IS NOT DISTINCT FROM $2 AND (e.id=$3 OR e.id=$4)
                  AND EXISTS (SELECT 1 FROM tpa.finance_line_files a WHERE a.id=$1)
                  AND EXISTS (SELECT 1 FROM jsonb_array_elements(e.lines) line WHERE line->>'attachmentId'=$1::text)`,
                [uuid(line.attachmentId),id,i.existingId ?? null,i.replacesId ?? null]);
              if (!allowed.rowCount) throw new OperationError("Choose an attachment from this sheet.");
            }
            continue;
          }
          validateDocument("supporting", file.type, file.size);
          const bytes = Buffer.from(await file.arrayBuffer());
          if (!matchesFileSignature(bytes,file.type)) throw new OperationError(`Line ${index+1}: file signature does not match its type.`);
          const fileId = randomUUID();
          files.push({id:fileId,name:text(file.name,"Filename",240,1),contentType:file.type,bytes});
          line.attachmentId = fileId;
        }
      }
      const result = await financeMutation(client, actor, i);
      if (files.length && "id" in result) for (const file of files) {
        await client.query("INSERT INTO tpa.finance_line_files(id,entry_id,name,content_type,payload) VALUES($1,$2,$3,$4,$5)",
          [file.id,result.id,file.name,file.contentType,file.bytes]);
      }
      return result;
    });
  });
}
