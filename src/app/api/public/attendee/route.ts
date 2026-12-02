import { createHmac, randomInt, randomUUID } from "node:crypto";
import { operation, jsonBody, OperationError, transaction } from "@/lib/operation-api";
import { isSameOrigin } from "@/lib/request-policy";
import { currentActor } from "@/lib/actor";
import { getDatabase } from "@/lib/database";
import { sealMail } from "@/lib/onboarding-mail";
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

function digest(secret: string, address: string, code: string) {
  return createHmac("sha256", secret).update(`attendee-lookup:${address}:${code}`).digest("hex");
}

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
    if (input.action === "account") {
      const actor = await currentActor(request.headers);
      if (!actor?.emailVerified || actor.email.toLowerCase() !== address)
        throw new OperationError("Verify your email to load saved details.", 403);
      return details(address);
    }
    const secret = process.env.BETTER_AUTH_SECRET;
    if (!secret || process.env.ONBOARDING_ENABLED !== "true")
      throw new OperationError("Email verification is temporarily unavailable.", 503);
    if (input.action === "request") {
      return transaction(async (client) => {
        await client.query("SELECT pg_advisory_xact_lock(644881914)");
        const { rows: [limits] } = await client.query(
          `SELECT count(*) FILTER (WHERE created_at>now()-interval '1 minute')::int AS recent,
             count(*) FILTER (WHERE recipient=$1)::int AS recipient FROM tpa.onboarding_mail
             WHERE dedupe LIKE 'attendee-code-%' AND created_at>now()-interval '1 hour'`,
          [address],
        );
        if (limits.recent < 30 && limits.recipient < 5 && (await client.query(savedDetails,[address])).rowCount) {
          const code = String(randomInt(1_000_000)).padStart(6,"0");
          const issued = await client.query(
            `INSERT INTO tpa.attendee_lookup_codes(email,digest,expires_at) VALUES($1,$2,now()+interval '10 minutes')
             ON CONFLICT(email) DO UPDATE SET digest=excluded.digest,expires_at=excluded.expires_at,sent_at=now(),attempts=0
             WHERE tpa.attendee_lookup_codes.sent_at<now()-interval '1 minute'`,
            [address, digest(secret,address,code)],
          );
          if (issued.rowCount) await client.query(
            "INSERT INTO tpa.onboarding_mail(id,dedupe,recipient,kind,payload) VALUES($1,$2,$3,'verification',$4)",
            [randomUUID(), "attendee-code-"+randomUUID(), address, sealMail({
              subject: "Your TPA event registration code",
              text: `Your code to load your saved event registration details is ${code}. It expires in 10 minutes. If you didn't request this code, ignore this email.`,
            }, secret)],
          );
        }
        return { sent: true };
      });
    }
    if (input.action !== "verify" || typeof input.code !== "string" || !/^\d{6}$/.test(input.code))
      throw new OperationError("Enter the six-digit code from your email.");
    const { rows: [attempt] } = await getDatabase().query(
      `UPDATE tpa.attendee_lookup_codes SET attempts=attempts+1,
       expires_at=CASE WHEN digest=$2 THEN now() ELSE expires_at END
       WHERE email=$1 AND expires_at>now() AND attempts<5 RETURNING digest=$2 AS matched`,
      [address,digest(secret,address,input.code)],
    );
    if (!attempt?.matched) throw new OperationError("The code is incorrect or expired.", 400);
    return details(address);
  });
}
