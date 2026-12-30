import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";

// Integration assertions cover heterogeneous JSON responses from all ledger routes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ResponseData = { [key: string]: any };

/** Invoked only inside the disposable three-database acceptance harness. */
export async function integratedAcceptance({
  request,
  base,
  cookies,
  db,
  financePools,
  users,
  ids,
  voucher,
  pass,
}: {
  request: (
    path: string,
    body?: object,
    actor?: number,
    status?: number,
  ) => Promise<ResponseData>;
  base: string;
  cookies: string[];
  db: Pool;
  financePools: Record<string, { pool: Pool }>;
  users: string[];
  ids: { bank: string; expense: string; income: string };
  voucher: Record<string, unknown>;
  pass: (message: string) => void;
}) {
  const endpoint = (part: string, book = "association") =>
    `/api/staff/ledger/${part}?book=${book}`;
  const pool = financePools.association.pool;
  async function upload(part: string, form: FormData, status = 200, actor = 0) {
    const response = await fetch(base + endpoint(part), {
      method: "POST",
      headers: {
        cookie: "better-auth.session_token=" + cookies[actor],
        origin: base,
      },
      body: form,
    });
    const body = await response.json();
    assert.equal(response.status, status, JSON.stringify(body));
    return body;
  }
  async function post(id: string) {
    let row = (await request(endpoint("vouchers"))).vouchers.find(
      (v: ResponseData) => v.id === id,
    );
    for (const [action, actor] of [
      ["submit", 0],
      ["approve", 1],
      ["post", 1],
    ] as const) {
      row = await request(
        endpoint("vouchers"),
        { action, id, version: row.version },
        actor,
      );
    }
    return row;
  }
  async function periodAction(
    id: string,
    action: string,
    actor = 0,
    status = 200,
  ) {
    const p = (await request(endpoint("periods"))).periods.find(
      (p: ResponseData) => p.id === id,
    );
    return request(
      endpoint("periods"),
      {
        action,
        id,
        version: p.version,
        reason: "Synthetic reviewed period decision",
      },
      actor,
      status,
    );
  }
  const period = await request(endpoint("periods"), {
    action: "create",
    code: "SYNTHETIC-2028",
    startsOn: "2028-01-01",
    endsOn: "2028-12-31",
  });
  await periodAction(period.id, "submit");
  await periodAction(period.id, "approve", 1);
  await request(
    endpoint("periods"),
    {
      action: "create",
      code: "OVERLAP",
      startsOn: "2028-06-01",
      endsOn: "2029-01-01",
    },
    0,
    409,
  );
  const draft = await request(endpoint("vouchers"), {
    action: "save",
    version: 0,
    entryDate: "2028-02-01",
    narration: "Synthetic closing blocker",
    voucher,
  });
  await periodAction(period.id, "close.request", 0, 409);
  await request(
    endpoint("vouchers"),
    {
      action: "withdraw",
      id: draft.id,
      version: 1,
      reason: "Synthetic draft withdrawal",
    },
    1,
    403,
  );
  await request(endpoint("vouchers"), {
    action: "withdraw",
    id: draft.id,
    version: 1,
    reason: "Synthetic draft withdrawal",
  });
  const docBody = {
    action: "document.create",
    kind: "bill",
    documentDate: "2028-02-01",
    dueDate: "2028-02-15",
    partyId: ids.bank,
    narration: "Synthetic source bill <script>alert(1)</script>",
    amountPaise: 10000,
    taxPaise: 0,
    postingRequired: true,
  };
  const doc = await request(endpoint("documents"), docBody);
  await periodAction(period.id, "close.request", 0, 409);
  const form = new FormData();
  form.set("documentId", doc.id);
  form.set("version", "1");
  form.set(
    "file",
    new File(
      [Buffer.from("%PDF-1.4\nSynthetic evidence\n%%EOF")],
      "synthetic.pdf",
      { type: "application/pdf" },
    ),
  );
  const evidence = await upload("documents/evidence", form);
  assert.equal(evidence.version, 2);
  await request(endpoint("documents"), {
    action: "document.submit",
    id: doc.id,
    version: 2,
  });
  await request(
    endpoint("documents"),
    { action: "document.verify", id: doc.id, version: 3 },
    0,
    403,
  );
  await request(
    endpoint("documents"),
    { action: "document.verify", id: doc.id, version: 3 },
    1,
  );
  await request(
    endpoint("documents"),
    { action: "document.approve", id: doc.id, version: 4 },
    1,
    403,
  );
  await request(
    endpoint("documents"),
    { action: "document.approve", id: doc.id, version: 4 },
    4,
  );
  await request(
    endpoint("documents", "study-circle"),
    { action: "document.approve", id: doc.id, version: 4 },
    4,
    404,
  );
  for (const book of ["association", "study-circle"]) {
    const response = await fetch(
      base + `/api/staff/ledger/documents/evidence/${evidence.id}?book=${book}`,
      { headers: { cookie: "better-auth.session_token=" + cookies[0] } },
    );
    assert.equal(response.status, book === "association" ? 200 : 404);
  }
  const linked = await request(endpoint("vouchers"), {
    action: "save",
    version: 0,
    entryDate: "2028-02-01",
    narration: "Synthetic reviewed bill <script>alert(1)</script>",
    voucher: { ...voucher, documentIds: [doc.id] },
  });
  await post(linked.id);
  await request(
    endpoint("vouchers"),
    {
      action: "save",
      version: 0,
      entryDate: "2028-02-01",
      narration: "Synthetic duplicate bill",
      voucher: { ...voucher, documentIds: [doc.id] },
    },
    0,
    409,
  );
  const printed = await fetch(
    base + `/api/staff/ledger/vouchers/${linked.id}/print?book=association`,
    { headers: { cookie: "better-auth.session_token=" + cookies[0] } },
  );
  assert.equal(printed.status, 200);
  const html = await printed.text();
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.match(html, /Rupees One Hundred only/);
  pass(
    "Book-local documents enforce preparer/verifier/third-person approval, evidence isolation, exact voucher linkage, duplicate prevention and escaped printable vouchers",
  );
  const event = randomUUID();
  await db.query(
    "INSERT INTO tpa.events(id,title,description,location,starts_at,ends_at,capacity,updated_by) VALUES($1,'Synthetic bridge event','','',now(),now()+interval '1 hour',10,$2)",
    [event, users[0]],
  );
  async function source(label: string, date = "2028-03-01") {
    const id = randomUUID();
    await db.query(
      "INSERT INTO tpa.finance_entries(id,event_id,kind,source,label,amount_paise,entry_date,status,created_by,reviewed_by) VALUES($1,$2,'receipt','admin',$3,10000,$4,'approved',$5,$6)",
      [id, event, label, date, users[0], users[1]],
    );
    return id;
  }
  const sourceId = await source("Synthetic owned receipt");
  const ownership = await request(endpoint("sources"), {
    action: "propose",
    sourceKind: "finance_entry",
    sourceId,
    postingRequired: true,
    reason: "Synthetic Association ownership",
  });
  await request(
    endpoint("sources"),
    { action: "approve", id: ownership.id, version: 2 },
    0,
    403,
  );
  await request(
    endpoint("sources", "study-circle"),
    { action: "approve", id: ownership.id, version: 2 },
    1,
    404,
  );
  await request(
    endpoint("sources"),
    { action: "approve", id: ownership.id, version: 2 },
    1,
  );
  await periodAction(period.id, "close.request", 0, 409);
  const prepared = await request(endpoint("sources"), {
    action: "prepare",
    id: ownership.id,
    settlementAccountId: ids.bank,
    classificationAccountId: ids.income,
  });
  const retry = await request(endpoint("sources"), {
    action: "prepare",
    id: ownership.id,
    settlementAccountId: ids.bank,
    classificationAccountId: ids.income,
  });
  assert.equal(retry.id, prepared.id);
  assert.equal(
    (
      await pool.query(
        "SELECT count(*)::int n FROM tpa.finance_book_source_receipts WHERE source_id=$1",
        [sourceId],
      )
    ).rows[0].n,
    1,
  );
  await assert.rejects(
    db.query("UPDATE tpa.finance_entries SET amount_paise=20000 WHERE id=$1", [
      sourceId,
    ]),
  );
  await request(
    endpoint("sources"),
    {
      action: "revoke",
      id: ownership.id,
      version: 3,
      reason: "Synthetic forbidden reownership",
    },
    1,
    409,
  );
  await post(prepared.id);
  const referenceSource = await source("Synthetic already in opening");
  const reference = await request(endpoint("sources"), {
    action: "propose",
    sourceKind: "finance_entry",
    sourceId: referenceSource,
    postingRequired: false,
    reason: "Synthetic already included in opening reconciliation",
  });
  await request(
    endpoint("sources"),
    { action: "approve", id: reference.id, version: 2 },
    1,
  );
  const received = await request(endpoint("sources"), {
    action: "prepare",
    id: reference.id,
  });
  assert.equal(received.referenceOnly, true);
  assert.equal(
    (
      await pool.query(
        "SELECT count(*)::int n FROM tpa.finance_book_vouchers WHERE source_receipt_id=$1",
        [received.sourceReceiptId],
      )
    ).rows[0].n,
    0,
  );
  const staleSource = await source("Synthetic stale ownership");
  const stale = await request(endpoint("sources"), {
    action: "propose",
    sourceKind: "finance_entry",
    sourceId: staleSource,
    postingRequired: true,
    reason: "Synthetic stale ownership test",
  });
  await db.query(
    "UPDATE tpa.finance_entries SET version=version+1 WHERE id=$1",
    [staleSource],
  );
  await request(
    endpoint("sources"),
    { action: "approve", id: stale.id, version: 2 },
    1,
    409,
  );
  await request(
    endpoint("sources"),
    {
      action: "reject",
      id: stale.id,
      version: 2,
      reason: "Synthetic source changed",
    },
    1,
  );
    const cancelSource=await source('Synthetic cancelled reservation');
    const cancelOwnership=await request(endpoint('sources'),{action:'propose',sourceKind:'finance_entry',sourceId:cancelSource,postingRequired:true,reason:'Synthetic reservation recovery'});
    await request(endpoint('sources'),{action:'approve',id:cancelOwnership.id,version:2},1);
    await request(endpoint('sources'),{action:'prepare',id:cancelOwnership.id,settlementAccountId:ids.bank,classificationAccountId:ids.bank},0,400);
    const transfer=(await request(endpoint('sources'))).transfers.find((t:ResponseData)=>t.source_id===cancelSource);
    await request(endpoint('sources'),{action:'transfer.cancel',transferId:transfer.id,reason:'Synthetic unused reservation'},0,403);
    await request(endpoint('sources'),{action:'transfer.cancel',transferId:transfer.id,reason:'Synthetic unused reservation'},1);
    await request(endpoint('sources'),{action:'revoke',id:cancelOwnership.id,version:3,reason:'Synthetic ownership correction'},1);
    pass(
      "Reviewed source ownership rejects self/stale/cross-book actions, preserves originals, imports once under retries, recovers unused reservations and keeps reference-only sources outside balances",
  );
  const header =
    "Voucher key,Date,Narration,Purpose,Account code,Debit INR,Credit INR,Line description\n";
  const csv = (
    key: string,
    date = "2028-01-01",
    purpose = "opening",
    credit = "100",
  ) =>
    header +
    `${key},${date},Synthetic imported journal,${purpose},100,100,0,Bank\n${key},${date},Synthetic imported journal,${purpose},400,0,${credit},Income\n`;
  async function preview(content: string) {
    const form = new FormData();
    form.set(
      "file",
      new File([content], "synthetic.csv", { type: "text/csv" }),
    );
    return upload("transaction-imports", form);
  }
  const invalid = await preview(csv("BAD", "2028-01-01", "opening", "99"));
  assert.equal(invalid.valid, false);
  await request(
    endpoint("transaction-imports"),
    { action: "commit", id: invalid.id },
    0,
    409,
  );
  const badDate = await preview(csv("BAD-DATE", "2028-01-02"));
  assert.equal(badDate.valid, false);
  const imported = await preview(csv("OPEN-1"));
  assert.equal(imported.valid, true, JSON.stringify(imported.errors));
  const committed = await request(endpoint("transaction-imports"), {
    action: "commit",
    id: imported.id,
  });
  assert.equal(committed.created, 1);
  assert.equal(
    (
      await request(endpoint("transaction-imports"), {
        action: "commit",
        id: imported.id,
      })
    ).alreadyCommitted,
    true,
  );
  assert.equal((await preview(csv("OPEN-1"))).valid, false);
  await request(endpoint("transaction-imports"), {
    action: "cancel",
    id: imported.id,
    reason: "Synthetic correction withdrawal",
  });
  const corrected = await preview(csv("OPEN-1"));
  assert.equal(corrected.valid, true);
  await request(endpoint("transaction-imports"), {
    action: "commit",
    id: corrected.id,
  });
  const importedVoucher = (
    await pool.query(
      "SELECT voucher_id FROM tpa.finance_book_import_vouchers WHERE batch_id=$1",
      [corrected.id],
    )
  ).rows[0].voucher_id;
  await post(importedVoucher);
  await request(
    endpoint("transaction-imports"),
    { action: "cancel", id: corrected.id, reason: "Synthetic no posted undo" },
    0,
    409,
  );
    const prior=await preview(csv('PRIOR-1','2028-09-01','prior-year'));assert.equal(prior.valid,true);await request(endpoint('transaction-imports'),{action:'commit',id:prior.id});await request(endpoint('transaction-imports'),{action:'cancel',id:prior.id,reason:'Synthetic prior-year draft withdrawal'});
    const workbook=new ExcelJS.Workbook(),sheet=workbook.addWorksheet('Import');sheet.addRow(header.trim().split(','));sheet.addRow(['FORMULA','2028-01-01','Synthetic formula','opening','100',{formula:'100',result:100},'0','Bank']);sheet.addRow(['FORMULA','2028-01-01','Synthetic formula','opening','400','0','100','Income']);
    const formulaForm=new FormData();formulaForm.set('file',new File([new Uint8Array(await workbook.xlsx.writeBuffer())],'formula.xlsx'));const formulaPreview=await upload('transaction-imports',formulaForm);assert.equal(formulaPreview.valid,false);
    pass(
      "Opening/prior-year/journal import validates balance, text amounts, formulas and period dates, commits atomically once, rejects duplicates and supports retained-history withdrawal and corrected retry",
  );
  // Rehearse the other core source adapters without starting an email worker.
  const person = randomUUID(),
    membership = randomUUID(),
    mail = randomUUID(),
    payment = randomUUID();
  await db.query(
    "INSERT INTO tpa.people(id,accepted,draft) VALUES($1,'{}','{}')",
    [person],
  );
  await db.query(
    "INSERT INTO tpa.memberships(id,person_id,membership_number,type,status,source) VALUES($1,$2,'SYNTHETIC-MEMBER',NULL,'active','staff')",
    [membership, person],
  );
  await db.query(
    "INSERT INTO tpa.onboarding_mail(id,dedupe,recipient,kind,payload,status) VALUES($1,$2,'synthetic@example.invalid','synthetic','{}','delivered')",
    [mail, randomUUID()],
  );
  await db.query(
    "INSERT INTO tpa.membership_payments(id,membership_id,amount_paise,paid_on,method,reference,membership_number,membership_type,recipient,mail_id) VALUES($1,$2,10000,'2028-05-01','Cash','SYNTHETIC-MP','SYNTHETIC-MEMBER','Annual','synthetic@example.invalid',$3)",
    [payment, membership, mail],
  );
  const memberOwned = await request(endpoint("sources"), {
    action: "propose",
    sourceKind: "membership_payment",
    sourceId: payment,
    postingRequired: true,
    reason: "Synthetic membership allocation",
  });
  await request(
    endpoint("sources"),
    { action: "approve", id: memberOwned.id, version: 2 },
    1,
  );
  const memberVoucher = await request(endpoint("sources"), {
    action: "prepare",
    id: memberOwned.id,
    settlementAccountId: ids.bank,
    classificationAccountId: ids.income,
  });
  await post(memberVoucher.id);
  const party = (
    await db.query(
      "INSERT INTO tpa.finance_parties(kind,name,created_by) VALUES('supplier','Synthetic original supplier',$1) RETURNING id",
      [users[0]],
    )
  ).rows[0].id;
  const originalDoc = (
    await db.query(
      "INSERT INTO tpa.finance_documents(kind,document_date,party_id,narration,amount_paise,created_by) VALUES('bill','2028-06-01',$1,'Synthetic original supporting bill',10000,$2) RETURNING id",
      [party, users[0]],
    )
  ).rows[0].id;
  const bytes = Buffer.from("%PDF-1.4\nOriginal synthetic evidence\n%%EOF");
  const originalEvidence = (
    await db.query(
      "INSERT INTO tpa.finance_document_evidence(document_id,name,content_type,byte_size,payload,uploaded_by) VALUES($1,'original.pdf','application/pdf',$2,$3,$4) RETURNING id",
      [originalDoc, bytes.length, bytes, users[0]],
    )
  ).rows[0].id;
  await db.query(
    "UPDATE tpa.finance_documents SET status='submitted',submitted_at=now(),version=version+1 WHERE id=$1",
    [originalDoc],
  );
  await db.query(
    "UPDATE tpa.finance_documents SET status='verified',verified_by=$2,verified_at=now(),version=version+1 WHERE id=$1",
    [originalDoc, users[1]],
  );
  await db.query(
    "UPDATE tpa.finance_documents SET status='approved',approved_by=$2,approved_at=now(),version=version+1 WHERE id=$1",
    [originalDoc, users[4]],
  );
  const docOwned = await request(endpoint("sources"), {
    action: "propose",
    sourceKind: "finance_document",
    sourceId: originalDoc,
    postingRequired: true,
    reason: "Synthetic original document ownership",
  });
  await request(
    endpoint("sources"),
    { action: "approve", id: docOwned.id, version: 2 },
    1,
  );
  const importedDoc = await request(endpoint("sources"), {
    action: "prepare",
    id: docOwned.id,
    partyAccountId: ids.bank,
  });
  assert.equal(importedDoc.needsDocumentReview, true);
  for (const [action, version, actor] of [
    ["document.submit", 1, 0],
    ["document.verify", 2, 1],
    ["document.approve", 3, 4],
  ] as const)
    await request(
      endpoint("documents"),
      { action, id: importedDoc.documentId, version },
      actor,
    );
  const copied = (await request(endpoint("documents"))).evidence.find(
    (e: ResponseData) => e.document_id === importedDoc.documentId,
  );
  assert.ok(copied);
  const originalDownload = await fetch(
    base +
      endpoint("sources/evidence") +
      `&receipt=${importedDoc.sourceReceiptId}&file=${originalEvidence}`,
    { headers: { cookie: "better-auth.session_token=" + cookies[0] } },
  );
  assert.equal(originalDownload.status, 200);
  assert.deepEqual(Buffer.from(await originalDownload.arrayBuffer()), bytes);
  const docVoucher = await request(endpoint("sources"), {
    action: "prepare",
    id: docOwned.id,
    partyAccountId: ids.bank,
    settlementAccountId: ids.bank,
    classificationAccountId: ids.expense,
  });
  await post(docVoucher.id);
  const oldPeriod = (
    await db.query(
      "INSERT INTO tpa.accounting_periods(code,starts_on,ends_on) VALUES('SYNTHETIC-OLD','2028-01-01','2028-12-31') RETURNING id",
    )
  ).rows[0].id;
  const oldBank = (
    await db.query(
      "INSERT INTO tpa.ledger_accounts(code,name,class) VALUES('OLD-100','Synthetic old bank','asset') RETURNING id",
    )
  ).rows[0].id;
  const oldIncome = (
    await db.query(
      "INSERT INTO tpa.ledger_accounts(code,name,class) VALUES('OLD-400','Synthetic old income','income') RETURNING id",
    )
  ).rows[0].id;
  const oldJournal = (
    await db.query(
      "INSERT INTO tpa.journal_entries(period_id,entry_date,narration,created_by,updated_by) VALUES($1,'2028-07-01','Synthetic historical journal',$2,$2) RETURNING id",
      [oldPeriod, users[0]],
    )
  ).rows[0].id;
  await db.query(
    "INSERT INTO tpa.journal_lines(journal_id,line_number,account_id,debit_paise,credit_paise) VALUES($1,1,$2,10000,0),($1,2,$3,0,10000)",
    [oldJournal, oldBank, oldIncome],
  );
  await db.query(
    "UPDATE tpa.journal_entries SET status='submitted',submitted_at=now(),version=version+1 WHERE id=$1",
    [oldJournal],
  );
  await db.query(
    "UPDATE tpa.journal_entries SET status='approved',approved_by=$2,approved_at=now(),updated_by=$2,version=version+1 WHERE id=$1",
    [oldJournal, users[1]],
  );
  await db.query(
    "UPDATE tpa.journal_entries SET status='posted',posted_by=$2,posted_at=now(),updated_by=$2,version=version+1 WHERE id=$1",
    [oldJournal, users[1]],
  );
  const oldOwned = await request(endpoint("sources"), {
    action: "propose",
    sourceKind: "legacy_journal",
    sourceId: oldJournal,
    postingRequired: true,
    reason: "Synthetic mapped historical journal",
  });
  await request(
    endpoint("sources"),
    { action: "approve", id: oldOwned.id, version: 2 },
    1,
  );
  await request(
    endpoint("sources"),
    {
      action: "prepare",
      id: oldOwned.id,
      accountMap: { [oldBank]: ids.expense, [oldIncome]: ids.income },
    },
    0,
    400,
  );
  const oldVoucher = await request(endpoint("sources"), {
    action: "prepare",
    id: oldOwned.id,
    accountMap: { [oldBank]: ids.bank, [oldIncome]: ids.income },
  });
  await post(oldVoucher.id);
  pass(
    "Membership payments, original document bytes/re-review and historical journal class mappings transfer to the selected database without changing their original records",
  );
  await periodAction(period.id, "close.request");
  await periodAction(period.id, "close.approve", 0, 403);
  await periodAction(period.id, "close.approve", 1);
  const snapshot = (await request(endpoint("periods"))).periods.find(
    (p: ResponseData) => p.id === period.id,
  ).close_snapshot;
  assert.equal(snapshot.totals.debit_paise, snapshot.totals.credit_paise);
  const report = await request(
    endpoint("reports") + "&from=2028-01-01&to=2028-12-31",
  );
  assert.equal(report.closedPeriod, "SYNTHETIC-2028");
  assert.deepEqual(report.balances, snapshot.balances);
  await request(
    endpoint("vouchers"),
    {
      action: "save",
      version: 0,
      entryDate: "2028-04-01",
      narration: "Synthetic closed period blocked",
      voucher,
    },
    0,
    409,
  );
  await request(
    endpoint("documents"),
    { ...docBody, documentDate: "2028-04-01", dueDate: null },
    0,
    409,
  );
  const closedSource = await source("Synthetic closed ownership", "2028-04-01");
  const closed = await request(endpoint("sources"), {
    action: "propose",
    sourceKind: "finance_entry",
    sourceId: closedSource,
    postingRequired: true,
    reason: "Synthetic closed admission",
  });
  await request(
    endpoint("sources"),
    { action: "approve", id: closed.id, version: 2 },
    1,
    409,
  );
  await request(
    endpoint("sources"),
    {
      action: "reject",
      id: closed.id,
      version: 2,
      reason: "Synthetic closed admission rejected",
    },
    1,
  );
  await periodAction(period.id, "reopen.request");
  await periodAction(period.id, "reopen.approve", 0, 403);
  await periodAction(period.id, "reopen.return", 1);
  assert.deepEqual(
    (await request(endpoint("periods"))).periods.find(
      (p: ResponseData) => p.id === period.id,
    ).close_snapshot,
    snapshot,
  );
  await periodAction(period.id, "reopen.request");
  await periodAction(period.id, "reopen.approve", 1);
  await periodAction(period.id, "close.request");
  await periodAction(period.id, "close.approve", 1);
  pass(
    "Reviewed closing blocks unresolved vouchers/documents/sources, freezes balanced reports, rejects new closed-period activity and independently reopens/recloses with retained history",
  );
}
