"use client";

import type { ReactNode } from "react";
import { ledgerMasterPurposes } from "@/domain/ledger-master-purposes";
import { PortalIcon } from "./portal-icon";
import styles from "./unified-ledger-workspace.module.css";

const natures = [
  ["expense", "Expense", "wallet"],
  ["asset", "Asset", "chart"],
  ["liability", "Liability", "file"],
  ["income", "Income", "wallet"],
  ["fund", "Equity / fund", "people"],
] as const;

export function LedgerMasterPurpose({
  name,
  nature,
  group,
  profile,
  onChange,
  children,
}: {
  children?: ReactNode;
  name: string;
  nature: string;
  group: string;
  profile: Record<string, string>;
  onChange: (
    nature: string,
    group: string,
    profile: Record<string, string>,
  ) => void;
}) {
  const purposes = ledgerMasterPurposes.filter(
    (item) => item.nature === nature,
  );
  const purpose = purposes.find((item) => item.name === profile.ledgerPurpose);
  const statement = ["expense", "income"].includes(nature)
    ? "Income and expenditure / profit and loss"
    : "Balance sheet";
  const head = natures.find(([id]) => id === nature)?.[1] ?? nature;
  return (
    <div className={styles.masterLayout}>
      <div>
        <nav className={styles.natureNavigation} aria-label="Master nature">
          {natures.map(([id, label, icon]) => (
            <button
              type="button"
              key={id}
              data-nature={id}
              aria-pressed={nature === id}
              onClick={() => {
                const first = ledgerMasterPurposes.find(
                  (item) => item.nature === id,
                )!;
                onChange(id, first.group, {
                  ledgerPurpose: first.name,
                  statementHead: first.group,
                });
              }}
            >
              <PortalIcon name={icon} />
              {label}
            </button>
          ))}
        </nav>
        {children}
        <div className={styles.fields}>
          <label>
            Ledger purpose
            <select
              aria-label="Ledger purpose"
              value={purpose?.name ?? ""}
              onChange={(event) => {
                const next = purposes.find(
                  (item) => item.name === event.target.value,
                );
                if (next)
                  onChange(nature, next.group, {
                    ledgerPurpose: next.name,
                    statementHead: next.group,
                  });
              }}
            >
              <option value="">Choose a purpose</option>
              {purposes.map((item) => (
                <option key={item.name}>{item.name}</option>
              ))}
            </select>
          </label>
        </div>
        <div
          className={styles.statutoryChoices}
          aria-label="Statutory applicability"
        >
          {[
            ["gstApplicable", "GST applicable"],
            ["tdsApplicable", "TDS applicable"],
          ].map(([key, label]) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={profile[key] === "true"}
                onChange={(event) =>
                  onChange(nature, group, {
                    [key]: String(event.target.checked),
                  })
                }
              />
              {label}
            </label>
          ))}
        </div>
      </div>
      <aside className={styles.masterPreview} aria-label="Live ledger preview">
        <header>
          <PortalIcon name="file" />
          <h4>{name || "New ledger master"}</h4>
        </header>
        <p>
          {head} · {purpose?.name || "Choose a ledger purpose"}
        </p>
        <dl>
          <dt>Statement</dt>
          <dd>{statement}</dd>
          <dt>Head</dt>
          <dd>{head}</dd>
          <dt>Group</dt>
          <dd>{group || "Not selected"}</dd>
          <dt>Schedule / note</dt>
          <dd>{profile.statementHead || "Not mapped"}</dd>
          {profile.subGroup && (
            <>
              <dt>Sub-group</dt>
              <dd>{profile.subGroup}</dd>
            </>
          )}
          <dt>Statutory flags</dt>
          <dd>
            {[
              profile.gstApplicable === "true" && "GST",
              profile.tdsApplicable === "true" && "TDS",
            ]
              .filter(Boolean)
              .join(" · ") || "None selected"}
          </dd>
        </dl>
        <p className={styles.note}>
          Purpose suggests a group. Review the classification and statutory
          details before submitting this master for approval.
        </p>
      </aside>
    </div>
  );
}
