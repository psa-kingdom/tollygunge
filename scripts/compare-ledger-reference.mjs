import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
const source = await readFile(
  process.argv[2] || "C:/Users/savag/Downloads/Ledger_Review_23-12-26.html",
  "utf8",
);
const output = ".local/ledger-release/deliverables";
await mkdir(output, { recursive: true });
const escape = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const plain = (v) =>
  v
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
function destination(id, action, line) {
  const all = id + " " + action;
  if(/dashMasterCount|dashOpenDr|dashOpenCr|dashBalanceStatus/.test(id))return ['Book-position footer','Updated','Real master counts, posted opening debit/credit, ledger difference and reviewed period state. A balanced ledger does not claim bank reconciliation.'];

  if (line >= 1730 && line < 1770)
    return [
      "Vouchers / editable line items",
      "Updated",
      "Search approved accounts, enter descriptions/amounts and journal debit/credit sides; recalculate and preview on the server.",
    ];
  if ((line >= 2378 && line <= 2382) || line === 2491)
    return [
      "Pending / Daybook / review reason",
      "Updated",
      "Reusable individual review buttons and status tabs; reasons are retained with the versioned action.",
    ];
  if (line >= 2990 && line < 3030)
    return [
      "Reviewed master reporting classification",
      "Updated",
      "Reviewed master reporting heads persist; Reports also supports temporary per-account grouping applied identically to preview and downloads.",
    ];
  if (line >= 3120 && line < 3140)
    return [
      "Settings / Financial Statements / Accounting policies",
      "Updated",
      "Edit ordered policy text in the reviewed policy field. New versions retain history; no unverified policy library is applied.",
    ];
  if (line >= 3198 && line < 3204)
    return [
      "Settings / Financial Statements / signatory and shareholder disclosures",
      "Updated reference input",
      "Reviewed multiline signatory/shareholder details replace fixed rows. Shares do not run automated EPS or comparative reconciliation.",
    ];
  if (line >= 4905 && line < 4912)
    return [
      "Master search tags and group / purpose",
      "Updated",
      "Reviewed tags support multiple vendor natures without a separate unreviewed checkbox directory.",
    ];
  if (id === "toastLink")
    return [
      "Saved-state result / current queue",
      "Updated",
      "Committed results remain visible in their scoped queue; no transient prototype navigation link is needed.",
    ];
  if (line >= 1150 && line < 1179)
    return [
      "Finance / Settings / Company",
      "Updated",
      "Dated reviewed company data replaces immediate in-memory save.",
    ];
  if (line >= 1179 && line < 1196)
    return [
      "Finance / Settings / TDS",
      "Updated",
      "Dated reviewed rules, disabled FY 2026–27 starter pack, CA sign-off, separate TAN history and automatic calculations; explicit confirmed amounts remain available.",
    ];
  if (line >= 1196 && line < 1207)
    return [
      "Finance / Settings / Financial Statements",
      "Updated",
      "Reviewed disclosures, units, policies, auditor and signatory reference inputs.",
    ];
  if (line === 1207)
    return [
      "Finance / Settings / Voucher Numbering",
      "Updated",
      "Save a dated pattern proposal and submit it for independent approval.",
    ];

  if (/DarkMode/.test(all))
    return [
      "Platform appearance",
      "Updated",
      "Uses the platform appearance preference.",
    ];
  if (
    /resetCurrentPage|cancelEdit|cancelMaster|closePeriod|closeCompany|closePrint|hideToast|decide\(null|removeLine|removeAttachment/.test(
      all,
    )
  )
    return [
      "Current form / document workflow",
      "Updated",
      "Guard unsaved changes. Remove draft lines; retain submitted evidence and history. Withdraw draft vouchers; reverse posted vouchers.",
    ];
  if (/undoImport|removePriorYear/.test(all))
    return [
      "Import / reviewed corrections",
      "Updated",
      "Withdraw unreviewed transaction batches; return reviewed items before withdrawal. Posted items use linked reversals. Approved masters use reviewed archive amendments.",
    ];
  if (
    line === 1107 ||
    /openPeriod|periodFrom|periodTo|setPeriod|dayPeriod|dayFrom|dayTo/.test(all)
  )
    return [
      "Finance date range and Settings / Periods & closing",
      "Updated",
      "Explicit dates plus reviewed, non-overlapping open/close/reopen periods in each database.",
    ];
  if (/finReg/.test(id))
    return [
      "Settings / Company",
      "Updated",
      "Applicable registration identifier (including CIN where relevant) supplies book-specific exports.",
    ];
  if (/tdsRound|tdsCatchUp|tdsNoPan/.test(id))
    return [
      "Settings / TDS; voucher confirmed withholding",
      "Updated automatic and reviewed controls",
      "Automatic whole/excess, bill/month/year thresholds, no-PAN and reviewed certificate rates. Catch-up exceeding payable requires a linked independently posted recovery journal; history and exact calculations are retained.",
    ];
  if (/restoreTds/.test(all))
    return [
      "Settings / Copy reviewed version",
      "Updated",
      "Copy reviewed data into a new dated proposal or create disabled starter suggestions. CA sign-off and independent approval are required before automatic activation.",
    ];
  if (
    /newTds|tdsOn|addTds|removeTds|saveTds/.test(all) ||
    (line >= 4340 && line < 4410)
  )
    return [
      "Settings / TDS Configuration",
      "Updated",
      "Reviewed dated configuration with primary and previous section labels, bill/period/HUF limits, source and effective date.",
    ];
  if (/fsScope|fsNotes|fsParties|fsAuditor|fsCompany|updateFs/.test(all))
    return [
      "Reports / report choice and Print and export contents",
      "Matched with review basis",
      "Scope, units and inclusion switches regenerate the exact preview/download model. FIFO ageing reconciles posted movements and reviewed imported outstanding bills.",
    ];
  if (/^(fin|au|sh)/.test(id) || /addPolicy|pickPolicy|editFin/.test(all))
    return [
      "Settings / Financial Statements",
      "Updated",
      "Reviewed disclosure, auditor, signing and share reference inputs; units and policies. No automatic statutory certification, EPS or share reconciliation.",
    ];
  if (
    /showSettings|s-tab-|coName|coAddress|coEntity|coReg|coState|coGstin|coPan|openCompany|CompanySettings|saveCompany/.test(
      all,
    )
  )
    return [
      "Finance / Settings",
      "Updated",
      "Company, TDS, numbering, statement preferences and periods have independent review and histories.",
    ];
  if (/nav-|showPage|switchMainTab|openDaybook|openReport/.test(all))
    return [
      "Finance module strip",
      "Matched / reorganised",
      "Vouchers, Daybook, Pending, Master creation, Chart of accounts, Reports, Import. Module and book remain visible. Settings stays inside Finance.",
    ];
  if (/coa|Chart|chart|newFromChart|editFromChart|newHeadFor/.test(all))
    return [
      "Master creation / Chart of accounts / Reports",
      "Updated",
      "Reviewed class/group/tags and server search; approved master amendments retain identity. Group trees and drag/move-in-place are replaced by reviewed group changes. Account movement reports show posted balances.",
    ];
  if (
    /import|Import|Template|csvTemplate|showImportTab/.test(all) ||
    (line >= 4140 && line < 4330)
  )
    return [
      "Import / Masters or Vouchers-opening-prior year",
      "Updated",
      "Original five master families and Expense/Income/Journal/Closing Balances/Outstanding Bills are supported alongside standard templates. Retained source mappings, previews, idempotent drafts, independent review and posting replace immediate in-memory mutation.",
    ];
  if (/printNow|printCompany|printNow\(|printNow$|print/.test(all))
    return [
      "Stored voucher print / Reports exports",
      "Updated",
      "Stored numbers, captured account names, company identity, amount words and status. Browser Print / Save PDF; report units and scope retained.",
    ];
  if (/decide|pendAll|daySearch|dayStatus|toggleRow/.test(all))
    return [
      "Pending / Daybook",
      "Updated",
      "Search/date/status filtering, independent individual approval, return/edit/reject and explicit posting. Bulk approve-all is replaced by reviewing each voucher.",
    ];
  if (
    /openLedger|ledgerMode|ledgerBack|toggleReportRow|reportCategory/.test(
      all,
    ) ||
    (line >= 2640 && line < 2940)
  )
    return [
      "Reports / trial balance and account statement",
      "Updated",
      "Posted opening/debit/credit/closing and running balances; account/voucher drilldowns, MIS, 13 ratios, comparatives, FIFO ageing and reviewed notes. Missing classifications or principal allocations are shown explicitly.",
    ];
  if (
    (line >= 150 && line < 495) ||
    /expParty|incParty|GstMode|Incl|Round|Itc|voucher|addLine|postVoucher|Attachments|attachInput|openMasterFor/.test(
      all,
    )
  )
    return [
      "Vouchers / Entry, Documents, Pending and Daybook",
      "Updated",
      "Expense/income/balanced journal, reviewed master search, explicit GST/ITC/rounding/withholding, optional external reference, preview, draft, review and post. Journal tax is explicit balanced lines; evidence attaches through reviewed documents.",
    ];
  if (
    (line >= 500 && line <= 1040) ||
    /accountNature|ledgerName|Purpose|Group|openingBalance|billingAddress|shippingAddress|party|gst|tds|msme|pf|esi|dep|emp|bank|stat|glHead|glType|tlSection|tlTan|itType|itYear|SaveLedger|selectNature|updateMasterPreview|VendorNature|saveMaster|copyBilling/.test(
      all,
    )
  )
    return [
      "Master creation / reviewed reference profile",
      "Updated",
      "Reviewed classification, contacts, bank, employee and applicable GST/TDS/TCS/MSME/PF/ESI/depreciation reference fields. Opening balances are balanced reviewed journals, not edits to a master. Metadata switches do not run payroll, depreciation or statutory returns.",
    ];
  if (/number|Number/.test(all) || (line >= 4430 && line < 4590))
    return [
      "Settings / Voucher Numbering",
      "Updated",
      "Reviewed pattern/prefix/category/date/financial-year/sequence/reset controls; issue numbers on submission and retain number/version audit.",
    ];
  if (/toastLink/.test(id))
    return [
      "Inline saved-state result and current queue",
      "Updated",
      "Results appear only after database commit. No temporary prototype toast destination is required.",
    ];
  return [
    "Contextual workflow",
    "Review required",
    "This literal template control needs visual/client confirmation. Do not count it as exact parity.",
  ];
}
const rows = [];
for (const m of source.matchAll(
  /<(button|input|select|textarea)\b([^>]*?)>/gis,
)) {
  const tag = m[1].toLowerCase(),
    attrs = m[2],
    line = source.slice(0, m.index).split("\n").length;
  const attribute = (name) =>
    new RegExp("\\b" + name + '=["\x27]([^"\x27]*)', "i").exec(attrs)?.[1] ||
    "";
  const id = attribute("id"),
    action =
      /\bon(?:click|change|input|keydown)="([^"]*)"/i.exec(attrs)?.[1] || "";
  let label = attribute("aria-label") || attribute("title") || id;
  if (tag === "button") {
    const end = source.indexOf("</button>", m.index);
    label =
      plain(source.slice(m.index + m[0].length, end)).slice(0, 160) || label;
  }
  const [target, status, difference] = destination(id, action, line);
  rows.push({
    n: rows.length + 1,
    line,
    tag,
    id,
    label,
    action,
    target,
    status,
    difference,
  });
}
const buttons = rows.filter((r) => r.tag === "button").length;
const metadata = {
  source: "Ledger_Review_23-12-26.html",
  sha256: createHash("sha256").update(source).digest("hex"),
  literalControls: rows.length,
  literalButtons: buttons,
  rows,
};
await writeFile(
  output + "/Ledger-control-comparison.json",
  JSON.stringify(metadata, null, 2),
);
const csvHeading = [
  "n",
  "line",
  "tag",
  "id",
  "label",
  "action",
  "target",
  "status",
  "difference",
];
await writeFile(
  output + "/Ledger-control-comparison.csv",
  [csvHeading, ...rows.map((r) => csvHeading.map((k) => r[k]))]
    .map((r) =>
      r.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(","),
    )
    .join("\r\n"),
);
await writeFile(
  output + "/Ledger-control-comparison.html",
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ledger control comparison</title><style>body{font:15px/1.5 system-ui;color:#142e40;margin:24px}input{padding:12px;width:90%;max-width:800px}table{border-collapse:collapse;width:100%;margin-top:20px}th,td{padding:12px;border:1px solid #cbd5dc;text-align:left;vertical-align:top}th{background:#eff2f4}code{overflow-wrap:anywhere}tr[hidden]{display:none}@media(max-width:700px){table{font-size:12px}th,td{padding:5px}body{margin:8px}}@media print{input{display:none}thead{display:table-header-group}tr{break-inside:avoid}}</style><h1>Ledger controls: reference and integrated finance</h1><p>${buttons} literal button occurrences and ${rows.length} total literal controls, including JavaScript-generated templates. A template may generate many visible controls; these counts are source occurrences, not a claim that every runtime state has been clicked.</p><p>The working ledger uses two dedicated databases. Matched means the workflow exists; Updated explains a deliberate change. Manual controls and limited report engines are identified below. Tax/statutory sample values from the reference are never activated automatically.</p><p>Source inventory only: automated runtime coverage is reported separately in FINANCE_REDESIGN_VERIFICATION.md. Payroll, depreciation and filing applicability fields retain reference metadata; neither this inventory nor the original prototype establishes statutory certification, tax filing, bank reconciliation or a payroll engine.</p><label>Search controls or destinations <input id="search" type="search"></label><table><thead><tr><th>Reference control</th><th>Integrated destination</th><th>Difference and status</th></tr></thead><tbody>${rows.map((r) => `<tr><td><b>${r.n}. ${escape(r.label || r.tag)}</b><br>Line ${r.line}, ${escape(r.tag)} <code>${escape(r.id)}</code><br><code>${escape(r.action)}</code></td><td>${escape(r.target)}</td><td><b>${escape(r.status)}</b><br>${escape(r.difference)}</td></tr>`).join("")}</tbody></table><script>document.querySelector('#search').addEventListener('input',e=>{const q=e.target.value.toLowerCase();document.querySelectorAll('tbody tr').forEach(r=>r.hidden=!r.textContent.toLowerCase().includes(q))});</script></html>`,
);
console.log(
  JSON.stringify({
    literalButtons: buttons,
    literalControls: rows.length,
    unmapped: rows
      .filter((r) => r.status === "Review required")
      .map((r) => ({ n: r.n, line: r.line, label: r.label, action: r.action })),
  }),
);
