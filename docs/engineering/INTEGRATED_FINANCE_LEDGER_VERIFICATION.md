# Integrated finance ledger: foundation verification

## Resumed comparison checkpoint — 26 December 2026

### Narration transcribed and stage review completed

This supersedes the earlier audio-unavailable checkpoint below. Local Faster
Whisper base/int8 produced the full timestamped machine transcript; retained
JSON includes confidence metadata. The video itself stayed local during speech
recognition. The first decoder attempt hit a PyAV compatibility error; decoding
to 16 kHz PCM with the existing local FFmpeg tool resolved it. Model/tool files,
audio and transcript remain ignored under `.local/`.

See [spoken requirements and stage checklist](FINANCE_REFERENCE_STAGE_CHECKLIST.md).
Technical names and unclear phrases are not certified verbatim. No tax rates or
legal section mappings were adopted from uncertain speech.

Changes after transcription: optional reviewed entity type; voucher entry and
server preview alongside each other on desktop, stacked below 1100px; preview
debit/credit columns fit without horizontal clipping. The supplied screenshots
and original HTML control inventory guide the hierarchy. Local-file browser
navigation remains blocked; no browser policy workaround was used.

Final visible automated rehearsal: all 13 acceptance groups passed, including
both book labels, cleared date filters, no cross-book voucher rows, optional
invoice field, independent review/posting, masters/chart of accounts, settings,
reports, exports and imports. Twelve numbered stage screenshots are retained
under `.local/ledger-release/live-1798278253920/`; acceptance.json is the receipt.
The final preview screenshot was visually inspected and both amount columns
are visible. Build/TypeScript, 11 focused ledger tests, targeted ESLint, indexed
structure and diff whitespace checks passed. The earlier 247-test full-suite
pass is historical; it was not rerun for this visual/configuration batch.

The runner cleaned only its disposable databases/roles and stopped its server.
These are local synthetic results, with no deployment/push or real transaction.
Remaining reference gaps include automatic threshold/catch-up withholding,
PAN extraction, statutory statement/comparative/ageing engines and individual
untested prototype permutations; see the checklist rather than claiming every
one of the reference's 279 literal controls is accepted.

### Organization clarity and visible rehearsal follow-up

Owner supplied five reference screenshots and a narrated recording. The reference
models one company; the application retains two independently scoped books.
No company identifiers, tax rates or ownership facts from those example screens
were adopted as either organization's policy.

Finance entry now explicitly asks which organization is being used. Both choices
identify Association/Study Circle books, and the active workspace retains that
label beside the full organization name. Switching organizations clears report
dates and old period options instead of carrying the former organization's
selection into the other workspace.

Added local-only `--live-review` to the disposable acceptance runner. It opens a
visible browser with paced actions and writes a unique ignored evidence folder;
it refuses the hosted-rehearsal combination. The visible run passed all 13 groups,
including active-organization labels, cleared dates after switching, no sibling
voucher leakage and desktop/mobile journeys. Evidence:
`.local/ledger-release/live-1798277276716/acceptance.json` and screenshots.
Production build/TypeScript, lint and structure checks passed for this update.
The 234.87-second reference recording was reduced from 260 MB to an ignored
3.45 MB working copy after the original upload timed out. Frames inspected at
0/25/30/55/80/105/130/155/180/205/230 seconds cover company setup, numbering,
statement preferences/print, voucher GST/TDS preview, pending review, masters
and import. Its audio track is present, but the active model cannot perceive
audio results and no local-file transcription tool is available. Narration is
UNVERIFIED; request a transcript/spoken requirements rather than infer speech
from screen actions. Do not treat reference statutory labels/rates as adoption.

The active work remains on `codex/integrated-finance-ledger`, with earlier
uncommitted implementation preserved. The supplied reference is
`Ledger_Review_23-12-26.html`; its existing control inventory remains a coverage
map, not proof that every control was exercised live.

- Current unit suite: 247 passed, zero failures. Focused ledger suite: 11 passed.
- The two-book isolated acceptance runner first reproduced a Daybook timing
  failure after posting. Search/status controls could change while the posting
  refresh was still in flight. These controls now remain disabled until that
  action finishes. No financial calculation or approval policy changed.
