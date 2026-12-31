import "server-only";
import { currentActor } from "./actor";
import { hasPermission, type Permission } from "@/domain/access";
import { boundedBody } from "@/domain/request-body";
import { isSameOrigin } from "./request-policy";
import { getDatabase } from "./database";
import type { PoolClient } from "pg";
import { MemberValidationError } from "@/domain/member-foundation";
import {OperationError} from './operation-error';
export {OperationError} from './operation-error';
export {audit} from './operation-audit';
export async function authorized(
  request: Request,
  permission?: Permission,
  write = false,
) {
  const actor = await currentActor(request.headers);
  if (!actor) throw new OperationError("Sign in to continue.", 401);
  if (permission && !hasPermission(actor.roles, permission))
    throw new OperationError("Access denied.", 403);
  if (write && !isSameOrigin(request))
    throw new OperationError("Request origin is not allowed.", 403);
  if(write&&process.env.FINANCE_DATABASES_REQUIRED==='true'){
    const path=new URL(request.url).pathname;
    if(path.startsWith('/api/staff/accounting')||path==='/api/staff/finance/setup'||path.startsWith('/api/staff/finance/documents'))
      throw new OperationError('Enter Finance, choose the Association or Study Circle, and use its dedicated ledger workspace.',410);
  }
  return actor;
}
export async function jsonBody(request: Request, limit = 96000) {
  try {
    return JSON.parse(
      new TextDecoder().decode(await boundedBody(request, limit)),
    );
  } catch {
    throw new OperationError("Invalid or oversized request.");
  }
}
export async function transaction<T>(work: (client: PoolClient) => Promise<T>) {
  const client = await getDatabase().connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
export async function operation(work: () => Promise<unknown>) {
  try {
    return Response.json(await work(), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof MemberValidationError)
      return Response.json({ error: error.message, code: error.code, fieldErrors: error.fieldErrors }, { status: 400, headers: { "Cache-Control": "private, no-store" } });
    if (error instanceof OperationError)
      return Response.json(
        { error: error.message, ...(error.code ? { code: error.code } : {}), ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}) },
        {
          status: error.status,
          headers: { "Cache-Control": "private, no-store" },
        },
      );
    // Validation messages are safe; database/provider diagnostics are never exposed.
    const code =
      typeof error === "object" && error && "code" in error
        ? error.code
        : undefined;
    if (code === "23505")
      return Response.json(
        { error: "This record already exists.", code: "duplicate_conflict" },
        { status: 409 },
      );
    return Response.json(
      {
        error: code
          ? "Unable to save. Please try again."
          : "Check the submitted details.",
      },
      { status: code ? 503 : 400 },
    );
  }
}
