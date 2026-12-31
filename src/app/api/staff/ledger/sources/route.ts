import {
  hasPermission,
  canReviewFinanceEntry,
  financeReviewScope,
} from "@/domain/access";
import { uuid, text } from "@/domain/operations";
import { ledgerContext, ledgerInput } from "@/lib/ledger-book-api";
import { ledgerTransaction } from "@/lib/finance-database";
import {
  sourceKinds,
  sourceCandidates,
  sourceSnapshot,
  sameSource,
  withFinanceBridge,
  type SourceKind,
  type SourceSnapshot,
} from "@/lib/finance-source-bridge";
import {
  operation,
  transaction,
  jsonBody,
  OperationError,
} from "@/lib/operation-api";
import { financeMutation } from "@/lib/finance";
import { createSourceVoucher } from "@/lib/book-voucher";
export async function GET(request: Request) {
  return operation(async () => {
    const { actor, book } = await ledgerContext(request);
    const params = new URL(request.url).searchParams;
    const eventId = params.get("event") || "",
      sourceId = params.get("source") || "";
    if (eventId) ledgerInput(() => uuid(eventId));
    if (sourceId) ledgerInput(() => uuid(sourceId));
    const prepare =
      hasPermission(actor.roles, "accounting:prepare") ||
      hasPermission(actor.roles, "accounting:configure");
    const core = await transaction(async (db) => {
      const candidates = await sourceCandidates(db, {
        book,
        eventId,
        sourceId,
      });
      const requests = (
        await db.query(
          "SELECT * FROM tpa.finance_ownership_requests WHERE book_id=$1 AND ($2='' OR source_snapshot->>'eventId'=$2) AND ($3='' OR source_id=nullif($3,'')::uuid) ORDER BY created_at DESC LIMIT 500",
          [book, eventId, sourceId],
        )
      ).rows;
      const transfers = (
        await db.query(
          "SELECT id,ownership_id,source_kind,source_id,created_at,received_at,cancelled_at FROM tpa.finance_source_transfers WHERE book_id=$1 AND ($2='' OR source_id=nullif($2,'')::uuid) AND ($3='' OR ownership_id IN (SELECT id FROM tpa.finance_ownership_requests WHERE source_snapshot->>'eventId'=$3 AND book_id=$1)) ORDER BY created_at DESC LIMIT 500",
          [book, sourceId, eventId],
        )
      ).rows;
      return {
        candidates: candidates.map((row) => ({
          ...row,
          canReview:
            row.source_kind === "finance_entry" &&
            row.status === "submitted" &&
            canReviewFinanceEntry(financeReviewScope(actor.roles), row),
        })),
        requests,
        transfers,
        history: (
          await db.query(
            "SELECT h.* FROM tpa.finance_ownership_history h JOIN tpa.finance_ownership_requests r ON r.id=h.request_id WHERE r.book_id=$1 ORDER BY h.recorded_at DESC LIMIT 1000",
            [book],
          )
        ).rows,
      };
    });
    const local = await ledgerTransaction(book, async (db) => ({
      receipts: (
        await db.query(
          "SELECT id,ownership_id,source_kind,source_id,source_date::text,amount_paise::text,posting_required FROM tpa.finance_book_source_receipts WHERE book_id=$1",
          [book],
        )
      ).rows,
      vouchers: (
        await db.query(
          "SELECT id,source_receipt_id,status,number FROM tpa.finance_book_vouchers WHERE book_id=$1 AND source_receipt_id IS NOT NULL ORDER BY created_at DESC",
          [book],
        )
      ).rows,
      documents: (
        await db.query(
          "SELECT id,source_receipt_id,status FROM tpa.finance_book_documents WHERE book_id=$1 AND source_receipt_id IS NOT NULL",
          [book],
        )
      ).rows,
    }));
    return {
      book,
      ...core,
      ...local,
      actorId: actor.id,
      permissions: {
        prepare,
        review: hasPermission(actor.roles, "accounting:review"),
      },
    };
  });
}
export async function POST(request: Request) {
  return operation(async () => {
    const { actor, book } = await ledgerContext(request, true),
      body = (await jsonBody(request)) as Record<string, unknown>,
      action = String(body.action);
    const prepare =
      hasPermission(actor.roles, "accounting:prepare") ||
      hasPermission(actor.roles, "accounting:configure");
    const reason = text(body.reason ?? "", "Ownership / source reason", 1000);
    if (["source.approve", "source.return"].includes(action)) {
      const kind = String(body.sourceKind);
      if (kind !== "finance_entry")
        throw new OperationError("Use the source document review flow.");
      return withFinanceBridge(book, async (db) => {
        const current = await sourceSnapshot(
          db,
          "finance_entry",
          uuid(body.sourceId),
        );
        if (
          (
            await db.query(
              "SELECT 1 FROM tpa.finance_ownership_requests WHERE source_kind='finance_entry' AND source_id=$1 AND status IN ('approved','submitted') AND book_id<>$2",
              [current.id, book],
            )
          ).rowCount
        )
          throw new OperationError(
            "This source belongs to another organisation.",
            404,
          );
        return financeMutation(db, actor, {
          action: action === "source.approve" ? "approve" : "return",
          id: current.id,
          eventId: current.eventId,
          version: body.version,
          reason,
        });
      });
    }
    if (
      ![
        "propose",
        "submit",
        "approve",
        "return",
        "reject",
        "revoke",
        "prepare",
        "transfer.cancel",
      ].includes(action)
    )
      throw new OperationError("Choose an ownership or import action.");
    if (
      ["propose", "submit", "prepare"].includes(action)
        ? !prepare
        : !hasPermission(actor.roles, "accounting:review")
    )
      throw new OperationError("Access denied.", 403);
    if (
      ["propose", "return", "reject", "revoke"].includes(action) &&
      reason.trim().length < 3
    )
      throw new OperationError("Record the reason for the ownership decision.");
    if (action === "transfer.cancel")
      return withFinanceBridge(book, async (core) => {
        if (
          !hasPermission(actor.roles, "accounting:review") ||
          reason.length < 3
        )
          throw new OperationError(
            "An independent reviewer and a cancellation reason are required.",
            403,
          );
        const t = (
          await core.query(
            "SELECT t.*,r.created_by AS proposed_by FROM tpa.finance_source_transfers t JOIN tpa.finance_ownership_requests r ON r.id=t.ownership_id WHERE t.book_id=$1 AND t.id=$2 FOR UPDATE OF t",
            [book, uuid(body.transferId)],
          )
        ).rows[0];
        if (!t || t.cancelled_at || t.received_at)
          throw new OperationError(
            "Choose an unreceived active transfer.",
            409,
          );
        if (t.proposed_by === actor.id || t.created_by === actor.id)
          throw new OperationError(
            "A different reviewer must cancel an unreceived transfer.",
            403,
          );
        const received = await ledgerTransaction(
          book,
          async (db) =>
            (
              await db.query(
                "SELECT 1 FROM tpa.finance_book_source_receipts WHERE book_id=$1 AND id=$2",
                [book, t.id],
              )
            ).rowCount,
        );
        if (received)
          throw new OperationError(
            "The finance database has already received this transfer; retry acknowledgement or correct it in the ledger.",
            409,
          );
        await core.query(
          "UPDATE tpa.finance_source_transfers SET cancelled_at=now(),cancelled_by=$3,cancel_reason=$4 WHERE book_id=$1 AND id=$2",
          [book, t.id, actor.id, reason],
        );
        return { id: t.id, cancelled: true };
      });
    if (action !== "prepare")
      return withFinanceBridge(book, async (core) => {
        let row;
        if (action === "propose") {
          const kind = String(body.sourceKind) as SourceKind;
          if (!sourceKinds.includes(kind))
            throw new OperationError("Choose a valid source.");
          const snapshot = await sourceSnapshot(
            core,
            kind,
            uuid(body.sourceId),
          );
          if (!["approved", "posted"].includes(snapshot.status))
            throw new OperationError(
              "Complete the operational source approval before proposing ownership.",
              409,
            );
          if (
            !Number.isSafeInteger(Number(snapshot.amountPaise)) ||
            Number(snapshot.amountPaise) <= 0
          )
            throw new OperationError(
              "Only positive, balanced sources can enter a ledger.",
            );
          if (typeof body.postingRequired !== "boolean")
            throw new OperationError(
              "Choose whether this source needs posting or is reference-only.",
            );
          row = (
            await core.query(
              "INSERT INTO tpa.finance_ownership_requests(book_id,source_kind,source_id,source_snapshot,posting_required,created_by,reason) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",
              [
                book,
                kind,
                snapshot.id,
                snapshot,
                body.postingRequired,
                actor.id,
                reason,
              ],
            )
          ).rows[0];
          await core.query(
            "INSERT INTO tpa.finance_ownership_history(request_id,version,action,actor_id,reason) VALUES($1,1,'proposed',$2,$3)",
            [row.id, actor.id, reason],
          );
          row = (
            await core.query(
              "UPDATE tpa.finance_ownership_requests SET status='submitted',version=2 WHERE id=$1 RETURNING *",
              [row.id],
            )
          ).rows[0];
        } else {
          row = (
            await core.query(
              "SELECT * FROM tpa.finance_ownership_requests WHERE book_id=$1 AND id=$2 FOR UPDATE",
              [book, uuid(body.id)],
            )
          ).rows[0];
          if (!row)
            throw new OperationError(
              "Ownership request not found in these books.",
              404,
            );
          if (row.version !== body.version)
            throw new OperationError(
              "Ownership decision changed. Reload first.",
              409,
            );
          if (
            action === "submit"
              ? row.created_by !== actor.id ||
                !["draft", "returned"].includes(row.status)
              : row.created_by === actor.id ||
                row.status !== (action === "revoke" ? "approved" : "submitted")
          )
            throw new OperationError(
              "Use the independent ownership review workflow.",
              403,
            );
          if (["submit", "approve"].includes(action)) {
            const current = await sourceSnapshot(
              core,
              row.source_kind,
              row.source_id,
            );
            if (!sameSource(current, row.source_snapshot))
              throw new OperationError(
                "The source changed after this proposal. Return or revoke it, then prepare a new ownership decision.",
                409,
              );
            if (action === "approve" && row.posting_required) {
              const blocked = await ledgerTransaction(
                book,
                async (db) =>
                  (
                    await db.query(
                      "SELECT status FROM tpa.finance_book_periods WHERE book_id=$1 AND starts_on<=$2::date AND ends_on>=$2::date AND status IN ('close_requested','closed','reopen_requested')",
                      [book, current.date],
                    )
                  ).rows[0],
              );
              if (blocked)
                throw new OperationError(
                  "Reopen the source period before admitting another posting-required source.",
                  409,
                );
            }
          }
          const status = {
            submit: "submitted",
            approve: "approved",
            return: "returned",
            reject: "rejected",
            revoke: "revoked",
          }[action];
          if (
            action === "revoke" &&
            (
              await core.query(
                "SELECT 1 FROM tpa.finance_source_transfers WHERE ownership_id=$1 AND cancelled_at IS NULL",
                [row.id],
              )
            ).rowCount
          )
            throw new OperationError(
              "Transferred ownership is fixed. Use a reviewed ledger correction.",
              409,
            );
          row = (
            await core.query(
              "UPDATE tpa.finance_ownership_requests SET status=$3,version=version+1,reviewed_by=$4,reviewed_at=now() WHERE book_id=$1 AND id=$2 RETURNING *",
              [book, row.id, status, action === "submit" ? null : actor.id],
            )
          ).rows[0];
        }
        await core.query(
          "INSERT INTO tpa.finance_ownership_history(request_id,version,action,actor_id,reason) VALUES($1,$2,$3,$4,$5)",
          [
            row.id,
            row.version,
            action === "propose" ? "submitted" : action,
            actor.id,
            reason,
          ],
        );
        return { id: row.id, status: row.status, version: row.version };
      });
    // Reserve an immutable, globally unique transfer before writing to either finance DB.
    // A retry reuses the reservation and its finance receipt; it cannot duplicate a posting.
    const ticket = await withFinanceBridge(book, async (core) => {
      const row = (
        await core.query(
          "SELECT * FROM tpa.finance_ownership_requests WHERE book_id=$1 AND id=$2 AND status='approved' FOR UPDATE",
          [book, uuid(body.id)],
        )
      ).rows[0];
      if (!row)
        throw new OperationError(
          "Approve source ownership in these books first.",
          404,
        );
      const existing = (
        await core.query(
          "SELECT * FROM tpa.finance_source_transfers WHERE ownership_id=$1 AND cancelled_at IS NULL",
          [row.id],
        )
      ).rows[0];
      if (existing)
        return { ...existing, posting_required: row.posting_required };
      const current = await sourceSnapshot(
        core,
        row.source_kind,
        row.source_id,
      );
      if (!sameSource(current, row.source_snapshot))
        throw new OperationError(
          "The approved source changed. Review its ownership again.",
          409,
        );
      if (
        row.source_kind !== "legacy_journal" &&
        (
          await core.query(
            "SELECT 1 FROM tpa.journal_entries WHERE source_kind=$1 AND source_id=$2 AND status NOT IN ('rejected')",
            [row.source_kind, row.source_id],
          )
        ).rowCount
      )
        throw new OperationError(
          "This source already has an existing journal. Assign and import that journal instead to preserve its classification.",
          409,
        );
      return {
        ...(
          await core.query(
            "INSERT INTO tpa.finance_source_transfers(ownership_id,book_id,source_kind,source_id,snapshot,economic_key,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",
            [
              row.id,
              book,
              row.source_kind,
              row.source_id,
              current,
              current.economicKey,
              actor.id,
            ],
          )
        ).rows[0],
        posting_required: row.posting_required,
      };
    });
    const snapshot = ticket.snapshot as SourceSnapshot;
    const evidence =
      ticket.source_kind === "finance_document"
        ? await transaction(
            async (core) =>
              (
                await core.query(
                  "SELECT name,content_type,byte_size,payload FROM tpa.finance_document_evidence WHERE document_id=$1 ORDER BY id",
                  [ticket.source_id],
                )
              ).rows,
          )
        : [];
    const result = await withFinanceBridge(book, async (core) => {
      const active = (
        await core.query(
          "SELECT 1 FROM tpa.finance_source_transfers WHERE id=$1 AND cancelled_at IS NULL FOR UPDATE",
          [ticket.id],
        )
      ).rowCount;
      if (!active)
        throw new OperationError(
          "The transfer was cancelled. Review ownership before importing again.",
          409,
        );
      const received = await ledgerTransaction(book, async (db) => {
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          "finance-ledger:" + book,
        ]);
        await db.query(
          "INSERT INTO tpa.finance_book_source_receipts(id,book_id,ownership_id,source_kind,source_id,source_date,amount_paise,snapshot,posting_required,imported_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(id) DO NOTHING",
          [
            ticket.id,
            book,
            ticket.ownership_id,
            ticket.source_kind,
            ticket.source_id,
            snapshot.date,
            snapshot.amountPaise,
            snapshot,
            ticket.posting_required,
            actor.id,
          ],
        );
        let documentId: string | undefined;
        if (ticket.source_kind === "finance_document") {
          let doc = (
            await db.query(
              "SELECT id,status FROM tpa.finance_book_documents WHERE book_id=$1 AND source_receipt_id=$2",
              [book, ticket.id],
            )
          ).rows[0];
          if (!doc) {
            const partyId =
              snapshot.kind === "contra"
                ? null
                : ledgerInput(() => uuid(body.partyAccountId));
            const party = partyId
              ? (
                  await db.query(
                    "SELECT id,code,name,class,details FROM tpa.finance_book_accounts WHERE book_id=$1 AND id=$2 AND status='approved' AND active AND class IN ('asset','liability')",
                    [book, partyId],
                  )
                ).rows[0]
              : {};
            if (partyId && !party)
              throw new OperationError(
                "Map the document to a reviewed counterparty account.",
              );
            doc = (
              await db.query(
                "INSERT INTO tpa.finance_book_documents(book_id,kind,document_date,due_date,party_id,party_snapshot,reference,narration,amount_paise,tax_paise,payment_method,cost_centre,created_by,source_receipt_id,posting_required) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id,status",
                [
                  book,
                  snapshot.kind,
                  snapshot.date,
                  snapshot.data.due_date,
                  partyId,
                  party,
                  snapshot.data.reference ?? "",
                  snapshot.label,
                  snapshot.amountPaise,
                  snapshot.data.tax_paise ?? 0,
                  snapshot.data.payment_method,
                  snapshot.data.cost_centre,
                  actor.id,
                  ticket.id,
                  ticket.posting_required,
                ],
              )
            ).rows[0];
            await db.query(
              "INSERT INTO tpa.finance_book_document_history(book_id,document_id,to_status,actor_id,note) VALUES($1,$2,'draft',$3,'Imported with original source and review history retained in its ownership snapshot; review in these books')",
              [book, doc.id, actor.id],
            );
            for (const file of evidence)
              await db.query(
                "INSERT INTO tpa.finance_book_document_evidence(book_id,document_id,name,content_type,byte_size,payload,uploaded_by) VALUES($1,$2,$3,$4,$5,$6,$7)",
                [
                  book,
                  doc.id,
                  file.name,
                  file.content_type,
                  file.byte_size,
                  file.payload,
                  actor.id,
                ],
              );
          }
          documentId = doc.id;
          if (doc.status !== "approved")
            return {
              sourceReceiptId: ticket.id,
              documentId,
              needsDocumentReview: true,
            };
        }
        if (!ticket.posting_required)
          return {
            sourceReceiptId: ticket.id,
            documentId,
            referenceOnly: true,
          };
        const existing = (
          await db.query(
            "SELECT id,status,number FROM tpa.finance_book_vouchers WHERE book_id=$1 AND source_receipt_id=$2 AND status NOT IN ('rejected','cancelled')",
            [book, ticket.id],
          )
        ).rows[0];
        if (existing)
          return {
            ...existing,
            sourceReceiptId: ticket.id,
            documentId,
            alreadyPrepared: true,
          };
        const amount = Number(snapshot.amountPaise);
        let autoKind: "expense" | "income" | undefined;
        let lines: {
          accountId: string;
          debitPaise: number;
          creditPaise: number;
          memo: string;
        }[];
        if (ticket.source_kind === "legacy_journal") {
          const mapping = body.accountMap as Record<string, unknown>;
          if (!mapping || typeof mapping !== "object")
            throw new OperationError(
              "Map each historical journal account to a reviewed account.",
            );
          lines = (snapshot.lines || []).map((line) => ({
            accountId: ledgerInput(() =>
              uuid(mapping[String(line.account_id)]),
            ),
            debitPaise: Number(line.debit_paise),
            creditPaise: Number(line.credit_paise),
            memo: String(line.memo || snapshot.label),
          }));
          const targets = (
            await db.query(
              "SELECT id,class FROM tpa.finance_book_accounts WHERE book_id=$1 AND id=ANY($2::uuid[]) AND status='approved' AND active",
              [book, lines.map((line) => line.accountId)],
            )
          ).rows;
          if (
            lines.some(
              (line, index) =>
                targets.find((target) => target.id === line.accountId)
                  ?.class !== snapshot.lines?.[index].class,
            )
          )
            throw new OperationError(
              "Historical journal mappings must preserve each account class. Use a separate reviewed correction journal to reclassify.",
            );
        } else {
          const settlement = ledgerInput(() => uuid(body.settlementAccountId)),
            classification = ledgerInput(() =>
              uuid(body.classificationAccountId),
            );
          const outgoing = [
            "expenses",
            "expense",
            "bill",
            "purchase",
            "payment",
            "refund",
            "credit_note",
          ].includes(snapshot.kind);
          const accounts = (
            await db.query(
              "SELECT id,class FROM tpa.finance_book_accounts WHERE book_id=$1 AND id=ANY($2::uuid[]) AND status='approved' AND active",
              [book, [settlement, classification]],
            )
          ).rows;
          if (
            settlement === classification ||
            accounts.length !== 2 ||
            !["asset", "liability"].includes(
              accounts.find((a) => a.id === settlement)?.class,
            )
          )
            throw new OperationError(
              "Choose distinct reviewed accounts and an asset/liability settlement account.",
            );
          const classificationClass = accounts.find(
            (a) => a.id === classification,
          )?.class;
          if (Number(snapshot.data.tax_paise || 0) === 0) {
            if (outgoing && classificationClass === "expense")
              autoKind = "expense";
            else if (!outgoing && classificationClass === "income")
              autoKind = "income";
          }
          lines = [
            {
              accountId: settlement,
              debitPaise: outgoing ? 0 : amount,
              creditPaise: outgoing ? amount : 0,
              memo: "Reviewed source settlement",
            },
            {
              accountId: classification,
              debitPaise: outgoing ? amount : 0,
              creditPaise: outgoing ? 0 : amount,
              memo: snapshot.label,
            },
          ];
        }
        const voucher = await createSourceVoucher(db, book, actor.id, {
          entryDate: snapshot.date,
          narration: snapshot.label.slice(0, 1000),
          sourceReceiptId: ticket.id,
          voucher: autoKind
            ? {
                kind: autoKind,
                category: String(body.category || ""),
                counterAccountId: lines[0].accountId,
                reference: String(snapshot.data.reference || "").slice(0, 120),
                taxMode: "none",
                inclusive: false,
                recoverable: false,
                taxAccountIds: [],
                withholdingPaise: 0,
                withholdingAccountId: "",
                withholdingNote: "",
                rounding: "none",
                roundingAccountId: "",
                documentIds: documentId ? [documentId] : [],
                items: [
                  {
                    accountId: lines[1].accountId,
                    description: snapshot.label.slice(0, 300),
                    amountPaise: amount,
                    rateBps: 0,
                  },
                ],
              }
            : {
                kind: "journal",
                category: String(body.category || ""),
                lines,
                documentIds: documentId ? [documentId] : [],
              },
        });
        return {
          id: voucher.id,
          status: voucher.status,
          version: voucher.version,
          sourceReceiptId: ticket.id,
          documentId,
        };
      });
      await core.query(
        "UPDATE tpa.finance_source_transfers SET received_at=now() WHERE id=$1 AND received_at IS NULL",
        [ticket.id],
      );
      return received;
    });
    return result;
  });
}
