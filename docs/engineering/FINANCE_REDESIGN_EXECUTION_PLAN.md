# Finance redesign execution plan

User authorization: complete the ledger implementation and backend/database/frontend verification in this session. The user subsequently authorized pushing between verified slices and updating the live website. Preserve all unrelated local changes and the original review preview. Never use synthetic business writes or send messages/payments in production.

## Slice 1 — integrated finance and reference parity

Implemented in the current local source:

- Two dedicated legal books, explicit confirmed switching and unsaved-work protection.
- Focused settings, settings icon, right-aligned period selector and capsule navigation in both themes.
- All five master natures, 102 reference purposes, live classification and statutory reference fields.
- Book-position footer with real master counts, posted opening debit/credit, difference and period state.
- Organisation/customer/supplier/master imports and retained original five-family master workbooks.
- Original Expense, Income, Journal, Closing Balances and Outstanding Bills workbooks alongside standard templates, with source rows and original references retained.
- Explicit opening targets less existing carry, balanced independently reviewed posting and bill-level cutover ageing.
- Automatic TDS for FY 2026–27 with disabled starter suggestions, CA/designated-reviewer sign-off, separate PAN/TAN scopes, reviewed history, aliases, certificates, no-PAN rules, thresholds, rounding and immutable snapshots.
- Linked TDS advance/payment/exception/recovery workpapers. Catch-up is not capped or paid through a negative ordinary voucher. Recovery is independently posted before the original resumes without a duplicate deduction.
- Reviewed reversal-history reconciliation retains original deduction facts; it does not invent tax refunds.
- Mixed-rate GST, explicit supply facts, IGST/CGST/SGST, and staged RCM accrual/payment/eligible ITC journals with independently posted prerequisites.
- Shared report preview/download model, HTML/XLSX/Print-PDF, MIS, 13 ratios, comparatives, FIFO ageing, disclosures, drilldowns and temporary reporting groups. DSCR requires explicit reviewed principal-repayment classification.

The optimized local bundle passed all 61 acceptance groups in both isolated books:
`.local/finance-slice-2/run-1798651091979/acceptance.json`.
The full unit suite passed 281 tests. These are local results, not hosted acceptance.

## Slice 2 — release, additional adverse cases and final review

1. Run the scoped candidate in a clean worktree so unrelated local edits are excluded. Recheck unit/lint/type/build and selected runtime flows against that exact source.
2. Extend browser checks for automatic composer/history uploads, tax-linked reversals, retained fact downloads, temporary regrouping and original taxed journal rows. Check every changed control, persistence and downloads, not only API responses.
3. Complete a fresh reference audit. The 279 literal controls / 96 literal button occurrences are a source inventory, not a count of runtime states clicked. Keep the coverage matrix honest.
4. Publish the verified slice to the release branch, run CI, then satisfy the live release gates. Remote main was verified at `1eaffccc861604734b974c1a7e4cc023acfed161` before preparation.
5. Finish a fresh production read-only backup and isolated restore. The first dump succeeded but old local PostgreSQL 18 binaries could not restore newer `pg_attver` metadata. Acquire verified current binaries and repeat; do not bypass the failed recovery gate.
6. Rehearse the additive ownership migration on the restored copy, compare original records and migration checksums, and provision the two restricted, identity-checked finance databases. Live currently has no finance database URLs configured.
7. Release only the clean candidate through the current web/worker path, with recovery evidence and exact artifact identity. Verify public health and protected routes read-only; do not create production test vouchers or users.
8. Inspect light/dark/mobile/reduced-motion renders, run final design detection, keep the tested review preview available, and publish the final verification evidence.

## Preservation and evidence

Original preview: `http://127.0.0.1:3199`, `.next-finance-slice2`; do not overwrite its build or stop marker. Disposable QA uses 3198 and owner-checked core plus two finance databases. No production data belongs in Git.

Current source: `D:/Downloads/Workspace/TPA/app`. Scoped release worktree: `D:/Downloads/Workspace/TPA/finance-dashboard-release`. Release manifest: `.local/finance-redesign/release-files.json`. Baseline: `.local/finance-redesign/baseline/`.

Restore generated `next-env.d.ts` and `tsconfig.json` from the baseline after the final build. Related evidence: `FINANCE_REDESIGN_VERIFICATION.md`. Source reference: `C:/Users/savag/Downloads/Ledger_Review_23-12-26.html`. Canonical planning Page: https://chatgpt.com/space/page_43740dc1e87c8191a74f340d4e28d1bd.


## Release candidate verification - 31 December 2026

The scoped release production build passes. The final synthetic three-database run exercised both books through imports, independent review/posting, source/document vouchers, GST/RCM, automatic TDS, opening carry/reversals, period closing, report preview, workbook download and PDF generation. All 283 unit tests pass; lint passes. Existing production core and Association book restore rehearsals passed on PostgreSQL 18.7, preserving existing rows through all 14 additive finance migrations. Production provisioning and hosted deployment remain separate gates and are not established by local acceptance. Two retained navigation tests were updated and a Next.js hidden loading-main locator was scoped to visible content. Exact candidate CI must pass before release.
