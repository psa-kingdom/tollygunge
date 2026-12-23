"use client";
import styles from "./ist-time-input.module.css";

/** A 24-hour wall-clock value at the boundary; an explicit 12-hour IST UI. */
export function IstTimeInput({ label, value, onChange, required = true }: {
  label: string; value: string; onChange: (value: string) => void; required?: boolean;
}) {
  const [hour, minute] = value.split(":");
  const period = Number(hour || 0) >= 12 ? "PM" : "AM";
  function change(h: string, m: string, p: string) {
    if (!h) { onChange(""); return; }
    onChange(`${String(Number(h) % 12 + (p === "PM" ? 12 : 0)).padStart(2, "0")}:${m || "00"}`);
  }
  return <fieldset className={styles.clock}><legend>{label} · IST</legend>
    <div className={styles.controls}>
      <label>Hour<select required={required} aria-label={`${label} hour`} value={hour ? String(Number(hour) % 12 || 12) : ""} onChange={e => change(e.target.value, minute, period)}>
        <option value="">Hour</option>{Array.from({ length: 12 }, (_, i) => <option key={i + 1}>{i + 1}</option>)}
      </select></label>
      <label>Minute<select aria-label={`${label} minute`} value={minute || "00"} onChange={e => change(hour ? String(Number(hour) % 12 || 12) : "12", e.target.value, period)}>
        {Array.from({ length: 60 }, (_, i) => <option key={i}>{String(i).padStart(2, "0")}</option>)}
      </select></label>
      <div role="group" aria-label={`${label} AM or PM`} className={styles.period}>
        {["AM", "PM"].map(p => <button key={p} type="button" className={`button ${p === period ? "gold" : "secondary"}`} aria-pressed={p === period} onClick={() => change(hour ? String(Number(hour) % 12 || 12) : "12", minute, p)}>{p}</button>)}
      </div>
    </div>
  </fieldset>;
}
