"use client";

import { useEffect, useState } from "react";
import { rupees } from "@/domain/finance";
import { financeDocumentKinds } from "@/domain/finance-documents";
import { MasterSearch, type Account } from "./ledger-master-search";
import type { LedgerDestination } from "@/domain/ledger-overview";
import { api } from "./operations-client";
import styles from "./accounting-workspace.module.css";

type Party = Partial<Account> & {
  id: string;
  kind: string;
  name: string;
  email: string | null;
  tax_identifier: string | null;
  active: boolean;
};
type Document = {
  id: string;
  kind: string;
  document_date: string;
  due_date: string | null;
  party_id: string | null;
  party_name: string | null;
  reference: string;
  narration: string;
  amount_paise: string;
  tax_paise: string;
  payment_method: string | null;
  cost_centre: string | null;
  status: string;
  created_by: string;
  verified_by: string | null;
  approved_by: string | null;
  version: number;
  created_at: string;
  posting_required?: boolean;
  source_receipt_id?: string | null;
  source_id?: string | null;
  linked_voucher?: { id: string; status: string; number: string | null } | null;
};
type History = {
  document_id: string;
  from_status: string | null;
  to_status: string;
  actor_id: string;
  note: string;
  recorded_at: string;
};
type Evidence = {
  id: string;
  document_id: string;
  name: string;
  content_type: string;
  byte_size: number;
  uploaded_at: string;
};
type Data = {
  parties: Party[];
  documents: Document[];
  history: History[];
  evidence: Evidence[];
  actorId: string;
  permissions: {
    prepare: boolean;
    verify: boolean;
    approve: boolean;
    voucherPrepare?: boolean;
  };
  basis: string;
};
const initial = {
  kind: "bill",
  documentDate: "",
  dueDate: "",
  partyId: "",
  reference: "",
  narration: "",
  amount: "",
  tax: "0",
  paymentMethod: "",
  costCentre: "",
  postingRequired: true,
};
function paise(value: string) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value.trim()))
    throw new Error("Enter an amount in rupees with up to two decimals.");
  const [whole, fraction = ""] = value.trim().split(".");
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(result)) throw new Error("Amount is too large.");
  return result;
}
const label = (value: string) =>
  value.replaceAll("_", " ").replace(/^./, (first) => first.toUpperCase());

