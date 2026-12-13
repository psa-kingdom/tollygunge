"use client";

import { useEffect } from "react";
import styles from "@/components/executive-analytics.module.css";

export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error("Executive dashboard failed", error); }, [error]);
  return <main id="main" className="workspace-main portal-overview"><section className={styles.errorPanel} role="alert">
    <span className={styles.eyebrow}>Executive workspace</span><h1>Dashboard data is unavailable</h1>
    <p>Your latest operational figures could not be loaded. Try again to reconnect.</p>
    <button type="button" onClick={reset}>Try again</button>
  </section></main>;
}
