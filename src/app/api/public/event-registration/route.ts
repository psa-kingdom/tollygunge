import { operation, OperationError } from "@/lib/operation-api";
import { isSameOrigin } from "@/lib/request-policy";
import { email as normalizeEmail } from "@/domain/member-foundation";
import { uuid } from "@/domain/operations";
import { registerEvent, registrationDetails, registrationRequest } from "@/lib/event-registration";
import { subscribeFromRegistration } from "@/lib/public-newsletter";
import { paymentProofTransaction } from "@/lib/finance-upload";

export async function POST(request: Request) {
  return operation(async () => {
    if (!isSameOrigin(request)) throw new OperationError("Request origin is not allowed.", 403);
    const { input, file, payNow } = await registrationRequest(request);
    const email = normalizeEmail(input.email, true);
    const eventId = uuid(input.eventId);
    const details = registrationDetails(input.details);
    return paymentProofTransaction(file, payNow, async (client, attach) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,7619))", [email]);
      const participant = (await client.query(
        `INSERT INTO tpa.event_participants(email,details) VALUES($1,$2)
         ON CONFLICT(email) DO UPDATE SET email=excluded.email RETURNING id`,
        [email,details],
      )).rows[0];
      const result = await registerEvent(client, { participantId: participant.id, email }, eventId, details, true, payNow ? attach : undefined);
      if (result.created) {
        if (input.announcements === true) await subscribeFromRegistration(client, email);
        await client.query("UPDATE tpa.event_participants SET details=$2,updated_at=now() WHERE id=$1", [participant.id, details]);
      } else if (result.registration.participant_id !== participant.id) {
        // An account-backed booking already holds the seat. Roll back the participant insert.
        throw new OperationError("This email already has a booking for this event.", 409);
      }
      return { saved: true, alreadyRegistered: !result.created, payment_status: result.created ? result.registration.payment_status : undefined };
    });
  });
}
