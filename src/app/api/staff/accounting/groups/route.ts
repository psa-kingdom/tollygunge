import { text, uuid, version } from "@/domain/operations";
import { authorized, operation, jsonBody, transaction, audit, OperationError } from "@/lib/operation-api";

export async function GET(request: Request) {
  return operation(async () => {
    await authorized(request, "accounting:read");
    return transaction(async client => ({ groups: (await client.query("SELECT * FROM tpa.ledger_groups ORDER BY class,name,id")).rows,
      profiles: (await client.query("SELECT * FROM tpa.ledger_account_profiles ORDER BY account_id")).rows }));
  });
}
export async function POST(request: Request) {
  return operation(async () => {
    const actor = await authorized(request, "accounting:configure", true);
    const body = await jsonBody(request) as Record<string, unknown>;
    return transaction(async client => {
      await client.query("SELECT pg_advisory_xact_lock(894212039)");
      if (body.action === "profile.save") {
        const id = uuid(body.accountId), expected = version(body.version ?? 0), groupId = body.groupId ? uuid(body.groupId) : null;
        const current = (await client.query("SELECT * FROM tpa.ledger_account_profiles WHERE account_id=$1 FOR UPDATE", [id])).rows[0];
        if ((current?.version ?? 0) !== expected) throw new OperationError("Account classification changed. Reload before saving.", 409);
        const purpose = text(body.purpose ?? "", "Purpose", 160);
        const account = (await client.query("SELECT class FROM tpa.ledger_accounts WHERE id=$1", [id])).rows[0];
        if (!account) throw new OperationError("Ledger account not found.", 404);
        if (groupId && !(await client.query("SELECT id FROM tpa.ledger_groups WHERE id=$1 AND active AND class=$2", [groupId, account.class])).rowCount) throw new OperationError("Choose an active group matching the account class.");
        if (current) await client.query("UPDATE tpa.ledger_account_profiles SET group_id=$2,purpose=$3,version=version+1,updated_by=$4 WHERE account_id=$1", [id, groupId, purpose, actor.id]);
        else await client.query("INSERT INTO tpa.ledger_account_profiles(account_id,group_id,purpose,updated_by) VALUES($1,$2,$3,$4)", [id, groupId, purpose, actor.id]);
        await audit(client, actor.id, "accounting.account_classified", id);
        return { saved: true };
      }
      if (body.action !== "group.save") throw new OperationError("Choose a group or account-classification action.");
      const name = text(body.name, "Group name", 120, 1), description = text(body.description ?? "", "Group description", 500), parent = body.parentId ? uuid(body.parentId) : null;
      if (body.id) {
        const id = uuid(body.id), expected = version(body.version), current = (await client.query("SELECT * FROM tpa.ledger_groups WHERE id=$1 FOR UPDATE", [id])).rows[0];
        if (!current || current.version !== expected) throw new OperationError("Group changed. Reload before saving.", 409);
        if (parent && !(await client.query("SELECT id FROM tpa.ledger_groups WHERE id=$1 AND active AND class=$2", [parent, current.class])).rowCount) throw new OperationError("Choose an active parent of the same account class.");
        if (parent && (await client.query("WITH RECURSIVE parents AS (SELECT id,parent_id FROM tpa.ledger_groups WHERE id=$1 UNION SELECT g.id,g.parent_id FROM tpa.ledger_groups g JOIN parents p ON g.id=p.parent_id) SELECT id FROM parents WHERE id=$2", [parent, id])).rowCount) throw new OperationError("A group cannot contain itself or one of its ancestors.");
        if (body.active === false && (await client.query("SELECT 1 FROM tpa.ledger_account_profiles WHERE group_id=$1 UNION SELECT 1 FROM tpa.ledger_groups WHERE parent_id=$1 AND active LIMIT 1", [id])).rowCount) throw new OperationError("Reassign linked accounts and active child groups before archiving.");
        if (typeof body.active !== "boolean") throw new OperationError("Choose the group status.");
        await client.query("UPDATE tpa.ledger_groups SET name=$2,description=$3,parent_id=$4,active=$5,version=version+1,updated_by=$6 WHERE id=$1", [id, name, description, parent, body.active, actor.id]);
        await audit(client, actor.id, "accounting.group_updated", id);
        return { id };
      }
      if (!["asset", "liability", "fund", "income", "expense"].includes(String(body.class))) throw new OperationError("Choose an existing accounting class.");
      if (parent && !(await client.query("SELECT id FROM tpa.ledger_groups WHERE id=$1 AND active AND class=$2", [parent, body.class])).rowCount) throw new OperationError("Choose an active parent of the same account class.");
      const id = (await client.query("INSERT INTO tpa.ledger_groups(name,class,description,parent_id,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$5) RETURNING id", [name, body.class, description, parent, actor.id])).rows[0].id;
      await audit(client, actor.id, "accounting.group_created", id);
      return { id };
    });
  });
}
