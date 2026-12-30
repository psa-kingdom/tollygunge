"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./unified-ledger-workspace.module.css";

/** Fetch the exact HTML export, without navigating to an attachment response. */
export function LedgerReportPreview({ path }: { path: string }) {
  const [result, setResult] = useState<{
    path: string;
    html?: string;
    error?: string;
  }>();
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(path, { credentials: "same-origin", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok)
          throw Error(
            "The report preview could not be generated. Check the selected account and period.",
          );
        const html = await response.text();
        if (!controller.signal.aborted) setResult({ path, html });
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted)
          setResult({ path, error: cause.message });
      });
    return () => controller.abort();
  }, [path]);
  const current = result?.path === path ? result : undefined;
  return (
    <section className={styles.reportPreview} aria-label="Live report preview">
      <header className={styles.heading}>
        <h4>Document preview</h4>
        <button
          type="button"
          disabled={!current?.html}
          onClick={() => frame.current?.contentWindow?.print()}
        >
          Print / Save PDF
        </button>
      </header>
      <p className={styles.note}>
        This preview and your HTML download use the same report, period, units
        and contents.
      </p>
      {!current && <p role="status">Preparing document preview…</p>}
      {current?.error && (
        <p role="alert" className={styles.error}>
          {current.error}
        </p>
      )}
      {current?.html && (
        <iframe
          ref={frame}
          title="Report document preview"
          srcDoc={current.html}
          sandbox="allow-same-origin allow-modals"
        />
      )}
    </section>
  );
}
