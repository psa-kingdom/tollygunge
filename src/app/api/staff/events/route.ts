import { syncOrganiserPayments } from "@/lib/organiser-upi";
import { lockOperationalEvent, editableEvent, freezeEventPayment, snapshotAccounts } from "@/lib/event-operations";

import { randomUUID } from "node:crypto";

import { queueEventUpdate } from "@/lib/event-mail";

import { getDatabase } from "@/lib/database";

import { boundedBody } from "@/domain/request-body";
import { matchesFileSignature } from "@/domain/documents";
import { eventInput, record, uuid, version } from "@/domain/operations";

import {

  operation,

  authorized,

  jsonBody,

  transaction,

  audit,

  OperationError,

} from "@/lib/operation-api";

export const runtime = "nodejs";

export async function GET(request: Request) {

  return operation(async () => {

    await authorized(request, "events:manage");

    const value = new URL(request.url).searchParams.get("id");

    const id = value ? uuid(value) : null;

    return (

      await getDatabase().query(

        "SELECT e.*, EXISTS(SELECT 1 FROM tpa.event_banners b WHERE b.event_id=e.id) AS has_banner, ((SELECT count(*)::int FROM tpa.event_registrations r WHERE r.event_id=e.id AND r.status='registered') + (SELECT count(*)::int FROM tpa.event_participant_overrides o WHERE o.event_key=e.id::text AND o.data->>'source'='imported' AND o.data->>'registrationStatus'='registered')) AS registrations, EXISTS(SELECT 1 FROM tpa.event_registrations r WHERE r.event_id=e.id) AS has_registrations FROM tpa.events e WHERE e.deleted_at IS NULL AND e.historical_finance_date IS NULL AND ($1::uuid IS NULL OR e.id=$1) ORDER BY starts_at DESC LIMIT 200",

        [id],

      )

    ).rows;

  });

}

