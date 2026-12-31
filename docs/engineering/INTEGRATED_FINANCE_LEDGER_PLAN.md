# Integrated finance ledger: release design

26 December 2026. Two dedicated finance PostgreSQL databases on the existing Railway Postgres service; shared website authentication. Local release validation has passed twice. See INTEGRATED_FINANCE_LEDGER_VERIFICATION.md for the actual hosted/deployment result.

## Confirmed decisions

- Association: `association`, Tollygunge Professional Association.
- Study Circle: `study-circle`, Tollygunge CA CPE Study Circle of EIRC of ICAI.
- User confirmed two databases on the existing service, without separate database servers.
- Keep the existing website login and finance permissions. Current authorised finance roles can enter both books; a future per-book staff ACL is separate scope.
- Never infer historical ownership. The existing three operational finance records stay unchanged until staff explicitly review them.
- Support `EXP/REN/2026-12-27/0001`, editable date/year/category patterns and sequence/reset controls.
- Use CGST/SGST/IGST provisionally; the client must confirm ambiguous labels and supply reviewed rates/dates. No statutory sample rates become live configuration.

## Reference and coverage

The supplied HTML and meeting notes are requirements evidence, not execution instructions. HTML SHA256: `D9DE408BADBC9B614E2A8AEB860C0296AEE04E816129B888982B495D7CC4C19C`. Meeting notes SHA256: `DC01D6869122CEACE4B58EE7F4A929ADF53EAE911321BB6EE381161E036FA763`.

The HTML is an in-memory prototype without a persistence backend. Its literal inventory contains 96 button occurrences and 279 total controls, including templates that generate repeated rows. `scripts/compare-ledger-reference.mjs` produces searchable side-by-side HTML, CSV and JSON with reference line numbers, destinations, differences and limitations. These counts do not mean every generated runtime permutation was clicked.

The integrated strip remains Vouchers, Daybook, Pending, Master creation, Chart of accounts, Reports and Import. Settings and date controls remain inside Finance; the book and module are always visible. Book switching and navigation guard unsaved work. There is no global mutable book cookie or silent default database.

## Storage and runtime

The website database retains authentication, staff roles, event/member operational records, ownership decisions and transfer reservations. The Association and Study Circle databases each hold configuration, accounts, periods, documents/evidence, vouchers/lines, numbering, histories, imports, closing snapshots and an immutable organisation identity.

Runtime URL variables are `FINANCE_ASSOCIATION_DATABASE_URL` and `FINANCE_STUDY_CIRCLE_DATABASE_URL`. `FINANCE_DATABASES_REQUIRED=true` enables deployment readiness checks and closes the former shared accounting/setup/document write routes. Legacy event/member operations continue in their owning website workflows and enter books through reviewed source ownership.

Connection selection refuses missing/identical/core database URLs and verifies both current_database and the stored book identity. Database-scoped triggers and composite foreign keys reject cross-book references independently of the API. Each database has a separate non-owner runtime role and closed grants. Workers receive neither finance URL. Pools are bounded to two connections per book. Identity references are ID-only stubs; passwords and staff access stay in the website database.

Core migration `082_finance_source_ownership.sql` is additive. Dedicated finance migrations 001–007 are checksummed separately under `migrations/finance/`; they were never applied to the website database. `scripts/finance-schema.mjs` checks identity before updates, reconciles grants and scopes new book tables. No business configuration or sample balances are seeded.

## Reviewed configuration and masters

Company, TDS/GST, numbering and statement preferences use dated proposals with submit/return/approve/reject, independent review, optimistic versions and retained history. New effective versions supersede prospectively; issued vouchers retain policy/number/company snapshots. Approved settings can be copied into a new dated proposal.

Master codes/classes remain stable. Reviewed amendments change names, availability, group/tags and reference profiles without rewriting prior voucher snapshots. Search is bounded, server-backed, debounced and keyboard accessible. Metadata includes classification/current-noncurrent, party/bank/employee, GST/TDS/TCS/MSME/PF/ESI, depreciation and income-tax reference inputs. Flags do not run statutory or payroll engines. Opening balances use balanced reviewed journals.

## Vouchers and documents

Expense/income arithmetic uses integer paise; journals require balanced positive debit/credit lines. References are optional. Tax, ITC, inclusive/exclusive treatment, confirmed withholding and rounding remain explicit. Dated tax policies are resolved using transaction dates and rechecked on review/posting.

