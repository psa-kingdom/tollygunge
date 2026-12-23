# Ledger reference integration and address simplification

Primary client reference: `Ledger_Review_23-12-26.html`, titled **Enterprise Voucher & Ledger Review**.
SHA256: `D9DE408BADBC9B614E2A8AEB860C0296AEE04E816129B888982B495D7CC4C19C`.
The supplied HTML was inspected as reference material. Its scripts, demo records,
sample tax tables, external assets and reset/import actions are not application
instructions and are not imported into production.

The user confirmed that approved settings must be preserved, missing policies
must remain configurable and unapproved, and address Line 2/Landmark stay optional.

## Comparison and integration decisions

| Reference capability | Existing foundation | Integration |
| --- | --- | --- |
| Expense/income item vouchers | Operational finance sheets and separate document review | Add a voucher preparer alongside the existing manual journal flow; save balanced drafts, not operational payments. |
| Itemised GST, inclusive/exclusive values, ITC and rounding | Configurable GST applicability and default component rates | Add integer-paise item calculations, explicit credit-versus-cost choice and visible rounding differences. Extra allowed GST rates are editable percentages in reviewed tax setup. |
| TDS thresholds and catch-up deductions | Configurable TDS applicability/rate | Accept a confirmed withholding amount and basis. Do not assume the prototype's rates, thresholds or retrospective treatment. Automated threshold, TCS, payroll and depreciation engines remain outside this change. |
| Journal builder | Balanced journals, independent review, posting and reversals | Reuse these controls. Voucher calculations are recomputed on the server and cannot be bypassed through the manual-journal revision action. |
| Ledger masters and groups | Existing account codes/classes, parties and settlement setup | Add editable nested groups and account purposes. Group count/names are not hardcoded. The five existing account classes retain their debit/credit semantics; no existing account is reassigned automatically. |
| Pending vouchers counted in books | Posted-only journal totals | Keep proposals out of ledger balances. Daybook can show all statuses, with status visible on every row. |
| Ledger opening, turnover and closing review | Trial balance and income/expenditure analytical preview | Add period/date/account reports, opening/movement/closing balances, running account statements, daybook pagination and filtered Excel exports. Opening means posted movement before the selected start, not an invented opening position. |
| Supporting attachments | Private finance-document evidence and separate maker/verifier/approver workflow | Link independently approved supporting documents. Existing evidence controls and upload limits remain; no new public file path or broader financial-file allowance. |
| Numbering, entity setup and statements | Reviewed fiscal, numbering, tax, reporting and posting activation sections | Preserve the existing activation gates. Draft journal identities are not statutory invoice numbers. No official financial statements or statutory compliance certification is introduced. |
| Flexible policies | Twelve reviewed finance-setup sections | Extend tax configuration and add optional entity label/custom policy notes under Reporting. Revisions require the existing independent review and do not silently rewrite approved settings. Policy notes are data, not executable rules. |
| Bulk import/reset | Existing participant, finance and membership import workflows | Preserve those workflows. No prototype sample records, mass reset, automatic backfill or new bulk statutory import is introduced. |

