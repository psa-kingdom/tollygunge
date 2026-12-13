import styles from "@/components/executive-analytics.module.css";

export default function AdminLoading() {
  return <main id="main" className="workspace-main portal-overview" aria-busy="true" aria-label="Loading executive dashboard">
    <div className={styles.loadingPage} role="status"><span className="sr-only">Loading executive dashboard</span>
      <div className={styles.loadingTitle} /><div className={styles.loadingKpis}>{[0, 1, 2, 3].map(i => <div key={i} />)}</div>
      <div className={styles.loadingPanels}><div /><div /></div>
    </div>
  </main>;
}