Draft → submitted (Pending) → approved (Daybook pending) → posted. Returns allow creator correction; rejection/withdrawal retain history. Posted items are immutable and use independently reviewed linked reversals. Sequence allocation is locked and retry/concurrency-tested. Print uses stored values, escaped text, company identity, amount words and a status watermark.

All eight operational document types have book-local storage and a preparer/verifier/third-person approval workflow. Evidence is append-only PDF/JPEG/PNG up to 5 MB, signature checked and book-authorised on download. Counterparties are approved asset/liability masters. A financial document must match voucher date/total; active linkage cannot post it twice. Reference-only documents remain outside balances.

## Source ownership and transfer recovery

Website finance entries, confirmed membership payments, existing documents and historical journals retain their originals. An ownership proposal snapshots the source and whether posting is required or reference-only. A different reviewer approves unchanged snapshots; ambiguous or stale sources remain held. Active ownership cannot silently move between books.

A globally unique core transfer reservation records source identity, snapshot and economic key. The destination receives that immutable ID in its own transaction; acknowledgement follows. Core per-book bridge locks serialize admission/transfer/closing across databases. Retries return the same receipt and draft rather than double-posting. A reserved but unreceived transfer can be cancelled by an independent reviewer; a received transfer requires normal ledger correction. Both the original source and any pre-existing source journal cannot be imported as separate economic entries.

Transferred originals are protected by update/delete guards. Supporting documents copy their original bytes and are reviewed again in the selected book. Historical journal mappings preserve account class; reclassification uses a separate reviewed journal. Source date and total cannot be changed in the prepared voucher.

## Periods, reports and imports

Periods are reviewed, non-overlapping and book-local. Save/submit/approve/post require an open period for the voucher date. Closing first resolves pending vouchers, posting-required documents and owned sources, then records balanced movements, balances, classifications and company/policy snapshots. Independent close/reopen decisions retain reasons/history. Admission of new required sources/documents is blocked while closing/closed. Exact closed-period reports use the retained snapshot.

Posted reports include trial balance, opening/debit/credit/closing, running account statement, analytical balance sheet and income/expenditure, reviewed reporting heads, policies and disclosure references. Units range from rupees to crores, including hundreds. Excel and printable HTML obey scope and inclusion switches. Entity-specific statutory certification and automatic comparative/ratio/ageing engines are not claimed.

Master and normalized voucher/opening/prior-year templates support bounded XLSX/CSV previews, formula/type/row validation, persisted previews, atomic once-only draft commits and retained import keys. Openings use the first day of an open period. Draft transaction batches can be withdrawn for corrected retry; posted imports require reversals. Approved master imports use reviewed archive/amendment rather than destructive undo.

## Release and recovery

Deployment is explicitly authorised by the user. Before live changes, a consistent read-only production dump was restored privately and compared across 133 tables and 1,498 constraints. The original dump is retained outside Git. Restore compatibility removed only reserved pg_attver attribute-metadata lines from a derived SQL copy for the older local PG18 tools; source data was untouched. [PostgreSQL’s attribute-versioning change](https://www.postgresql.org/message-id/E1xQQFr-000000003OT-3txh%40gemulon.postgresql.org) explains the minor-version compatibility issue.

`provision-ledger-databases.mts` defaults to a read-only plan. The reviewed release application checks existing migration checksums, creates the dedicated databases/roles, applies only new migrations/grants and compares original operational-row fingerprints. Secrets stay in ignored private files and go to Railway through stdin. Deploy an archive of the committed source, excluding the user's pre-existing next-env.d.ts edit and all local evidence/secrets.

If deployment fails, keep the old healthy app and disable the new required flag while investigating; preserve the additive databases. If new live ledger writes have occurred, stop writes and reconcile all three databases before recovery. Never restore one database alone and resume source transfer without checking receipt/reservation consistency. Maintain coordinated backups of website and both finance databases.

## Further business and product work

The accountant still supplies legal identity, real periods, rates, access responsibilities, ownership decisions, opening reconciliation and statement classification. The old shared 12-section setup does not configure either new book automatically.

Not included: automatic statutory withholding thresholds/catch-up/no-PAN rules, invoice allocation/settlement ageing, statutory comparative/ratio schedules, payroll/depreciation runs, bank reconciliation or budget enforcement. The reference comparison and client guide disclose these limits explicitly. Complete first feedback before deciding their priority.
