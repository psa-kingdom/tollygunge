"use client";

import { useRef, useState } from "react";
import { ledgerBooks, type LedgerBook } from "@/domain/ledger-system";
import { PortalIcon } from "./portal-icon";
import styles from "./unified-ledger-workspace.module.css";

/** Book changes are an explicit boundary; unsaved work is handled once here. */
export function LedgerBookSwitcher({
  book,
  dirty,
  onSwitch,
}: {
  book: LedgerBook;
  dirty: boolean;
  onSwitch: (book: LedgerBook) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState<LedgerBook>(
    book === "association" ? "study-circle" : "association",
  );
  const current = ledgerBooks.find((item) => item.id === book)!;
  const destination = ledgerBooks.find((item) => item.id === target)!;
  return (
    <>
      <div
        className={styles.activeBook}
        data-testid="active-finance-book"
        data-book={book}
      >
        <PortalIcon name="wallet" />
        <div>
          <span>Active finance book</span>
          <strong>{current.name}</strong>
        </div>
        <button
          type="button"
          onClick={() => {
            setTarget(book === "association" ? "study-circle" : "association");
            dialog.current?.showModal();
          }}
        >
          Switch account
        </button>
      </div>
      <dialog
        ref={dialog}
        className={styles.switchDialog}
        aria-labelledby="book-switch-title"
        aria-describedby="book-switch-description"
      >
        <h3 id="book-switch-title">Switch finance account</h3>
        <p>
          Currently viewing <strong>{current.name}</strong>.
        </p>
        <label className={styles.switchChoice}>
          Switch to
          <select
            aria-label="Finance book"
            value={target}
            onChange={(event) => setTarget(event.target.value as LedgerBook)}
          >
            {ledgerBooks
              .filter((item) => item.id !== book)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </select>
        </label>
        <p id="book-switch-description">
          The displayed books, settings and reports will update to{" "}
          {destination.name}. Saved records stay in their original books.
        </p>
        {dirty && (
          <p className={styles.error}>
            Your unsaved changes will be discarded if you switch.
          </p>
        )}
        <div className={styles.actions}>
          <button type="button" onClick={() => dialog.current?.close()}>
            Keep current account
          </button>
          <button
            type="button"
            className={styles.primaryAction}
            onClick={() => {
              dialog.current?.close();
              onSwitch(target);
            }}
          >
            {dirty ? "Discard changes and switch" : "Confirm switch"}
          </button>
        </div>
      </dialog>
    </>
  );
}
