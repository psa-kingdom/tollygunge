"use client";
import { useEffect, useId, useState } from "react";
import { api } from "./operations-client";
import { ledgerSearch, type LedgerBook } from "@/domain/ledger-system";
import styles from "./unified-ledger-workspace.module.css";
export type Account = {
  id: string;
  code: string;
  name: string;
  class: string;
  group_name: string;
  tags: string[];
  status: string;
  version: number;
  created_by: string;
  details: Record<string, string>;
  active?: boolean;
};
type Accounts = { accounts: Account[] };
const endpoint = (book: LedgerBook, part: string) =>
  `/api/staff/ledger/${part}?book=${book}`;
export function MasterSearch({
  book,
  classes = ["asset", "liability", "fund", "income", "expense"],
  accounts,
  value,
  onChange,
  label,
}: {
  book: LedgerBook;
  classes?: string[];
  accounts: Account[];
  value: string;
  onChange: (id: string) => void;
  label: string;
}) {
  const id = useId(),
    [query, setQuery] = useState(
      accounts.find((row) => row.id === value)?.name || "",
    ),
    [open, setOpen] = useState(false),
    [index, setIndex] = useState(0);
  const [remote, setRemote] = useState<{
      query: string;
      accounts: Account[];
    }>(),
    [chosen, setChosen] = useState<Account>(),
    [searchError, setSearchError] = useState("");
  useEffect(() => {
    if (
      !value ||
      accounts.some((row) => row.id === value) ||
      chosen?.id === value
    )
      return;
    let active = true;
    api<Accounts>(
      endpoint(book, "accounts") +
        "&approved=true&id=" +
        encodeURIComponent(value),
    )
      .then((result) => {
        if (active) {
          if (result.accounts[0]) {
            setChosen(result.accounts[0]);
            setSearchError("");
          } else
            setSearchError(
              "The selected master is unavailable. Choose an approved, available account.",
            );
        }
      })
      .catch((cause) => {
        if (active) setSearchError((cause as Error).message);
      });
    return () => {
      active = false;
    };
  }, [book, value, accounts, chosen]);
  useEffect(() => {
    if (!open || !query.trim() || value) return;
    let active = true;
    const timer = setTimeout(() => {
      api<Accounts>(
        endpoint(book, "accounts") +
          "&approved=true&q=" +
          encodeURIComponent(query),
      )
        .then((result) => {
          if (active) {
            setRemote({ query, accounts: result.accounts });
            setSearchError("");
          }
        })
        .catch((cause) => {
          if (active) setSearchError((cause as Error).message);
        });
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [book, query, open, value]);
  const directory = [
    ...new Map(
      [
        ...accounts,
        ...(remote?.query === query ? remote.accounts : []),
        ...(chosen ? [chosen] : []),
      ].map((row) => [row.id, row]),
    ).values(),
  ].filter(
    (row) =>
      row.status === "approved" &&
      row.active !== false &&
      classes.includes(row.class),
  );
  const selected = directory.find((row) => row.id === value);
  const selectedLabel = selected ? `${selected.code} · ${selected.name}` : "";
  const searchText = value && selectedLabel ? selectedLabel : query;
  const matches = directory
    .filter((row) =>
      ledgerSearch(searchText, { ...row, group: row.group_name }),
    )
    .slice(0, 30);
  function choose(account: Account) {
    setChosen(account);
    setQuery(`${account.code} · ${account.name}`);
    onChange(account.id);
    setOpen(false);
  }
  return (
    <label className={styles.search}>
      {label}
      <input
        aria-label={label}
        role="combobox"
        aria-expanded={open}
        aria-controls={id}
        aria-autocomplete="list"
        aria-activedescendant={
          open && matches[index] ? `${id}-${index}` : undefined
        }
        value={searchText}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          setQuery(event.target.value);
          onChange("");
          setIndex(0);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
            setIndex((current) => Math.min(matches.length - 1, current + 1));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setIndex((current) => Math.max(0, current - 1));
          } else if (event.key === "Enter" && open) {
            event.preventDefault();
            if (matches[index]) choose(matches[index]);
          } else if (event.key === "Escape") setOpen(false);
        }}
      />
      {open && (
        <ul id={id} role="listbox" className={styles.results}>
          {matches.map((account, i) => (
            <li key={account.id}>
              <button
                type="button"
                role="option"
                id={`${id}-${i}`}
                aria-selected={i === index}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(account)}
              >
                {account.code} · {account.name}
                <small>
                  {[account.group_name, ...account.tags]
                    .filter(Boolean)
                    .join(", ")}
                </small>
              </button>
            </li>
          ))}
          {!matches.length && <li>No matching reviewed masters.</li>}
        </ul>
      )}
      {searchError && <small role="alert">{searchError}</small>}
    </label>
  );
}
