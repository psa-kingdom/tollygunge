import type { Metadata } from "next";
import styles from "./showcase.module.css";
import { StatusBadge } from "@/components/portal-values";
import { MembershipTrend } from "@/components/membership-trend";
import Link from "next/link";

export const metadata: Metadata = { title: "TPA component language", robots: { index: false, follow: false } };

export default function DesignSystemPage() {
  const sample = Array.from({ length: 12 }, (_, index) => {
    const date = new Date(Date.UTC(2026, index, 1));
    return { month: date.toISOString().slice(0, 7), count: [2, 3, 4, 3, 5, 6, 4, 6, 8, 7, 9, 11][index] };
  });
  return <main id="main" className={styles.page}>
    <header className={styles.header}><span className={styles.mark}>TPA</span><div><p className={styles.eyebrow}>TPA / Design foundation</p><h1>Component language</h1><p>A living specimen of the controls and semantic tokens used in public, member, and staff experiences.</p></div></header>
    <section className={styles.panel} aria-labelledby="palette"><div className={styles.sectionHeading}><h2 id="palette">Brand and meaning</h2><p>Royal blue guides action; navy anchors navigation; state colors describe real outcomes.</p></div><div className={styles.swatches}>{[["Navy", "navy"], ["Royal blue", "blue"], ["Gold detail", "gold"], ["Success", "success"], ["Warning", "warning"], ["Danger", "danger"]].map(([label,tone]) => <div key={tone} className={styles.swatch}><span data-tone={tone}/><strong>{label}</strong></div>)}</div></section>
    <section className={styles.panel} aria-labelledby="controls"><div className={styles.sectionHeading}><h2 id="controls">Controls</h2><p>The samples below use the same global button and field styles as functional routes.</p></div><div className={styles.controls}><button className="button" type="button">Primary action</button><button className="button secondary" type="button">Secondary action</button><button className="button danger" type="button">Destructive action</button><button className="button" type="button" disabled>Unavailable</button></div><div className={styles.fields}><label className="field">Full name<input placeholder="Enter full name" /></label><label className="field">Status<select defaultValue="pending"><option value="pending">Pending review</option><option value="approved">Approved</option></select></label><label className="field">Notes<textarea placeholder="Add a note" /></label></div></section>
    <section className={styles.panel} aria-labelledby="status"><div className={styles.sectionHeading}><h2 id="status">Status and records</h2><p>Status always includes a text label and remains readable without color.</p></div><div className={styles.statuses}><StatusBadge tone="success">Approved</StatusBadge><StatusBadge tone="pending">Pending review</StatusBadge><StatusBadge tone="error">Action required</StatusBadge><StatusBadge tone="testing">Information</StatusBadge></div><div className={styles.tableWrap}><table><thead><tr><th scope="col">Record</th><th scope="col">Owner</th><th scope="col">Status</th></tr></thead><tbody><tr><th scope="row">Membership application</th><td>Example member</td><td><StatusBadge tone="pending">Pending review</StatusBadge></td></tr><tr><th scope="row">Event registration</th><td>Example member</td><td><StatusBadge tone="success">Confirmed</StatusBadge></td></tr></tbody></table></div></section>
    <section aria-label="Chart specimen"><p className={styles.sampleNote}>Illustrative specimen data — the same interactive chart component reads actual membership dates on the staff dashboard.</p><MembershipTrend points={sample} /></section>
    <nav className={styles.routes} aria-label="Real application examples"><Link href="/login?portal=admin">Authentication</Link><Link href="/admin">Staff navigation and search dialog</Link><Link href="/member/application">Member application</Link><Link href="/admin/workspaces/payments">Finance tabs and review</Link></nav>
  </main>;
}