export async function POST(request: Request) {

  return operation(async () => {

    const actor = await authorized(request, "events:manage", true);
    const contentType = request.headers.get("content-type") ?? "";
    let raw: Record<string, unknown>;
    let banner: { type: string; image: Buffer } | undefined;
    if (contentType.startsWith("multipart/form-data")) {
      const bytes = await boundedBody(request, 2097152 + 350000);
      const form = await new Response(bytes as BodyInit, {
        headers: { "Content-Type": contentType },
      }).formData();
      raw = record(JSON.parse(String(form.get("details"))));
      const file = form.get("banner");
      if (raw.action !== "save" || !(file instanceof File) ||
          !["image/jpeg", "image/png"].includes(file.type) ||
          !file.size || file.size > 2097152)
        throw new OperationError("Choose a JPEG or PNG banner up to 2 MB.");
      const image = Buffer.from(await file.arrayBuffer());
      if (!matchesFileSignature(image, file.type))
        throw new OperationError("The banner file does not match its image format.");
      banner = { type: file.type, image };
    } else {
      raw = record(await jsonBody(request, 350000));
    }

    if (raw.action === "delete") {
      await authorized(request, "events:delete", true);
      const id = uuid(raw.id);
      const expected = version(raw.version);
      return transaction(async (client) => {
        const event = await lockOperationalEvent(client, id);
        if (event.historical_finance_date) throw new OperationError("Event not found.", 404);
        if (event.deleted_at) return { deleted: true };
        if (event.version !== expected)
          throw new OperationError("Event changed. Reload before deleting.", 409);
        // Retain attendance and payment history. Existing booking and publication
        // checks already close access when the event is cancelled.
        await client.query(
          "UPDATE tpa.events SET deleted_at=now(),status='cancelled',booking_closed=true,version=version+1,updated_by=$2 WHERE id=$1",
          [id, actor.id],
        );
        await audit(client, actor.id, "event.delete", id);
        return { deleted: true };
      });
    }

    return transaction(async (client) => {

      let row;

      if (raw.action === "publish" || raw.action === "cancel") {

        const id = uuid(raw.id),

          expected = version(raw.version);

        const prior=await lockOperationalEvent(client,id,expected);
        if (prior.historical_finance_date) throw new OperationError("Event not found.", 404);

        editableEvent(prior);

        const pastPublication = raw.action === "publish" && new Date(prior.starts_at).getTime() <= Date.now();
        if (pastPublication && raw.allowPastEvent !== true)
          throw new OperationError("This is a past event date. Confirm publication as a past event for website history.", 409);

        const result = await client.query(

          "UPDATE tpa.events SET status=$3,version=version+1,updated_by=$4,booking_closed=CASE WHEN $3='published' AND starts_at<=now() THEN true ELSE booking_closed END,reminders=CASE WHEN $3='published' AND starts_at<=now() THEN jsonb_set(reminders,'{enabled}','false'::jsonb) ELSE reminders END WHERE id=$1 AND version=$2 AND status<> 'cancelled' AND ($3='cancelled' OR status='draft') RETURNING *",

          [

            id,

            expected,

            raw.action === "publish" ? "published" : "cancelled",

            actor.id,

          ],

        );

        if (!result.rowCount)

          throw new OperationError(

            "Event changed, cancelled or already published. Reload before continuing.",

            409,

          );

        row = result.rows[0];

        if(raw.action === "publish" && !pastPublication) {

          row=await syncOrganiserPayments(client,{...row,status:"draft"},actor.id);
          if(row.fee_paise>0 && row.payment_account_ids !== null && !row.payment_account_ids.length) throw new OperationError(row.organiser
            ? `Add an active UPI ID for ${row.organiser} in Settings → Collection accounts → UPI IDs before publishing this paid event.`
            : "Select an organiser with an active UPI ID before publishing this paid event.");

          await freezeEventPayment(client,row,actor.id,"Event publication");

          row=(await client.query("SELECT * FROM tpa.events WHERE id=$1",[id])).rows[0];

        }

      } else if (raw.action === "save") {

        const input = (() => { try { return eventInput(raw); } catch(error) { throw new OperationError(error instanceof Error ? error.message : "Check event details."); } })(),

          id = input.id ?? randomUUID();

        const values = [

          id,

          input.title,

          input.description,

          input.location,

          input.startsAt,

          input.endsAt,

          input.capacity,

          actor.id,

          input.registrationStartsAt,

          input.registrationEndsAt,

          input.feePaise,

          input.visibility,

          input.deliveryMode,

        ];

        if (input.id) {

          const prior = (

            await client.query(

              "SELECT * FROM tpa.events WHERE id=$1 AND historical_finance_date IS NULL FOR UPDATE",

              [id],

            )

          ).rows[0];

          if (

            !prior ||

            prior.version !== input.version ||

            prior.status === "cancelled"

          )

            throw new OperationError(

              "Event changed or was cancelled. Reload.",

              409,

            );

          editableEvent(prior);

          const counts = (

            await client.query(

              "SELECT count(*)::int total,count(*) FILTER(WHERE status='registered')::int active FROM tpa.event_registrations WHERE event_id=$1",

              [id],

            )

          ).rows[0];

          if (

            counts.total &&

            (prior.fee_paise !== input.feePaise ||

              prior.visibility !== input.visibility)

          )

            throw new OperationError(

              "Fee and visibility cannot change after registrations exist.",

              409,

            );

          if (input.capacity < counts.active)

            throw new OperationError(

              "Capacity cannot be below existing registrations.",

              409,

            );

        }

        const result = input.id

          ? await client.query(

              "UPDATE tpa.events SET title=$2,description=$3,location=$4,starts_at=$5,ends_at=$6,capacity=$7,updated_by=$8,registration_starts_at=$9,registration_ends_at=$10,fee_paise=$11,registration_base_fee_paise=CASE WHEN fee_paise=$11 THEN registration_base_fee_paise ELSE NULL END,registration_gst_basis_points=CASE WHEN fee_paise=$11 THEN registration_gst_basis_points ELSE NULL END,visibility=$12,delivery_mode=$13,schedule_revision=schedule_revision+CASE WHEN starts_at IS DISTINCT FROM $5::timestamptz OR ends_at IS DISTINCT FROM $6::timestamptz OR title IS DISTINCT FROM $2 OR location IS DISTINCT FROM $4 THEN 1 ELSE 0 END,version=version+1 WHERE id=$1 AND version=$14 AND status<>'cancelled' RETURNING *",

              [...values, input.version],

            )

          : await client.query(

              "INSERT INTO tpa.events(id,title,description,location,starts_at,ends_at,capacity,updated_by,registration_starts_at,registration_ends_at,fee_paise,visibility,delivery_mode) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *",

              values,

            );

        if (!result.rowCount)

          throw new OperationError("Only the latest draft can be edited.", 409);

        row = (await client.query(

          `UPDATE tpa.events SET speakers=coalesce($2::jsonb,speakers),

            schedule_revision=schedule_revision+CASE WHEN reminders IS DISTINCT FROM coalesce($3::jsonb,reminders) THEN 1 ELSE 0 END,

            reminders=coalesce($3::jsonb,reminders), organiser=coalesce($4::text,organiser), registration_note=coalesce($5::text,registration_note), cpe_hours=coalesce($6::text,cpe_hours),
            registration_base_fee_paise=CASE WHEN $7::int IS NULL THEN registration_base_fee_paise WHEN $7>0 THEN $8::int ELSE NULL END,
            registration_gst_basis_points=CASE WHEN $7::int IS NULL THEN registration_gst_basis_points WHEN $7>0 THEN $7 ELSE NULL END WHERE id=$1 RETURNING *`,

          [id, input.speakers === undefined ? null : JSON.stringify(input.speakers), input.reminders === undefined ? null : JSON.stringify(input.reminders), input.organiser ?? null, input.registrationNote ?? null, input.cpeHours ?? null, input.gstBasisPoints ?? null, input.baseFeePaise],

        )).rows[0];

      } else throw new OperationError("Invalid event action.");

      if (

        raw.action === "cancel" ||

        (raw.action === "save" && row.status === "published")

      )

        await queueEventUpdate(client, row);

      if (raw.action === "cancel") {

        const changed = (

          await client.query(

            "UPDATE tpa.event_registrations SET status='cancelled',payment_status=CASE WHEN payment_status IN ('paid','refunded','not_required') THEN payment_status ELSE 'cancelled' END,version=version+1 WHERE event_id=$1 AND status='registered' RETURNING id",

            [row.id],

          )

        ).rows;

        for (const r of changed)

          await audit(client, actor.id, "registration.event_cancelled", r.id);

      }

      if(raw.action==='save' && raw.paymentAccountIds!==undefined) {
        if(!Array.isArray(raw.paymentAccountIds) || raw.paymentAccountIds.length>10) throw new OperationError('Choose up to ten accounts.');
        const ids=[...new Set(raw.paymentAccountIds.map(uuid))];
        if(row.status==='draft') {
          await snapshotAccounts(client,ids);
          row=(await client.query('UPDATE tpa.events SET payment_account_ids=$2 WHERE id=$1 RETURNING *',[row.id,ids])).rows[0];
        } else if(JSON.stringify([...ids].sort())!==JSON.stringify([...(row.payment_account_ids??[])].sort())) throw new OperationError('Use the audited event payment configuration action to change published instructions.',409);
      }
      if(raw.action==="save") row=await syncOrganiserPayments(client,row,actor.id);
      if(raw.action==="save" && !raw.id) {
        if(raw.showHomepageRibbon!==undefined && typeof raw.showHomepageRibbon!=="boolean")throw new OperationError("Choose homepage ribbon visibility.");
        await client.query("INSERT INTO tpa.homepage_event_ribbons(event_id,enabled,updated_by) VALUES($1,$2,$3)",[row.id,raw.showHomepageRibbon===true,actor.id]);
      }
      if (banner) {
        await client.query(
          "INSERT INTO tpa.event_banners(event_id,content_type,image) VALUES($1,$2,$3) ON CONFLICT(event_id) DO UPDATE SET content_type=excluded.content_type,image=excluded.image",
          [row.id, banner.type, banner.image],
        );
      } else if (raw.action === "save" && raw.removeBanner === true) {
        await client.query("DELETE FROM tpa.event_banners WHERE event_id=$1", [row.id]);
      }
      await audit(client, actor.id, `event.${String(raw.action)}`, row.id);

      return row;

    });

  });

}