- After rebuilding, all 13 acceptance groups passed, including the original
  failing browser journey. A second successful run also waits for the actual
  reports table before capturing desktop evidence. Desktop and phone captures
  were visually inspected. Evidence: ignored `.local/ledger-release/pass-1/`;
  previous successful and failed evidence was copied to dated sibling folders.
  Old failure files in pass-1 are historical; acceptance.json records the latest
  successful run.
- Next production build, TypeScript, lint, structure check and diff whitespace
  check passed. Structure verification covers indexed paths only.
- The visible side tab reached the isolated staff login. The automatic runner
  performed its own authenticated browser journeys; these were not entered in
  that visible tab. The disposable runner stopped its server and cleaned only
  its own generated test databases/roles on completion.
- Live reference comparison remains incomplete: browser URL policy blocked the
  local file URL. Do not serve or open it through another browser surface as a
  workaround. Obtain a permitted reference preview or screenshots from the
  user before claiming visual parity. Refero online research returned inactive
  subscription; existing reference, supplied requirements and bundled craft
  guidance remain the current design basis.

Next: complete the visible reference/implementation comparison for each module,
record differences and exercise uncovered controls. Preserve the release gates
below; synthetic acceptance does not authorize production changes.

25 December 2026. Local foundation; full integration and production release remain incomplete.

Branch: `codex/integrated-finance-ledger`. Base: `1eaffccc861604734b974c1a7e4cc023acfed161`.
Changes are local and uncommitted. No push, production migration or deployment
was performed for this larger ledger implementation. This report does not
re-certify the current hosted finance service.

## Implemented behavior

The new Finance entry offers Association and Study Circle books using the same
staff session. Its strip follows Vouchers, Daybook, Pending, Master creation,
Chart of accounts, Reports and Import. Settings and dates stay within Finance.
All new requests specify the book explicitly; IDs and constraints retain book
ownership. Existing staff finance permissions currently apply to both books.

Migrations 082-085 add reviewed dated configuration, working accounts, vouchers,
lines, sequences, immutable histories, import previews and master amendments.
Legacy records are preserved without guessed ownership or duplicated balances.
The existing shared workflows remain accessible through a named entry. Their
setup approvals do not activate or configure the new book tables.

Settings and masters use independent draft/submission/review. Vouchers use
draft, submitted, returned, approved, posted and rejected states. Approved
vouchers appear in Daybook pending. Report balances include posted lines only.
An independent reviewer can return an approved, unposted voucher for correction,
including when a subsequently approved dated tax policy blocks stale posting.
Issued numbers and their reviewed numbering snapshots survive corrections.
Posted entries use exact linked, reviewed reversals; original rows stay immutable.

Reports use integer-paise totals and exact presentation conversion. Company
identifiers, units and precision come from the applicable approved settings;
explicit unit overrides flow into exports. Account exports include entries and
running balances. The reports are analytical reviews, not a complete statutory
statement pack. Master workbooks create reviewed drafts through a stored,
validated preview; they do not import historical vouchers or prior-year data.

## Verification and evidence

All database/browser rehearsals use separate freshly created loopback PostgreSQL
databases, restricted web/email/import roles and fictional identities and amounts.
Provider credentials are excluded. The runners drop their disposable databases
and roles and stop their servers after completion, including failures. They do
not use production transactions or send client messages.

