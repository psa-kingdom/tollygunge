"use client";
import { masterProfileGroups } from "@/domain/ledger-master-profile";
import styles from "./unified-ledger-workspace.module.css";
export function LedgerMasterProfile({
  value,
  onChange,
  billingAddress = "",
}: {
  value: Record<string, string>;
  onChange: (details: Record<string, string>) => void;
  billingAddress?: string;
}) {
  const change = (key: string, v: string) => onChange({ ...value, [key]: v });
  return (
    <section aria-label="Additional master reference details">
      <h4>Additional reference details</h4>
      <p className={styles.note}>
        These reviewed details support classification and audit notes. Voucher
        amounts, tax inclusion and confirmed withholding remain explicit
        choices. Bank details do not connect a bank or move money; payroll,
        depreciation and statutory returns are not run by these switches.
      </p>
      {masterProfileGroups.map((group) => (
        <details key={group.name} className={styles.line}>
          <summary>{group.name}</summary>
          {group.flag && (
            <label>
              <input
                type="checkbox"
                checked={value[group.flag] === "true"}
                onChange={(e) => change(group.flag!, String(e.target.checked))}
              />
              Record applicability for {group.name.toLowerCase()}
            </label>
          )}
          {(!group.flag || value[group.flag] === "true") && (
            <div className={styles.fields}>
              {group.fields.map((field) => (
                <label key={field.key}>
                  {field.label}
                  {field.options ? (
                    <select
                      aria-label={field.label}
                      value={value[field.key] || ""}
                      onChange={(e) => change(field.key, e.target.value)}
                    >
                      <option value="">Not specified</option>
                      {field.options.map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  ) : field.type === "textarea" ? (
                    <textarea
                      value={value[field.key] || ""}
                      rows={3}
                      maxLength={1000}
                      onChange={(e) => change(field.key, e.target.value)}
                    />
                  ) : (
                    <input
                      type={
                        field.type === "date"
                          ? "date"
                          : field.type === "number"
                            ? "number"
                            : "text"
                      }
                      min={field.type === "number" ? "0" : undefined}
                      step={field.type === "number" ? "0.01" : undefined}
                      value={value[field.key] || ""}
                      maxLength={1000}
                      onChange={(e) => change(field.key, e.target.value)}
                    />
                  )}
                </label>
              ))}
              {group.name === "Party and credit details" && (
                <button
                  type="button"
                  onClick={() =>
                    change(
                      "shippingAddress",
                      value.billingAddress || billingAddress,
                    )
                  }
                >
                  Use billing address for shipping
                </button>
              )}
            </div>
          )}
        </details>
      ))}
    </section>
  );
}
