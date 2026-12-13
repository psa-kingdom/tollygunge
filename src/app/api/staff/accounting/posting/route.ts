import { hasPermission } from "@/domain/access";
import { uuid, text } from "@/domain/operations";
import { authorized, operation, jsonBody, transaction, OperationError, audit } from "@/lib/operation-api";
import type { PoolClient } from "pg";

type Setup = {section:string;version:number;status:string;approved_payload:Record<string,unknown>|null};
type Control = {state:"disabled"|"pending"|"enabled";setup_versions:Record<string,number>;prepared_by:string|null;approved_by:string|null;version:number};

async function reviewedSetup(client:PoolClient){
  const rows=(await client.query<Setup>(`SELECT section,version,status,approved_payload FROM tpa.finance_setup_sections
    ORDER BY section FOR SHARE`)).rows;
  const versions=Object.fromEntries(rows.filter(row=>row.status==="approved"&&row.approved_payload)
    .map(row=>[row.section,row.version]));
  return {rows,versions,ready:rows.length===12&&Object.keys(versions).length===12};
}
function sameVersions(left:Record<string,number>,right:Record<string,number>){
  return JSON.stringify(Object.entries(left).sort())===JSON.stringify(Object.entries(right).sort());
}
function paise(value:string|number){const amount=Number(value);if(!Number.isSafeInteger(amount)||amount<1||amount>9_000_000_000_000)
  throw new OperationError("Source amount cannot be posted.");return amount;}

export async function GET(request:Request){
  return operation(async()=>{
    const actor=await authorized(request,"accounting:read");
    return transaction(async client=>{
      await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      const setup=(await client.query<Setup>("SELECT section,version,status,approved_payload FROM tpa.finance_setup_sections ORDER BY section")).rows;
      const control=(await client.query<Control>("SELECT state,setup_versions,prepared_by,approved_by,version FROM tpa.finance_posting_control WHERE singleton=true")).rows[0];
      const versions=Object.fromEntries(setup.filter(row=>row.status==="approved"&&row.approved_payload).map(row=>[row.section,row.version]));
      const finance=await client.query(`SELECT f.id,'finance_entry' AS source_kind,f.kind,f.entry_date::text AS source_date,
        f.label,f.amount_paise::text,f.event_id FROM tpa.finance_entries f
        WHERE f.status='approved' AND f.source<>'legacy' AND f.amount_paise>0
          AND NOT EXISTS(SELECT 1 FROM tpa.journal_entries j WHERE j.source_kind='finance_entry'
            AND j.source_id=f.id AND j.status<>'rejected')
        ORDER BY f.entry_date DESC,f.id LIMIT 100`);
      const membership=await client.query(`SELECT m.id,'membership_payment' AS source_kind,'receipt' AS kind,
        m.paid_on::text AS source_date,m.membership_number AS label,m.amount_paise::text,NULL::uuid AS event_id
        FROM tpa.membership_payments m WHERE NOT EXISTS(SELECT 1 FROM tpa.journal_entries j
          WHERE j.source_kind='membership_payment' AND j.source_id=m.id AND j.status<>'rejected')
        ORDER BY m.paid_on DESC,m.id LIMIT 100`);
      return {control,readiness:{approved:Object.keys(versions).length,required:12,
        ready:Object.keys(versions).length===12,active:control.state==="enabled"&&sameVersions(control.setup_versions,versions)},
        sources:[...finance.rows,...membership.rows].sort((a,b)=>String(b.source_date).localeCompare(String(a.source_date))).slice(0,150),
        actorId:actor.id,permissions:{configure:hasPermission(actor.roles,"accounting:configure"),
          review:hasPermission(actor.roles,"accounting:review"),prepare:hasPermission(actor.roles,"accounting:prepare")}};
    });
  });
}