| Check                                | Result and scope                                                                                                                                                                                                                                    |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit tests                           | `npm test`: 244 passed, 0 failed, repeated twice against the final domain rules. Includes existing accounting arithmetic, finance setup, access and the new book/date/numbering/units/configuration rules.                                          |
| Two-book acceptance                  | `scripts/test-ledger-book-configuration.mts`, repeated on two fresh databases: all eight acceptance groups passed. API, SQL constraints and real browser journeys are included.                                                                     |
| Existing ledger regression           | `scripts/test-ledger-review.mts --browser`, repeated on two fresh databases: six groups passed each time, including original journals, reversals, groups, reports and desktop/phone behavior.                                                       |
| Existing 12-section setup regression | `scripts/test-finance-onboarding.mts`, repeated on two fresh databases: six groups passed each time, including empty-account recovery, all 12 approvals, separate activation, posting and eight operational document types with distinct reviewers. |
| TypeScript and build                 | `npm run typecheck` and the Next production build passed. The existing metadataBase warning remains; this change does not add a public-origin configuration. No new worker entrypoint or provider integration was introduced.                       |
| Lint and placement                   | `npm run lint`, `npm run check:structure` and `git diff --check` passed. Untracked source destinations were checked separately against the same placement policy because the standard structure check only scans indexed paths.                     |
| Client document                      | Standalone HTML and three-page PDF generated twice. Offline feedback download and phone width checks passed. All three PDF pages were rendered with Poppler and visually inspected; the exact final PDF renders match the inspected images.         |
| Preserved local edit                 | The pre-existing `next-env.d.ts` edit retains SHA256 `0F70629890B72A0A82E91972CC032C04B658B26C265373CB711CF576BFBF8FCC`. Temporary Next changes to `tsconfig.json` were restored by the isolated wrapper.                                           |

The book acceptance includes:

- Anonymous/unassigned-role denial, missing/forged book context, cross-book IDs,
  restricted worker grants, SQL cross-book line/configuration-history rejection,
  independent review, stale versions and immutable approved/posted history.
- Both books' configurations and masters, return/revision, dated replacements,
  optional invoice references, exact arithmetic and report reconciliation.
- The confirmed `EXP/REN/2026-12-27/0001` pattern, concurrent issuance, per-voucher
  categories, immutable numbering snapshots, dated rate boundaries and recovery
  when a policy changes before posting. All tax values are synthetic inputs.
- Exact linked reversal cancellation and duplicate reversal denial; archival
  excludes masters from new use while retaining historical identity/balances.
- Company-specific exports, report units/precision, account statement exports,
  master template/upload/preview/atomic commit, cross-book denial and retry safety.
- A real browser preparing, saving and submitting a voucher; another identity
  approving and posting through Daybook pending; persistence, unsaved-change
  protection, tagged search, clearing server search, master amendment submission,
  settings/report navigation, book switching and absence of runtime page errors.
- Desktop and 390-pixel phone layouts. Wide account tables scroll within their
  containers; the two-column amount summary remains readable within the screen.

Local evidence is under `.local/integrated-finance-ledger/` (ignored, not part of
the release): `configuration-1/acceptance.json`, `configuration-2/acceptance.json`,
both configuration screenshot sets, `final-books-rehearsal.json`,
`legacy-ledger-1/`, `legacy-ledger-2/`, `legacy-setup-1/`, `legacy-setup-2/`,
`final-rehearsal.json`, `rendered-guide/` and `deliverables/`.
Earlier failed-attempt screenshots/logs may remain in these local directories;
the final successful acceptance JSON and final rehearsal exit codes identify the
completed runs. The source runners are the reproducible acceptance specification.

## Remaining release gates

This foundation is not the completed import/integration of the full client
reference. Deployment is held for concrete engineering and business inputs:

1. Implement and rehearse reviewed historical/source/document ownership and the
   complete event/membership/document-to-book paths. Assign no ambiguous history
   solely from names or amounts. Keep original IDs and financial reconciliation.
2. Add book-specific open/closed periods and posting cutover controls. Reconcile
   approved opening entries and a sample period independently for each book.
3. Complete the required accountant-approved classifications, statement schedules,
   notes/comparatives/ageing/ratios and controlled historical imports. Statement
   layout is currently a reviewed preference, not a statutory layout engine.
4. Confirm tax references/components/effective dates, company identifiers,
   numbering starts/resets and staff access responsibilities. Automatic statutory
   TDS threshold/catch-up calculations, bank reconciliation and budget enforcement
   remain further work; recorded configuration must not be represented as their
   implementation.
5. Prepare production recovery evidence, rehearse additive migrations and grants,
   verify pre/post financial fingerprints and perform hosted acceptance. Local
   synthetic success does not establish provider, real-client or hosted behavior.

The first-feedback document can be shared for workflow and business-input review
before these release gates are complete. It explicitly states its pre-release
status and allows practical tasks to be marked Not tested without blocking a reply.