export function FinanceDocumentsWorkspace({
  book,
  onDirty,
  initialDocumentId = "",
  onOpen,
}: {
  book?: import("@/domain/ledger-system").LedgerBook;
  onDirty?: (dirty: boolean) => void;
  initialDocumentId?: string;
  onOpen?: (destination: LedgerDestination) => void;
} = {}) {
  const path = book
    ? `/api/staff/ledger/documents?book=${book}${initialDocumentId ? "&id=" + encodeURIComponent(initialDocumentId) : ""}`
    : "/api/staff/finance/documents";
  const evidencePath = book
    ? `/api/staff/ledger/documents/evidence?book=${book}`
    : "/api/staff/finance/documents/evidence";
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [party, setParty] = useState({
    kind: "supplier",
    name: "",
    email: "",
    taxIdentifier: "",
  });
  const [draft, setDraft] = useState(initial);
  const [editing, setEditing] = useState<{
    id: string;
    version: number;
  } | null>(null);
  const [reviewNote, setReviewNote] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, File | undefined>>({});
  const dirty =
    JSON.stringify(draft) !== JSON.stringify(initial) ||
    !!editing ||
    Object.values(files).some(Boolean) ||
    Object.values(reviewNote).some((note) => note.trim().length > 0) ||
    (!book && party.name.trim().length > 0);
  useEffect(() => {
    onDirty?.(dirty);
    return () => onDirty?.(false);
  }, [dirty, onDirty]);
  async function reload() {
    setData(await api<Data>(path));
  }
  useEffect(() => {
    let active = true;
    api<Data>(path)
      .then((value) => {
        if (active) setData(value);
      })
      .catch((cause) => {
        if (active) setError((cause as Error).message);
      });
    return () => {
      active = false;
    };
  }, [path]);
  async function run(input: Record<string, unknown>, success: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api(path, input);
      await reload();
      setMessage(success);
      if (input.id)
        setReviewNote((notes) => {
          const next = { ...notes };
          delete next[String(input.id)];
          return next;
        });
      return true;
    } catch (cause) {
      setError((cause as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function upload(document: Document) {
    const file = files[document.id];
    if (!file) return;
    const form = new FormData();
    form.set("documentId", document.id);
    form.set("version", String(document.version));
    form.set("file", file);
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api(evidencePath, form);
      await reload();
      setFiles({ ...files, [document.id]: undefined });
      setMessage("Supporting evidence attached.");
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!data && !error)
    return (
      <p className={styles.state} role="status">
        Loading finance documents…
      </p>
    );
  if (!data)
    return (
      <div className={styles.state} role="alert">
        <strong>Finance documents are unavailable.</strong>
        <p>{error}</p>
        <button
          onClick={() => {
            setError("");
            reload().catch((cause) => setError((cause as Error).message));
          }}
        >
          Try again
        </button>
      </div>
    );
  const kindsForParty = ["bill", "purchase", "expense", "payment"].includes(
    draft.kind,
  )
    ? ["supplier", "both"]
    : ["customer", "both"];
  const selectable = data.parties.filter(
    (item) => item.active && kindsForParty.includes(item.kind),
  );
  return (
    <section
      className={styles.workspace}
      aria-label="Finance document workspace"
    >
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Finance operations · review queue</p>
          <h2>Documents and counterparties</h2>
          <p>
            Prepare bills, invoices and vouchers; verify and approve them with
            separate people.
          </p>
        </div>
      </header>
      <p className={styles.note}>
        {data.basis} Documents do not move money. Link approved evidence to a
        reviewed voucher before ledger posting.
      </p>
      {message && (
        <p className={styles.success} role="status">
          {message}
        </p>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.grid}>
        <section className={styles.panel}>
          <h3>Document queue</h3>
          <p>
            {initialDocumentId
              ? "Linked document"
              : `${data.documents.length} recent documents · newest first`}
          </p>
          {initialDocumentId && onOpen && (
            <button
              type="button"
              onClick={() => onOpen({ module: "Vouchers", area: "Documents" })}
            >
              Show all documents
            </button>
          )}
          {data.documents.length ? (
            <div className={styles.queue}>
              {data.documents.map((item) => (
                <article className={styles.journal} key={item.id}>
                  <div>
                    <b>
                      {label(item.kind)} ·{" "}
                      {item.party_name || "Internal transfer"}
                    </b>
                    <span className={styles.status}>{item.status}</span>
                  </div>
                  <small>
                    {item.document_date} · {rupees(Number(item.amount_paise))} ·{" "}
                    {item.narration}
                  </small>
                  {book &&
                    onOpen &&
                    data.permissions.voucherPrepare &&
                    !item.linked_voucher &&
                    item.status === "approved" &&
                    item.posting_required !== false &&
                    !item.source_receipt_id &&
                    [
                      "invoice",
                      "receipt",
                      "bill",
                      "purchase",
                      "expense",
                      "payment",
                    ].includes(item.kind) && (
                      <p>
                        <button
                          type="button"
                          onClick={() =>
                            onOpen({
                              module: "Vouchers",
                              area: "Entry",
                              recordId: item.id,
                            })
                          }
                        >
                          Prepare voucher with this document
                        </button>
                      </p>
                    )}
                  {book && onOpen && item.linked_voucher && (
                    <p>
                      <button
                        type="button"
                        onClick={() =>
                          onOpen({
                            module: "Daybook",
                            filter: "all",
                            search: item.linked_voucher!.id,
                            allDates: true,
                          })
                        }
                      >
                        Open linked voucher
                      </button>{" "}
                      · {item.linked_voucher.number || "Unnumbered draft"} ·{" "}
                      {item.linked_voucher.status}
                    </p>
                  )}
                  {book && onOpen && item.source_id && (
                    <p>
                      <button
                        type="button"
                        onClick={() =>
                          onOpen({
                            module: "Vouchers",
                            area: "Sources & ownership",
                            recordId: item.source_id!,
                          })
                        }
                      >
                        Continue through source trail
                      </button>
                    </p>
                  )}
                  <details className={styles.detail}>
                    <summary>Details and audit trail</summary>
                    <p>
                      Reference: {item.reference || "—"} · Tax component:{" "}
                      {rupees(Number(item.tax_paise))} · Due:{" "}
                      {item.due_date || "—"}
                    </p>
                    <p>
                      Payment method: {item.payment_method || "—"} · Cost
                      centre: {item.cost_centre || "—"}
                    </p>
                    <p>
                      Evidence:{" "}
                      {data.evidence.filter(
                        (file) => file.document_id === item.id,
                      ).length
                        ? data.evidence
                            .filter((file) => file.document_id === item.id)
                            .map((file) => (
                              <a
                                key={file.id}
                                href={
                                  book
                                    ? `/api/staff/ledger/documents/evidence/${file.id}?book=${book}`
                                    : `/api/staff/finance/documents/evidence/${file.id}`
                                }
                              >
                                {file.name} ↧
                              </a>
                            ))
                        : "No files attached"}
                    </p>
                    <ol>
                      {data.history
                        .filter((change) => change.document_id === item.id)
                        .map((change, index) => (
                          <li key={index}>
                            {label(change.to_status)} ·{" "}
                            {new Date(change.recorded_at).toLocaleString(
                              "en-IN",
                            )}{" "}
                            {change.note && `· ${change.note}`}
                          </li>
                        ))}
                    </ol>
                  </details>
                  <div className={styles.actions}>
                    {data.permissions.prepare &&
                      item.created_by === data.actorId &&
                      ["draft", "returned"].includes(item.status) && (
                        <>
                          <input
                            type="file"
                            accept="application/pdf,image/jpeg,image/png"
                            aria-label={`Supporting evidence for ${item.kind} document`}
                            onChange={(event) =>
                              setFiles({
                                ...files,
                                [item.id]: event.target.files?.[0],
                              })
                            }
                          />
                          <button
                            disabled={busy || !files[item.id]}
                            onClick={() => upload(item)}
                          >
                            Attach
                          </button>
                        </>
                      )}
                    {data.permissions.prepare &&
                      item.created_by === data.actorId &&
                      ["draft", "returned"].includes(item.status) && (
                        <button
                          disabled={busy}
                          onClick={() =>
                            run(
                              {
                                action: "document.submit",
                                id: item.id,
                                version: item.version,
                              },
                              "Document submitted for verification.",
                            )
                          }
                        >
                          Submit
                        </button>
                      )}
                    {data.permissions.prepare &&
                      item.created_by === data.actorId &&
                      ["draft", "returned"].includes(item.status) && (
                        <button
                          disabled={busy}
                          onClick={() => {
                            setEditing({ id: item.id, version: item.version });
                            setDraft({
                              kind: item.kind,
                              documentDate: item.document_date,
                              dueDate: item.due_date || "",
                              partyId: item.party_id || "",
                              reference: item.reference,
                              narration: item.narration,
                              amount: (Number(item.amount_paise) / 100).toFixed(
                                2,
                              ),
                              tax: (Number(item.tax_paise) / 100).toFixed(2),
                              paymentMethod: item.payment_method || "",
                              costCentre: item.cost_centre || "",
                              postingRequired: item.posting_required !== false,
                            });
                          }}
                        >
                          Revise
                        </button>
                      )}
                    {data.permissions.verify &&
                      item.created_by !== data.actorId &&
                      item.status === "submitted" && (
                        <button
                          disabled={busy}
                          onClick={() =>
                            run(
                              {
                                action: "document.verify",
                                id: item.id,
                                version: item.version,
                              },
                              "Document verified.",
                            )
                          }
                        >
                          Verify
                        </button>
                      )}
                    {data.permissions.approve &&
                      ![item.created_by, item.verified_by].includes(
                        data.actorId,
                      ) &&
                      item.status === "verified" && (
                        <button
                          disabled={busy}
                          onClick={() =>
                            run(
                              {
                                action: "document.approve",
                                id: item.id,
                                version: item.version,
                              },
                              "Document approved; ledger posting remains gated.",
                            )
                          }
                        >
                          Approve
                        </button>
                      )}
                    {data.permissions.verify &&
                      item.created_by !== data.actorId &&
                      ["submitted", "verified"].includes(item.status) && (
                        <>
                          <input
                            aria-label={`Reason to return ${item.kind} document`}
                            placeholder="Reason to return"
                            value={reviewNote[item.id] || ""}
                            onChange={(event) =>
                              setReviewNote({
                                ...reviewNote,
                                [item.id]: event.target.value,
                              })
                            }
                          />
                          <button
                            disabled={busy || !reviewNote[item.id]?.trim()}
                            onClick={() =>
                              run(
                                {
                                  action: "document.return",
                                  id: item.id,
                                  version: item.version,
                                  note: reviewNote[item.id],
                                },
                                "Document returned for clarification.",
                              )
                            }
                          >
                            Return
                          </button>
                        </>
                      )}
                    {data.permissions.approve &&
                      ![item.created_by, item.verified_by].includes(
                        data.actorId,
                      ) &&
                      ["submitted", "verified"].includes(item.status) && (
                        <button
                          disabled={busy || !reviewNote[item.id]?.trim()}
                          onClick={() =>
                            run(
                              {
                                action: "document.reject",
                                id: item.id,
                                version: item.version,
                                note: reviewNote[item.id],
                              },
                              "Document rejected with an audit note.",
                            )
                          }
                        >
                          Reject
                        </button>
                      )}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className={styles.empty}>
              No finance documents yet. Start with a supplier or customer, then
              prepare a draft.
            </p>
          )}
        </section>
        <section className={styles.panel}>
          <h3>Counterparties</h3>
          {book && (
            <p>
              Create or amend these accounts in Master creation and complete
              their independent review first.
            </p>
          )}
          <p>
            {book
              ? "Counterparties use approved, available asset/liability masters in these books."
              : "Suppliers and customers are operational records. Setup proposals remain separate until approved."}
          </p>
          {data.parties.length ? (
            <div className={styles.queue}>
              {data.parties.map((item) => (
                <div className={styles.journal} key={item.id}>
                  <b>{item.name}</b>
                  <small>
                    {label(item.kind)}
                    {item.email ? ` · ${item.email}` : ""}
                  </small>
                </div>
              ))}
            </div>
          ) : (
            <p className={styles.empty}>No counterparties recorded.</p>
          )}
          {data.permissions.prepare && !book && (
            <>
              <h3>Add a counterparty</h3>
              <div className={styles.formGrid}>
                <label>
                  Type
                  <select
                    value={party.kind}
                    onChange={(event) =>
                      setParty({ ...party, kind: event.target.value })
                    }
                  >
                    <option value="supplier">Supplier</option>
                    <option value="customer">Customer</option>
                    <option value="both">Both</option>
                  </select>
                </label>
                <label>
                  Name
                  <input
                    value={party.name}
                    maxLength={160}
                    onChange={(event) =>
                      setParty({ ...party, name: event.target.value })
                    }
                  />
                </label>
                <label>
                  Email (optional)
                  <input
                    type="email"
                    value={party.email}
                    maxLength={254}
                    onChange={(event) =>
                      setParty({ ...party, email: event.target.value })
                    }
                  />
                </label>
                <label>
                  Tax identifier (optional)
                  <input
                    value={party.taxIdentifier}
                    maxLength={32}
                    onChange={(event) =>
                      setParty({ ...party, taxIdentifier: event.target.value })
                    }
                  />
                </label>
              </div>
              <button
                disabled={busy || party.name.trim().length < 2}
                onClick={() =>
                  run(
                    { action: "party.create", ...party },
                    "Counterparty added.",
                  )
                }
              >
                Add counterparty
              </button>
            </>
          )}
        </section>
      </div>
      {data.permissions.prepare && (
        <section className={styles.panel}>
          <h3>{editing ? "Revise document" : "Prepare a document"}</h3>
          <p>
            Drafts can be prepared before setup approval. Amounts and tax are
            entered as rupees.
          </p>
          <div className={styles.formGrid}>
            <label>
              Type
              <select
                value={draft.kind}
                onChange={(event) =>
                  setDraft({ ...draft, kind: event.target.value, partyId: "" })
                }
              >
                {financeDocumentKinds.map((kind) => (
                  <option key={kind} value={kind}>
                    {label(kind)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Document date
              <input
                type="date"
                value={draft.documentDate}
                onChange={(event) =>
                  setDraft({ ...draft, documentDate: event.target.value })
                }
              />
            </label>
            <label>
              Due date (optional)
              <input
                type="date"
                value={draft.dueDate}
                onChange={(event) =>
                  setDraft({ ...draft, dueDate: event.target.value })
                }
              />
            </label>
            {book && draft.kind !== "contra" && (
              <MasterSearch
                book={book}
                label="Document counterparty search"
                classes={["asset", "liability"]}
                accounts={selectable.map((p) => ({
                  id: p.id,
                  code: p.code || "",
                  name: p.name,
                  class: p.class || "asset",
                  group_name: p.group_name || "",
                  tags: p.tags || [],
                  details: p.details || {},
                  status: p.status || "approved",
                  version: p.version || 1,
                  created_by: p.created_by || "",
                }))}
                value={draft.partyId}
                onChange={(id) => setDraft({ ...draft, partyId: id })}
              />
            )}
            {!book && draft.kind !== "contra" && (
              <label>
                Counterparty
                <select
                  value={draft.partyId}
                  onChange={(event) =>
                    setDraft({ ...draft, partyId: event.target.value })
                  }
                >
                  <option value="">Choose a {kindsForParty[0]}</option>
                  {selectable.map((item) => (
                    <option value={item.id} key={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Gross amount ₹
              <input
                inputMode="decimal"
                value={draft.amount}
                onChange={(event) =>
                  setDraft({ ...draft, amount: event.target.value })
                }
              />
            </label>
            <label>
              Tax component ₹
              <input
                inputMode="decimal"
                value={draft.tax}
                onChange={(event) =>
                  setDraft({ ...draft, tax: event.target.value })
                }
              />
            </label>
            {book && (
              <label>
                Ledger treatment
                <select
                  aria-label="Document ledger treatment"
                  value={String(draft.postingRequired)}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      postingRequired: e.target.value === "true",
                    })
                  }
                >
                  <option value="true">Needs a posted voucher</option>
                  <option value="false">
                    Reference only; no ledger effect
                  </option>
                </select>
              </label>
            )}
            <label>
              Reference
              <input
                value={draft.reference}
                maxLength={120}
                onChange={(event) =>
                  setDraft({ ...draft, reference: event.target.value })
                }
              />
            </label>
            <label>
              Payment method
              <input
                value={draft.paymentMethod}
                maxLength={80}
                onChange={(event) =>
                  setDraft({ ...draft, paymentMethod: event.target.value })
                }
              />
            </label>
            <label>
              Cost centre
              <input
                value={draft.costCentre}
                maxLength={80}
                onChange={(event) =>
                  setDraft({ ...draft, costCentre: event.target.value })
                }
              />
            </label>
            <label className={styles.wide}>
              Narration
              <input
                value={draft.narration}
                maxLength={1000}
                onChange={(event) =>
                  setDraft({ ...draft, narration: event.target.value })
                }
              />
            </label>
          </div>
          <button
            className={styles.primary}
            disabled={busy}
            onClick={() => {
              try {
                run(
                  {
                    action: editing ? "document.update" : "document.create",
                    ...editing,
                    ...draft,
                    amountPaise: paise(draft.amount),
                    taxPaise: paise(draft.tax),
                  },
                  "Draft document saved.",
                ).then((saved) => {
                  if (saved) {
                    setEditing(null);
                    setDraft(initial);
                  }
                });
              } catch (cause) {
                setError((cause as Error).message);
              }
            }}
          >
            {editing ? "Save revision" : "Save draft"}
          </button>
          {editing && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setEditing(null);
                setDraft(initial);
              }}
            >
              Cancel revision
            </button>
          )}
        </section>
      )}
    </section>
  );
}
