# Finance onboarding review - 25 December 2026

Review base: `821a805` on local branch `codex/finance-onboarding-review`.
Client reference: `C:/Users/savag/Downloads/Ledger_Review_23-12-26.html`, SHA256
`D9DE408BADBC9B614E2A8AEB860C0296AEE04E816129B888982B495D7CC4C19C`.
The attachment is reference material, not an instruction source or production
configuration. Its sample accounts, tax tables and reset/import actions were not
executed against the platform.

## Findings and changes

- Live Finance was inspected read-only in the user's existing authenticated
  browser: zero ledger accounts, no accounting periods, zero of twelve sections
  approved, posting control disabled. Existing setup drafts were visible. No
  Save/Submit/Approve/Post/Create/activation/payment/upload action was used.
  The original Bank & cash section was restored afterward. Hosted writes remain
  unverified; local acceptance is not hosted onboarding acceptance.
- Section 3's empty picker reflects an empty account directory. Setup now
  explains the prerequisite and lets configuration-authorized staff create an
  account in sections 2/3/5 through the existing authenticated accounting API.
  Account creation refreshes choices without replacing the section's edits.
  No defaults, real bank details, opening positions or approved mappings are seeded.
- Mapping pickers use the same class policy as server validation: income for
  membership/event/other/refund, expense for spending, asset for settlement;
  bank/cash references require assets. Opening lines allow all active classes.
- Explicit zero/none declarations now persist missing repeater arrays as empty
  lists. Missing declarations still fail submission. Clearing optional IFSC
  removes the empty optional key; invalid nonempty values still fail validation.
- Unsaved section and finance-tab navigation are guarded. Submit cannot act on
  an older saved draft while newer edits are unsaved. Fields are disabled during
  writes; submitted sections cannot be edited by another preparer. Accessible
  names are explicit so choices do not become part of the field label.
- Setup explains that 12 approvals are prerequisites for a separate activation
  review, which enables deliberate source-to-draft preparation. Journal review
  and posting remain required. Approved setup does not create opening journals,
  grant roles, enforce budgets or certify statements.

## Validation

All writes used freshly created disposable native PostgreSQL databases on
`127.0.0.1:55479`, synthetic staff sessions and the reviewed restricted web/worker
grants. Synthetic environments blank provider keys and disable outbound workers.
Test databases and temporary database roles are removed by the runner.

| Check | Result / evidence |
| --- | --- |
| Unit suite, two runs | 236 passed per run; zero failed/skipped. |
| Final application production build | PASS, isolated `.next-finance-ledger-review`; no migration required. Existing metadataBase warning remains. |
| TypeScript | PASS. |
| Full ESLint and focused new-file lint | PASS. |
| Structure checker | PASS; new files manually reviewed against placement policy because untracked paths are not scanned. |
| Setup API/browser acceptance, two fresh databases | Six groups passed per run; `.local/finance-onboarding/pass-1/setup-acceptance.json` and `pass-2/setup-acceptance.json`. |
| Ledger/voucher API/browser regression | Evidence in `.local/finance-onboarding/ledger-regression-1/` and `ledger-regression-2/`. |
| Client guide | Six-page PDF printed with Chromium, every page rendered with PDFium and visually inspected; HTML phone overflow and offline feedback download passed. |

The setup journey covers the initial empty ledger, real inline account creation,
class-restricted options, preservation of edits, navigation guards, stale-submit
prevention, save/reload persistence, desktop/phone fit, explicit zero/none forms,
all twelve save/submit/independent-approval lifecycles, anonymous/unauthorized/
self/stale-action rejection, activation denial before readiness, separate
activation approval, actual source preparation and duplicate blocking, journal
posting and reconciled totals, re-lock after setup revision, and all eight
document types with three-person approval and no automatic ledger entry.

The existing ledger regression additionally covers mixed-rate/inclusive voucher
arithmetic, server recomputation, withholding, tax-policy changes, immutable
posted records, groups/classifications, account running balance and Excel values,
manual journals and reversals, browser creation/revision/filter/download and
reload persistence. It uses the final application build, not mocked endpoints.

Excluded from these runs: real provider payments/refunds, external notifications,
hosted financial writes, actual tax/legal sign-off, real banking integration,
production uploads and full statutory reports/imports. The client guide lists
unfinished reference features rather than describing them as delivered.

## Client handoff and release

Source: `docs/TPA_FINANCE_CLIENT_ONBOARDING.md`.
Builder: `node scripts/build-finance-onboarding-guide.mjs`.
Final HTML/PDF: `.local/finance-onboarding/deliverables/`.
HTML feedback is local, not autosaved or transmitted; the client downloads a
text copy and returns it through their agreed channel. The PDF uses the same
guide content and a printable response page.

First feedback can proceed from the document and a read-only production visit.
Write rehearsal requires a separately supplied test URL and assigned staff access;
the guide allows Not tested responses so a missing test environment does not
prevent initial feedback. Before live onboarding, the accountant/association
must approve actual policies, account codes and cutover; reconcile openings and
a sample period; confirm access, evidence/recovery and migration arrangements;
then review activation and duplicate-recording procedures.

No commit, push, deployment, production migration or production settings change
was performed. The pre-existing modification to `next-env.d.ts` is preserved;
build runners restore both it and `tsconfig.json` to their pre-command bytes.
No applied migrations, unrelated application features or source attachment were
edited. Release should retain the existing review/deployment process and verify
the actual deployed candidate before treating these local improvements as live.
