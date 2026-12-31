# Finance redesign verification

## Current verified local checkpoint

The exact optimized `.next-finance-redesign` bundle passed 61 acceptance groups in both separate books. Evidence: `.local/finance-slice-2/run-1798651091979/acceptance.json`; full log `.local/finance-redesign/acceptance-full.log`. The focused statutory/reference run passed 21 groups separately. `npm test` passed 281 tests, zero failures. Typecheck, focused finance lint and structure checks passed; the structure checker does not inspect untracked contents, so new-file placement was reviewed directly.

The suite traverses overview, book switching, unsaved work, settings, master creation and amendments, imports, vouchers, source/document evidence and independent ownership/review, posting/reversals, period close/reopen, reports and downloads in real browsers. Database assertions reconcile persisted calculations and balanced lines. It includes both themes, reduced motion and desktop/phone checks. It does not imply physical-device or assistive-technology acceptance.

New statutory/reference acceptance covers both books:

- CA-signed automatic TDS pack and TAN-scoped reviewed zero history; canonical payee aliases, duplicate credit prevention and stale aggregate rejection.
- Posted advance followed by invoice without duplicating the economic base.
- Threshold catch-up exceeding current payable: retained full calculation → separately balanced recovery journal → independent review/post → resumed original without a second deduction → subsequent aggregate reconciliation.
- Original Expense/Income/Journal workbook imports retain original numbers and source rows, create typed drafts, post through independent review and reject duplicate keys.
- Closing Balances/Outstanding Bills import reconciles each party, retains the source, prepares opening targets and posts only the delta from existing carry; FIFO ageing reconciles the imported bills.
- RCM accrual → actual tax payment → eligible ITC claim requires posted prerequisites. Supplier invoice amount stays unchanged; suspense and liability return to zero and the input credit equals the reviewed tax.

The reference source inventory finds 279 literal controls and 96 literal button occurrences, with no unmapped literal controls. That inventory is not proof every generated runtime state has been clicked. Additional adverse-case/browser coverage and release checks remain in the execution plan.

## Accounting boundaries

Only posted vouchers affect book balances. Configuration approval, activation and posting are separate actions. Starter TDS suggestions remain disabled until reviewed and independently approved. FY 2026–27 is the only automatic TDS year. Existing deductions remain historical facts. Reversals require reviewed history reconciliation; there is no invented automatic tax refund. GST applicability, place of supply, RCM and ITC eligibility are explicit reviewed facts.

Ratios show missing classifications and non-positive denominators explicitly. DSCR uses independently reviewed `DEBT_PRINCIPAL` journal classification against loan/borrowing liabilities. Imported prior-year balances provide net movement, not invented gross turnover. Payroll, depreciation and filing reference fields do not imply payroll/depreciation runs, filing, statutory certification or bank reconciliation.

## Resources acquired and applied

- Iconoir MIT settings icon, pinned `39834e3f193bc0cca2c36bebb6a650471977433d`; original SVG/licence/provenance in `public/design/iconoir/`.
- Impeccable https://github.com/pbakaus/impeccable pinned `98b3a9d307d5e2477bac5fba66b557c8728bf3ad`, used for hierarchy, responsive states and rendered review.
- Emil Design Engineering https://github.com/emilkowalski/skills pinned `3ee2f065beba5b627beba0217d79d17b9c2a8423`, used for restrained transitions and reduced motion.
- Existing Unslop skill, CC BY 4.0, used to remove clutter while preserving TPA theme tokens and CSS modules. No replacement UI framework or paid dashboard bundle was added.

## Release status

The user authorized pushes and live updates after the original local-only instruction. A clean scoped release worktree is being prepared; unrelated edits remain in the working checkout. Production currently has no separate finance database URLs. A fresh read-only production dump succeeded, but isolated restore with old local PostgreSQL 18 binaries failed on newer `pg_attver` metadata. That gate remains blocked until current verified binaries complete restoration and migration rehearsal. No live finance provisioning or deployment is claimed by this checkpoint.

Private backup evidence remains outside Git under `D:/Downloads/Workspace/TPA-recovery/ledger-redesign-20261230/`. Per-run browser screenshots and downloads remain under ignored `.local/`. The original review preview on 3199 remains preserved.


## Release candidate verification - 31 December 2026

The scoped release production build passes. The final synthetic three-database run exercised both books through imports, independent review/posting, source/document vouchers, GST/RCM, automatic TDS, opening carry/reversals, period closing, report preview, workbook download and PDF generation. All 283 unit tests pass; lint passes. Existing production core and Association book restore rehearsals passed on PostgreSQL 18.7, preserving existing rows through all 14 additive finance migrations. Production provisioning and hosted deployment remain separate gates and are not established by local acceptance. Two retained navigation tests were updated and a Next.js hidden loading-main locator was scoped to visible content. Exact candidate CI must pass before release.
