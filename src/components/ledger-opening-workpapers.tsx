"use client";
import { useEffect, useState } from "react";
import { ledgerAmount, type LedgerBook } from "@/domain/ledger-system";
import { rupeesToPaise } from "@/domain/accounting-voucher";
import type { OpeningTarget, OpeningCarry } from "@/domain/ledger-opening";
import type { LedgerDestination } from "@/domain/ledger-overview";
import { MasterSearch, type Account } from "./ledger-master-search";
import { useUnsavedProfile } from "./use-unsaved-profile";
import { LedgerCutoverImport } from "./ledger-cutover-import";
import { api } from "./operations-client";
import styles from "./unified-ledger-workspace.module.css";
type Paper = {
  id: string;
  entry_date: string;
  target_lines: OpeningTarget[];
  coverage_note: string;
  created_by: string;
  version: number;
  status: string;
  voucher_id: string | null;
  voucher_status: string | null;
  voucher_number: string | null;
};
type Data = {
  date: string;
  accounts: Account[];
  workpapers: Paper[];
  carry: OpeningCarry[];
  actorId: string;
  canPrepare: boolean;
};
type Target = { accountId: string; amount: string; side: "debit" | "credit" };
export function LedgerOpeningWorkpapers({
  book,
  onDirty,
  onOpen,
}: {
  book: LedgerBook;
  onDirty: (dirty: boolean) => void;
  onOpen: (destination: LedgerDestination) => void;
}) {
  const [data, setData] = useState<Data>(),
    [paper, setPaper] = useState<Paper>(),
    [date, setDate] = useState(""),
    [note, setNote] = useState(""),
    [targets, setTargets] = useState<Target[]>([]),
    [clean, setClean] = useState(JSON.stringify(["", "", []])),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [importDirty, setImportDirty] = useState(false);
  const dirty = importDirty || JSON.stringify([date, note, targets]) !== clean;
  const { guard, dialog } = useUnsavedProfile(dirty, false);
  const path = `/api/staff/ledger/openings?book=${book}&date=${date}`;
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);
  useEffect(() => {
    let active = true;
    api<Data>(path)
      .then((value) => {
        if (active) setData(value);
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [path]);
  const readonly = Boolean(
    !data?.canPrepare ||
    (paper && (paper.created_by !== data?.actorId || paper.status !== "draft")),
  );
  function load(next?: Paper) {
    guard(() => {
      const lines: Target[] =
        next?.target_lines.map((row) => ({
          accountId: row.accountId,
          amount: ledgerAmount(
            String(row.debitPaise || row.creditPaise),
            "rupees",
            2,
          ),
          side: row.creditPaise ? "credit" : "debit",
        })) ?? [];
      setPaper(next);
      setDate(next?.entry_date ?? "");
      setNote(next?.coverage_note ?? "");
      setTargets(lines);
      setClean(
        JSON.stringify([
          next?.entry_date ?? "",
          next?.coverage_note ?? "",
          lines,
        ]),
      );
      setError("");
      setNotice("");
    });
  }
  function inputLines(): OpeningTarget[] {
    return targets.map((row) => {
      const amount = rupeesToPaise(row.amount, true);
      return {
        accountId: row.accountId,
        debitPaise: row.side === "debit" ? amount : 0,
        creditPaise: row.side === "credit" ? amount : 0,
      };
    });
  }
  async function run(prepare = false) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (prepare && dirty)
        throw Error(
          "Save the latest target changes before preparing a journal.",
        );
      const result = await api<{
        id: string;
        version: number;
        voucherId: string | null;
      }>(path, {
        action: prepare ? "prepare" : "save",
        id: paper?.id,
        version: paper?.version ?? 0,
        entryDate: date,
        coverageNote: note,
        targets: inputLines(),
      });
      const next = await api<Data>(path),
        saved = next.workpapers.find((row) => row.id === result.id)!;
      setData(next);
      setPaper(saved);
      setClean(JSON.stringify([date, note, targets]));
      setNotice(
        prepare
          ? "Balanced journal draft prepared. Submit it for independent review and post it through Transactions; this workpaper alone does not change balances."
          : "Opening workpaper saved. Unbalanced proposals remain outside the ledger.",
      );
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  let debit = BigInt(0),
    credit = BigInt(0),
    valid = true;
  try {
    for (const line of inputLines()) {
      debit += BigInt(line.debitPaise);
      credit += BigInt(line.creditPaise);
    }
  } catch {
    valid = false;
  }
  return (
    <section className={styles.panel} aria-label="Opening workpapers">
      <h3>Opening workpapers</h3>
      <LedgerCutoverImport
        book={book}
        onDirty={setImportDirty}
        onSaved={() =>
          onOpen({
            module: "Opening workpapers",
            afterSave: true,
            search: crypto.randomUUID(),
          })
        }
      />
      <p className={styles.note}>
        Set the intended opening position for every carried account. Existing
        posted carry is deducted when a journal is prepared, so prior-year
        records are not copied twice. Unbalanced proposals and master reference
        amounts stay outside the ledger.
      </p>
      <div className={styles.fields}>
        <label>
          Saved opening workpaper
          <select
            value={paper?.id ?? ""}
            disabled={busy}
            onChange={(event) =>
              load(
                data?.workpapers.find((row) => row.id === event.target.value),
              )
            }
          >
            <option value="">New workpaper</option>
            {data?.workpapers.map((row) => (
              <option key={row.id} value={row.id}>
                {row.entry_date} · {row.status} ·{" "}
                {row.voucher_status ?? "No journal"} · {row.id.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className={styles.success}>
          {notice}
        </p>
      )}
      {!data && <p role="status">Reading masters and opening workpapers…</p>}
      <fieldset disabled={busy || readonly}>
        <div className={styles.fields}>
          <label>
            Opening cutover date
            <input
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
          <label>
            Coverage / reconciliation note
            <textarea
              rows={3}
              maxLength={2000}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Explain the reviewed opening and prior-year coverage, including any carried ledger position."
            />
          </label>
        </div>
        <div className={styles.actions}>
          <button
            type="button"
            onClick={() =>
              setTargets(
                (data?.accounts ?? [])
                  .filter(
                    (account) =>
                      account.details.openingBalance !== undefined &&
                      account.details.openingBalance !== "",
                  )
                  .map((account) => ({
                    accountId: account.id,
                    amount: account.details.openingBalance,
                    side:
                      account.details.openingSide === "Credit"
                        ? "credit"
                        : "debit",
                  })),
              )
            }
          >
            Use master opening proposals
          </button>
          <button
            type="button"
            disabled={!date || data?.date !== date || !data?.carry.length}
            onClick={() =>
              setTargets((current) => [
                ...current,
                ...(data?.carry ?? [])
                  .filter(
                    (row) =>
                      !current.some(
                        (target) => target.accountId === row.account_id,
                      ),
                  )
                  .map((row) => ({
                    accountId: row.account_id,
                    amount: ledgerAmount(
                      String(
                        BigInt(row.balance) < BigInt(0)
                          ? -BigInt(row.balance)
                          : BigInt(row.balance),
                      ),
                      "rupees",
                      2,
                    ),
                    side: (BigInt(row.balance) < BigInt(0)
                      ? "credit"
                      : "debit") as Target["side"],
                  })),
              ])
            }
          >
            Include posted carry as explicit targets
          </button>
        </div>
        {targets.map((row, index) => (
          <div className={styles.fields} key={index}>
            <MasterSearch
              book={book}
              accounts={data?.accounts ?? []}
              value={row.accountId}
              label={`Opening master ${index + 1}`}
              onChange={(id) =>
                setTargets((current) =>
                  current.map((item, i) =>
                    i === index ? { ...item, accountId: id } : item,
                  ),
                )
              }
            />
            <label>
              Target amount INR {index + 1}
              <input
                inputMode="decimal"
                value={row.amount}
                onChange={(event) =>
                  setTargets((current) =>
                    current.map((item, i) =>
                      i === index
                        ? { ...item, amount: event.target.value }
                        : item,
                    ),
                  )
                }
              />
            </label>
            <label>
              Target side {index + 1}
              <select
                value={row.side}
                onChange={(event) =>
                  setTargets((current) =>
                    current.map((item, i) =>
                      i === index
                        ? {
                            ...item,
                            side: event.target.value as Target["side"],
                          }
                        : item,
                    ),
                  )
                }
              >
                <option value="debit">Debit</option>
                <option value="credit">Credit</option>
              </select>
            </label>
            <div>
              <p className={styles.note}>
                {data?.accounts.find((account) => account.id === row.accountId)
                  ?.status ?? "Choose a master"}
              </p>
              <button
                type="button"
                onClick={() =>
                  setTargets((current) => current.filter((_, i) => i !== index))
                }
              >
                Remove opening line {index + 1}
              </button>
            </div>
          </div>
        ))}
        <button
          type="button"
          disabled={targets.length >= 500}
          onClick={() =>
            setTargets((current) => [
              ...current,
              { accountId: "", amount: "", side: "debit" },
            ])
          }
        >
          Add opening target
        </button>
        <p role="status" className={styles.note}>
          {valid
            ? `Target debit ₹${ledgerAmount(String(debit))} · Target credit ₹${ledgerAmount(String(credit))} · Difference ₹${ledgerAmount(String(debit - credit))}`
            : "Enter valid target amounts to calculate the proposed position."}
        </p>
        <div className={styles.actions}>
          <button
            type="button"
            disabled={!date || !targets.length}
            onClick={() => void run()}
          >
            Save opening workpaper
          </button>
          <button
            type="button"
            disabled={!paper || dirty || !valid || debit !== credit || !debit}
            onClick={() => void run(true)}
          >
            Prepare balanced opening journal
          </button>
        </div>
      </fieldset>
      {paper?.voucher_id && (
        <div className={styles.actions}>
          <span>
            {paper.voucher_number ?? "Unnumbered journal"} ·{" "}
            {paper.voucher_status}
          </span>
          <button
            type="button"
            onClick={() =>
              onOpen({
                module: "Daybook",
                filter: "all",
                search: paper.voucher_id!,
                recordId: paper.voucher_id!,
              })
            }
          >
            Open opening journal
          </button>
        </div>
      )}
      {dialog}
    </section>
  );
}
