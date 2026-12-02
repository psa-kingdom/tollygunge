import { operation, jsonBody, OperationError } from "@/lib/operation-api";
import { isSameOrigin } from "@/lib/request-policy";
import { currentActor } from "@/lib/actor";
import { getDatabase } from "@/lib/database";
import { email } from "@/domain/member-foundation";
import { record } from "@/domain/operations";
import { registrationFields } from "@/domain/event-registration-fields";

const savedDetails = `SELECT details FROM (
  SELECT p.details,p.updated_at AS saved_at FROM tpa.event_participants p WHERE p.email=$1
  UNION ALL
  SELECT r.registration_details,r.registered_at FROM tpa.event_registrations r
  JOIN public."user" u ON u.id=r.user_id
  WHERE lower(btrim(u.email))=$1 AND r.registration_details IS NOT NULL
) saved ORDER BY saved_at DESC LIMIT 1`;

async function details(address: string) {
  const { rows: [attendee] } = await getDatabase().query(savedDetails, [address]);
  return attendee
    ? { found: true, details: Object.fromEntries(registrationFields.map(
        field => [field.name, String(attendee.details[field.name] ?? "")],
      )) }
    : { found: false, details: {} };
}

export async function POST(request: Request) {
  return operation(async () => {
    if (!isSameOrigin(request)) throw new OperationError("Request origin is not allowed.", 403);
    const input = record(await jsonBody(request, 1024));
    const address = email(input.email, true);
    const actor = await currentActor(request.headers);
    if (!actor?.emailVerified || actor.email.toLowerCase() !== address)
      throw new OperationError("Sign in with a verified email to load saved details.", 403);
    return details(address);
  });
}