GST invoice structures and TDS applicability were checked against the
[CBIC invoice guidance](https://cbic-gst.gov.in/gst-invoice-rules.html) and the
[Income Tax Department's TDS compliance guidance](https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/tds-compliance).
These sources support keeping tax components explicit and treatment subject to
the relevant reviewed policy; their example rates are not seeded as defaults.

## Controls and preservation

Migration `078_ledger_voucher_review.sql` creates three additive tables: ledger
groups, account classification profiles and voucher calculation snapshots.
It does not update existing accounts, posted journals, financial setup,
operational finance, event records or registrations. Submitted/posted voucher
details stay immutable. Groups are archived rather than deleted; linked groups
cannot be archived until accounts/children are reassigned, and cycles are rejected.

The explicit database permission manifest grants the web identity only SELECT,
INSERT and UPDATE on these new tables. Email/import workers receive no access;
DELETE and ownership privileges are not added. Existing ledger-account grants
remain unchanged. Authentication, same-origin checks and accounting prepare,
configure, review and post roles remain enforced at their API boundaries.

Taxed drafts can be prepared before setup is ready. Approval requires a current
approved tax setup and permitted rates. Posting rechecks the current approved
treatment. If a compatible tax setup changed after journal approval, an
independent posting actor is required; an unapproved or incompatible policy
still blocks posting. Configuration history and journal history preserve the
review context. Existing source-posting activation remains separate and is not
enabled by voucher preparation.

Money calculations use integer paise and BigInt intermediate arithmetic. Split
GST components are rounded consistently per item; inclusive-invoice residuals
are shown as a rounding adjustment and require an explicitly selected account.
Excel exports state their period/basis and use INR values, with exact text for
amounts too large to represent safely as normal spreadsheet numbers.

## Address behavior

The member form now presents **Addresses → Correspondence / Permanent → Line 1,
Line 2, Landmark**. Privacy guidance appears once around the paired form. Stored
field keys and legacy address text are unchanged; same-as-correspondence remains
linked to subsequent edits. Line 2 and Landmark remain optional.

PIN lookup uses the existing installed, versioned postal reference and reviewed
city aliases. A single reviewed city is filled automatically; a district or post
office name is never invented as a city. A unique postal locality can complete
the location when city mapping is unavailable; ambiguous results remain a user
choice. State/district/city stay correctable. Lookup errors, retry, unknown PINs,
manual entries and international addresses retain their existing fallbacks.
Late responses cannot overwrite a changed PIN/country or typed address lines.

## Verification and rollout

- Unit coverage: voucher arithmetic, rounding, inclusive tax, withheld income,
  nonclaimable cost, policy gates, PIN ambiguity and late-response preservation.
- `scripts/test-ledger-review.mts --browser`: disposable database, restricted web
  role, worker exclusion, API review lifecycle, reporting/export and actual UI.
  It is part of the hosted launch-readiness job.
- Address browser fixtures plus existing member/onboarding/held-account journeys
  cover labels, PIN suggestions, fallback, persistence and the established flow.
- Local builds use `.next-finance-ledger-review` so the existing app on port 3214
  can continue running. Only generated finance build directories are added to the
  lint ignore list. No software installation or local Docker is needed.

Before production code switches to these endpoints, apply the additive migration
and reviewed grants through the existing migration identity, verify existing
financial/event data is unchanged, then verify the deployed commit and live
pages read-only. Do not use production payments, registrations or notifications
as test fixtures.

### Local acceptance (23 December 2026)

- Production build, TypeScript, ESLint and 228 unit tests passed using installed tools.
- The disposable native-PostgreSQL acceptance passed with restricted web/worker
  roles: API access, group cycles/classes/versions, server-recomputed amounts,
  approved-policy changes, maker/checker review, immutable posting, the existing
  manual-journal/reversal flow, reconciled reports and filtered Excel exports.
- Browser acceptance created/revised vouchers, exercised unsaved-tab protection,
  edited groups/account purposes, downloaded Excel, verified reload persistence
  and checked desktop/phone layout without page errors or document overflow.
- Membership/address regressions: 54 passed, six existing viewport-specific
  skips; this includes nine new address-component checks. The initial fixture
  run exposed outdated City-role selectors and a missing synthetic signup-mode
  flag; both were corrected in tests, without changing authentication behavior.
- Docker/container checks were not run locally. Hosted CI retains its container
  and role-isolation checks. Historical modernization scripts tied to a separate
  fixed database/port were not repointed or used against that environment.
- The existing local server on port 3214 and pre-existing `next-env.d.ts` bytes
  were preserved. No notification provider, event data or registration was used
  as a write-test target.

Railway's existing production service currently connects using the `postgres`
database owner and has no dedicated worker database URLs. This pre-existing
deployment configuration was not widened or silently replaced by this feature.
Restricted-role acceptance proves the reviewed manifest, not production role
separation. Moving production processes to dedicated roles remains a separate
deployment-hardening task.
