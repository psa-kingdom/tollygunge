"use client";

import { useState } from "react";
import { api } from "./operations-client";

export function PaymentReceiptActions({ registration, entry, email }: {
  registration?: string; entry?: string; email?: string | null;
}) {
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const query = new URLSearchParams(registration ? {registration} : {entry:entry ?? ""});
  const path = "/api/staff/finance/payment-receipt?" + query;
  return <div>
    <div className="action-row">
      <a className="button secondary" href={path} target="_blank" rel="noopener noreferrer">View receipt PDF</a>
      <button type="button" className="button secondary" disabled={!email || busy} onClick={async () => {
        if (!window.confirm(`Send the receipt to ${email}?`)) return;
        setBusy(true);
        setMessage("");
        try {
          const result = await api<{queued:boolean}>(path,{});
          setMessage(result.queued ? "Receipt email queued." : "A receipt email was already queued recently.");
        } catch (error) {
          setMessage((error as Error).message);
        } finally { setBusy(false); }
      }}>Email receipt</button>
    </div>
    {message && <small role="status">{message}</small>}
  </div>;
}
