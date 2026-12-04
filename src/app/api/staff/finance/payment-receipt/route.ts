import { randomUUID } from "node:crypto";
import { jsPDF } from "jspdf";
import { hasPermission } from "@/domain/access";
import { uuid } from "@/domain/operations";
import { audit, authorized, operation, OperationError, transaction } from "@/lib/operation-api";
import { getDatabase } from "@/lib/database";
import { sealMail } from "@/lib/onboarding-mail";

async function paidReceipt(request: Request, write = false) {
  const actor = await authorized(request, undefined, write);
  if (!hasPermission(actor.roles, "finance:read") && !hasPermission(actor.roles, "events:manage"))
    throw new OperationError("You cannot access event receipts.", 403);
  const query = new URL(request.url).searchParams;
  const registration = query.get("registration");
  const id = uuid(registration ?? query.get("entry"));
  const result = await getDatabase().query(registration ? `
    SELECT coalesce(f.id,r.id) AS id,e.id AS event_id,e.title,r.id AS registration_id,r.user_id,contact.name,contact.email,
      coalesce(f.amount_paise,r.fee_paise) AS amount,f.method,f.reference,
      coalesce(f.payment_at,f.reviewed_at) AS paid_at,f.entry_date
    FROM tpa.event_registrations r JOIN tpa.events e ON e.id=r.event_id
    JOIN tpa.event_registration_contacts contact ON contact.registration_id=r.id
    LEFT JOIN LATERAL (SELECT * FROM tpa.finance_entries WHERE registration_id=r.id AND kind='receipt'
      AND status='approved' ORDER BY reviewed_at DESC NULLS LAST,created_at DESC LIMIT 1) f ON true
    WHERE r.id=$1 AND r.payment_status='paid' AND r.fee_paise>0 AND e.deleted_at IS NULL` : `
    SELECT f.id,e.id AS event_id,e.title,NULL AS registration_id,NULL AS user_id,
      f.manual_participant_name AS name,f.participant_email AS email,f.amount_paise AS amount,
      f.method,f.reference,coalesce(f.payment_at,f.reviewed_at) AS paid_at,f.entry_date
    FROM tpa.finance_entries f JOIN tpa.events e ON e.id=f.event_id
    WHERE f.id=$1 AND f.kind='receipt' AND f.status='approved' AND f.registration_id IS NULL
      AND f.manual_participant_name IS NOT NULL AND f.amount_paise>0 AND e.deleted_at IS NULL`, [id]);
  const row = result.rows[0];
  if (!row) throw new OperationError("No confirmed payment was found for this receipt.", 404);
  const filename = `tpa-receipt-${row.id}.pdf`;
  const pdf = new jsPDF();
  pdf.setFontSize(12);
  pdf.text("Tollygunge Professional Association", 18, 23);
  pdf.setFontSize(23);
  pdf.text("Payment receipt", 18, 40);
  pdf.setFontSize(11);
  let y = 55;
  const add = (label: string, value: string) => {
    const lines = pdf.splitTextToSize(value, 120);
    pdf.text(label, 18, y);
    pdf.text(lines, 69, y);
    y += Math.max(12, lines.length * 5 + 5);
  };
  add("Receipt number", row.id);
  add("Event", row.title);
  add("Participant", row.name);
  if (row.email) add("Email", row.email);
  add("Amount paid", "INR " + (Number(row.amount) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  if (row.method) add("Collection mode", row.method);
  if (row.reference) add("Payment reference", row.reference);
  if (row.entry_date) add("Receipt date", new Date(row.entry_date).toISOString().slice(0, 10));
  if (row.paid_at) add("Recorded payment time", new Date(row.paid_at).toLocaleString("en-IN", {timeZone:"Asia/Kolkata"}) + " IST");
  return { actor, row, filename, bytes: new Uint8Array(pdf.output("arraybuffer")) };
}

export async function GET(request: Request) {
  let response: Response | undefined;
  const result = await operation(async () => {
    const { bytes, filename } = await paidReceipt(request);
    const disposition = new URL(request.url).searchParams.has("download") ? "attachment" : "inline";
    response = new Response(bytes as BodyInit, { headers: {
      "Content-Type": "application/pdf", "Content-Disposition": `${disposition}; filename="${filename}"`,
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    } });
    return null;
  });
  return response ?? result;
}

export async function POST(request: Request) {
  return operation(async () => {
    const { actor, row, filename, bytes } = await paidReceipt(request, true);
    if (!row.email) throw new OperationError("This payment has no associated email address.");
    return transaction(async client => {
      const inserted = await client.query(
        `INSERT INTO tpa.onboarding_mail(id,dedupe,user_id,recipient,kind,payload,event_id,registration_id)
         VALUES($1,$2,$3,$4,'event_update',$5,$6,$7) ON CONFLICT(dedupe) DO NOTHING`,
        [randomUUID(), `payment-receipt-${row.id}-${Math.floor(Date.now()/300000)}`, row.user_id, row.email,
          sealMail({subject:"Your TPA event payment receipt",text:`Attached is the payment receipt for ${row.title}.`,
            attachments:[{filename,content:Buffer.from(bytes).toString("base64")}] }),row.event_id,row.registration_id],
      );
      if (inserted.rowCount) await audit(client,actor.id,"finance.receipt_emailed",row.id);
      return { queued: Boolean(inserted.rowCount) };
    });
  });
}