export async function POST(request:Request){
  return operation(async()=>{
    const actor=await authorized(request,"accounting:read",true);
    const body=await jsonBody(request) as Record<string,unknown>;
    const action=body.action;
    if(!["activation.request","activation.approve","activation.disable","source.prepare"].includes(String(action)))
      throw new OperationError("Choose a posting action.");
    const permission=action==="activation.request"?"accounting:configure":action==="activation.approve"?"accounting:review":
      action==="source.prepare"?"accounting:prepare":null;
    if(permission&&!hasPermission(actor.roles,permission))throw new OperationError("Access denied.",403);
    if(action==="activation.disable"&&!hasPermission(actor.roles,"accounting:configure")&&!hasPermission(actor.roles,"accounting:review"))
      throw new OperationError("Access denied.",403);
    return transaction(async client=>{
      const control=(await client.query<Control>(`SELECT state,setup_versions,prepared_by,approved_by,version
        FROM tpa.finance_posting_control WHERE singleton=true FOR UPDATE`)).rows[0];
      if(!control)throw new OperationError("Posting control unavailable.",503);
      if(action!=="source.prepare"&&(!Number.isSafeInteger(body.version)||body.version!==control.version))
        throw new OperationError("Posting control changed. Refresh and try again.",409);
      if(action==="activation.disable"){
        if(control.state==="disabled")throw new OperationError("Posting is already disabled.",409);
        const note=text(body.note,"Disable reason",1000,3);
        await client.query(`UPDATE tpa.finance_posting_control SET state='disabled',updated_at=now(),version=version+1
          WHERE singleton=true`);
        await client.query(`INSERT INTO tpa.finance_posting_control_history(action,actor_id,setup_versions,note)
          VALUES('disabled',$1,$2,$3)`,[actor.id,JSON.stringify(control.setup_versions),note]);
        await audit(client,actor.id,"accounting.source_posting_disabled","finance");
        return {state:"disabled",version:control.version+1};
      }
      const setup=await reviewedSetup(client);
      if(action==="activation.request"){
        if(control.state!=="disabled")throw new OperationError("Disable the current posting control before requesting activation.",409);
        if(!setup.ready)throw new OperationError("Review all twelve finance setup sections before requesting activation.",409);
        await client.query(`UPDATE tpa.finance_posting_control SET state='pending',setup_versions=$1,
          prepared_by=$2,prepared_at=now(),approved_by=NULL,approved_at=NULL,updated_at=now(),version=version+1
          WHERE singleton=true`,[JSON.stringify(setup.versions),actor.id]);
        await client.query(`INSERT INTO tpa.finance_posting_control_history(action,actor_id,setup_versions)
          VALUES('requested',$1,$2)`,[actor.id,JSON.stringify(setup.versions)]);
        await audit(client,actor.id,"accounting.source_posting_requested","finance");
        return {state:"pending",version:control.version+1};
      }
      if(action==="activation.approve"){
        if(control.state!=="pending"||control.prepared_by===actor.id)
          throw new OperationError("An independent reviewer must approve a pending activation.",403);
        if(!setup.ready||!sameVersions(control.setup_versions,setup.versions))
          throw new OperationError("Finance setup changed. Disable and request activation again.",409);
        await client.query(`UPDATE tpa.finance_posting_control SET state='enabled',approved_by=$1,
          approved_at=now(),updated_at=now(),version=version+1 WHERE singleton=true`,[actor.id]);
        await client.query(`INSERT INTO tpa.finance_posting_control_history(action,actor_id,setup_versions)
          VALUES('enabled',$1,$2)`,[actor.id,JSON.stringify(setup.versions)]);
        await audit(client,actor.id,"accounting.source_posting_enabled","finance");
        return {state:"enabled",version:control.version+1};
      }
      if(control.state!=="enabled"||!setup.ready||!sameVersions(control.setup_versions,setup.versions))
        throw new OperationError("Source posting is locked until reviewed setup is activated.",409);
      const sourceKind=body.sourceKind;
      if(sourceKind!=="finance_entry"&&sourceKind!=="membership_payment")throw new OperationError("Choose an eligible source.");
      const sourceId=uuid(body.sourceId),periodId=uuid(body.periodId);
      if((await client.query("SELECT 1 FROM tpa.journal_entries WHERE source_kind=$1 AND source_id=$2 AND status<>'rejected'",[sourceKind,sourceId])).rowCount)
        throw new OperationError("This source already has an active or posted journal.",409);
      const map=setup.rows.find(row=>row.section==="mapping")?.approved_payload;
      if(!map)throw new OperationError("Approved account mapping is unavailable.",409);
      let sourceDate:string,amount:number,narration:string,kind:string,eventId:string|null;
      if(sourceKind==="finance_entry"){
        const result=await client.query<{entry_date:string;amount_paise:string;label:string;kind:string;event_id:string|null;status:string;source:string;lines:unknown}>(
          "SELECT entry_date::text,amount_paise::text,label,kind,event_id,status,source,lines FROM tpa.finance_entries WHERE id=$1 FOR SHARE",[sourceId]);
        const row=result.rows[0];
        if(!row||row.status!=="approved"||row.source==="legacy")throw new OperationError("Choose an approved nonlegacy finance entry.",409);
        sourceDate=row.entry_date;amount=paise(row.amount_paise);kind=row.kind;eventId=row.event_id;
        narration=`${row.kind}: ${row.label}`.slice(0,1000);
        if(["income","expenses"].includes(kind)&&Array.isArray(row.lines)&&row.lines.length){
          const total=row.lines.reduce<bigint>((sum,raw)=>sum+BigInt((raw as {amountPaise:number}).amountPaise),BigInt(0));
          if(total!==BigInt(amount))throw new OperationError("Source line totals do not match the approved amount.",409);
        }
      }else{
        const result=await client.query<{paid_on:string;amount_paise:number;membership_number:string}>(
          "SELECT paid_on::text,amount_paise,membership_number FROM tpa.membership_payments WHERE id=$1 FOR SHARE",[sourceId]);
        const row=result.rows[0];if(!row)throw new OperationError("Membership payment not found.",404);
        sourceDate=row.paid_on;amount=paise(row.amount_paise);kind="receipt";eventId=null;
        narration=`Membership receipt: ${row.membership_number}`.slice(0,1000);
      }
      const period=await client.query("SELECT 1 FROM tpa.accounting_periods WHERE id=$1 AND status='open' AND $2::date BETWEEN starts_on AND ends_on FOR SHARE",[periodId,sourceDate]);
      if(!period.rowCount)throw new OperationError("Choose an open period containing the source date.");
      const mappingKey=sourceKind==="membership_payment"?"membershipIncome":kind==="expenses"?"expense":kind==="refund"?"refund":
        eventId?"eventIncome":"otherIncome";
      const settlement=uuid(map.settlement),counter=uuid(map[mappingKey]);
      const expected=kind==="expenses"?"expense":"income";
      const accounts=await client.query<{id:string;class:string;active:boolean}>("SELECT id,class,active FROM tpa.ledger_accounts WHERE id=ANY($1::uuid[]) FOR SHARE",[[settlement,counter]]);
      const found=new Map(accounts.rows.map(row=>[row.id,row]));
      if(!found.get(settlement)?.active||found.get(settlement)?.class!=="asset"||!found.get(counter)?.active||found.get(counter)?.class!==expected)
        throw new OperationError("Approved mapping must use active settlement and counter accounts.",409);
      const outgoing=["expenses","refund"].includes(kind);
      const attempts=await client.query<{count:string}>("SELECT count(*)::text AS count FROM tpa.journal_entries WHERE source_kind=$1 AND source_id=$2",[sourceKind,sourceId]);
      const key=`${sourceKind}:${sourceId}:attempt:${Number(attempts.rows[0].count)+1}`;
      const created=await client.query<{id:string}>(`INSERT INTO tpa.journal_entries
        (period_id,entry_date,narration,source_kind,source_id,posting_key,created_by,updated_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$7) RETURNING id`,
        [periodId,sourceDate,narration,sourceKind,sourceId,key,actor.id]);
      const journalId=created.rows[0].id;
      await client.query(`INSERT INTO tpa.journal_lines(journal_id,line_number,account_id,debit_paise,credit_paise,memo)
        VALUES($1,1,$2,$3,$4,'Source settlement'),($1,2,$5,$6,$7,'Source classification')`,
        [journalId,settlement,outgoing?0:amount,outgoing?amount:0,counter,outgoing?amount:0,outgoing?0:amount]);
      await audit(client,actor.id,"accounting.source_journal_prepared",journalId);
      return {id:journalId,status:"draft",sourceKind,sourceId};
    });
  });
}
