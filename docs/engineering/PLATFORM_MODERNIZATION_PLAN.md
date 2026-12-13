# TPA platform modernization — living plan

Status: active implementation, 13 December 2026. Branch: `feature/ishan-test`. Update this document when evidence or scope changes. This plan does not authorize a production release.

## Product and users

Tollygunge Professional Association connects professionals, business leaders, entrepreneurs, and emerging practitioners through membership, learning events, shared knowledge, and association governance. The architecture and functional specification describe a multidisciplinary association; the live homepage also has CA-specific membership copy. Treat eligibility and professional categories as policy questions, not visual assumptions.

| Audience | Primary journey |
| --- | --- |
| Visitor or prospect | Understand TPA, explore events/resources, inquire, subscribe, join |
| Member or applicant | Maintain profile and application, inspect payment instructions/receipts, manage event participation and inquiries |
| Membership reviewer | Review applications, verification, member records, invitations and imports |
| Event operator | Publish events, manage registrations, participants, check-in and promotion |
| Editor and communications operator | Control public content, media, campaigns, inbox and inquiry follow-up |
| Finance operator and approver | Manage instructions, submissions, approvals and reports with separated duties |
| Administrator | Manage plans, staff access, audit, reports and operational health |

## Evidence and interpretation

- **Verified in source:** Next.js App Router/React/TypeScript, PostgreSQL migrations 001–070, Better Auth, permission-gated staff API routes, private media/document paths, background email/import workers, public/member/admin routes, and synthetic admin preview.
- **Verified in hosted UI, read only:** Public home, About, Governance, Membership, Events, Resources, Contact and Join routes; authenticated staff Overview, Members, Events, Publishing, Communications, Finance, Settings and Reports. Staff overview showed real operational counts and attention items. No production record was changed.
- **Documented intent:** `FUNCTIONAL_SPECIFICATION.md`, `ARCHITECTURE.md`, `engineering/TECHNICAL_ARCHITECTURE.md`, feature acceptance documents, and release runbooks describe workflow boundaries and earlier verified slices.
- **Historical or potentially stale:** `PROJECT_MAP.md` and `IMPLEMENTATION_STATUS.md` include preview/payment/provider statements from October. November release notes and the 70 migrations show later capabilities. `FINAL_LAUNCH_GATE.md` says full launch was not ready as of 11 October; that is a dated gate, not a current production incident report. Revalidate every such claim against current source and isolated tests.
- **Not yet verified:** The member journey in an authenticated member account, current hosted write outcomes, actual association policies, narrow-screen live rendering, and provider delivery. Production is deliberately read only for this project.

## Route and capability inventory

| Product area | Current routes / implementation | Modernization disposition |
| --- | --- | --- |
| Public identity | `/`, dynamic `/about`, `/governance`, `/membership`, `/events`, `/resources`, `/contact`, `/blogs`, `/media` | Redesign information hierarchy and visual system while retaining published content, SEO and links |
| Public action | `/join`, `/signup`, `/login`, inquiries, newsletter, event registration/details | Clarify each action's real state; preserve validation, consent and server contracts |
| Member | `/member`, application, events, inquiries, payments, settings, security, account/profile | Integrate into same brand system; verify actual member flows with isolated data |
| Staff overview/reports | `/admin`, `/admin/workspaces/reports` | Useful summary-to-record navigation; chart only historical data actually available |
| Community | members, verification, onboarding, CRM, communications | Rework dense tables, review paths, drafts, status communication and responsive controls |
| Events | events, event operations, nested event payment details, historical imports | Preserve capacity/check-in/payment boundaries; improve calendar, detail and roster flows |
| Publishing | content, `/admin/content/[id]`, media, resources, governance | Preserve draft/published snapshot and permissions; improve editorial navigation and preview |
| Finance/settings | payments, payment-details, membership-plans, access, onboarding-email | Improve context and review affordances; preserve dual-role and payee confirmation controls |
| Preview | `/preview/admin/**` | Keep visibly synthetic and separate from protected acceptance |

Source inventory: `src/app`, `src/components`, `src/domain/staff-navigation.ts`, `src/app/admin/workspaces/[workspace]/page.tsx`, and `docs/engineering/ADMIN_UI_AUDIT.md`. The staff route dispatcher contains legacy `imports` and `website` paths and rejects `flyers`; navigation exposes a smaller current set. Confirm which legacy paths should remain before restructuring.

## Findings and gaps

1. **Identity and copy:** Association positioning is broad, while the current homepage membership section addresses three CA cohorts. Confirm the actual approved membership eligibility and category language before rewriting policy copy. The current public events feed exposes test-labelled events; content governance and publication review need investigation, without deleting live records during discovery.
2. **Visual consistency:** The hosted admin uses a dark horizontal header and form-heavy report view. Earlier local edits improved the shared shell and Overview, but protected module interiors remain heterogeneous. The live public and staff experiences do not yet read as a mature unified system. The previous admin preview is not evidence of protected-workspace completion.
3. **Information architecture:** Staff navigation groups work by domain, while the hosted UI shows a compact seven-item top level with secondary navigation. Some routes are nested or available only through workspaces. Audit reachability and active context for all permission sets.
4. **Analytics:** Overview has useful current counts and recent activity. Reports offer datasets, filters and presets. Historical series are not in the dashboard payload; avoid invented trends or financial charts. Define each metric and its destination before adding visualization.
5. **Workflow maturity:** Membership, event, publishing, finance, communications and access have real server-backed functionality. Improve task context and error/empty states rather than replacing it with decorative mock screens. Awards have no route/data model in this checkout and remain a product proposal pending an actual process definition.
6. **Docs and verification:** Older architecture/status notes conflict with newer releases. Current implementation needs a route-by-route acceptance register linked to actual tests and screenshots. Existing tests are substantial, but a successful typecheck or preview alone does not establish user experience quality.
7. **Local environment:** An isolated loopback PostgreSQL cluster, Git-ignored `.env.local`, synthetic administrator and mail sink are now configured. Authenticated member and staff write-flow acceptance still requires route-specific disposable fixtures. Never point a development runtime at Railway production data.

## Product decisions and constraints

- Keep application, payment, membership, professional verification, invitation delivery and public publication as independent states. Do not infer one from another.
- Preserve permission enforcement in server routes and services. Navigation visibility is presentation only.
- Preserve private documents and short-lived authorized downloads; never put application media into public editorial paths.
- Treat registration, attendance, TPA learning records and external accreditation as distinct.
- Preserve draft/published snapshots, audit history, optimistic versions, finance approval separation, payee confirmation and held invitation controls.
- Do not invent fee levels, eligibility, refund rules, renewal rules, awards criteria, or accredited learning policy.
- Keep existing public content and SEO discoverability during visual migration; editorial changes should go through the real CMS workflow.

## Design direction

Create a single TPA design language with a credible Kolkata association character. The December approved references replace the earlier teal proposal: use the Admin Login for brand and color, the TPA Component Language for controls, and the Executive Dashboard for analytical hierarchy. Deep navy navigation, royal blue action, crisp white surfaces, cool neutral backgrounds, restrained gold identity details, and semantic status colors are now the design lock. Public pages may use expressive composition and imagery; staff pages should prioritize legible density and rapid movement from summary to record. Avoid repeated oversized cards, excessive whitespace, and color alone as status.

Centralize semantic tokens for type, spacing, color, surface, border, focus, motion and status. Build reusable page headers, subnavigation, filters, tables, detail panels, empty states, confirmations and chart shells. Keep module-specific layouts where the work differs. Motion should explain navigation or state changes, respect reduced-motion preferences, and never delay core actions. Maintain light/dark/system semantics already present in the portal.

## Execution sequence

The user's latest seven-stage specification supersedes the phase order below. The required order is: style and route audit; central identity; shared component system; six representative functional experiences; rendered desktop/laptop/tablet/phone visual review and user acceptance; broad route migration; legacy cleanup and final validation. Stage 6 must wait for the Stage 5 visual acceptance checkpoint. Current checkpoint evidence is tracked in `DESIGN_CHECKPOINT.md`.

| Phase | Deliverable | Dependency / acceptance |
| --- | --- | --- |
| 0. Preserve and baseline | Feature branch, worktree status, source/live inventory, dated gaps, baseline checks | `feature/ishan-test` exists; current uncommitted work is preserved; no remote push or production change |
| 1. Foundation | Design tokens, shared shells, navigation, form/table/status primitives | All role-based links reachable; keyboard, focus, responsive navigation and reduced motion work |
| 2. Operational staff | Finish Overview/Reports, then Members/Verification/Onboarding, Events, Publishing, Communications/CRM, Finance/Settings/Access | Each protected route and nested view uses real data/services; dialogs/forms/tables tested with isolated records |
| 3. Public and member | Public homepage and secondary pages, account and member flows | Real published content/links remain; application and payment states are unambiguous; mobile and SEO checks pass |
| 4. Meaningful expansion | Address confirmed gaps from usability and data-flow review | Business rules and migration design approved where needed; no speculative awards/finance automation |
| 5. Staging review | Isolated database and accounts, synthetic/sanitized data, migration rehearsal, visual/regression evidence | Reviewable staging or local preview without production writes; explicit approval before merge or deployment |

The ordering can change as dependencies emerge. Complete one domain's protected routes, forms, details, empty states and responsive behavior before claiming that domain modernized. Update this plan with actual completion evidence.

## Verification gates

- Baseline and each milestone: `npm run check:structure`, `npm run typecheck`, `npm run lint`, `npm test`, and a production build when the environment permits.
- Isolated database tests and HTTP tests with disposable PostgreSQL, synthetic identities, mail sink and no production service credentials. Apply and rollback new migrations in isolation.
- Browser inspection at desktop, laptop, tablet and phone widths for public, member and all permission-relevant staff workspaces, including details, forms, overlays, loading, empty, error, focus and hover states. Test light/dark/system and reduced motion.
- Security regression: anonymous/member/staff route boundaries, API permissions, CSRF/origin checks, private media, audit, version conflicts, and finance/invitation/publishing controls.
- Report evidence by route and behavior. Do not label untested workflows complete.

## Production safety and review

Railway's `tpa-web` production service was inspected read only and tracks GitHub `main`; the local feature branch does not auto-deploy it. Do not push until branch/deployment triggers are rechecked. Do not merge, deploy, alter production configuration, or run migrations against production without explicit user approval. Keep secrets and real records out of Git and staging fixtures. Prepare backup, migration, health, smoke and rollback steps before any later release proposal.

## Open questions

1. What is the authoritative member eligibility/category policy: the broad multidisciplinary charter, the current CA-focused homepage cohorts, or a newer approved policy?
2. Are test-labelled public events intentionally published for demonstration, or should editorial owners review them through the normal publishing process?
3. Which real member roles/accounts can be used for read-only journey inspection, and can an isolated staging database and mail sink be provisioned?
4. Which of the documented pending policy/provider gates have since been formally resolved? Validate from authoritative owners before activating related workflows.
5. Is there an approved awards/recognition process, or should it remain outside the initial modernization scope?

## Progress log

- 12 Dec 2026: Preserved pre-existing admin redesign edits on `feature/ishan-test`; inspected docs, source routes/permissions, Railway deployment target, live public pages and authenticated staff navigation read only. No production mutation, push or deployment.
- Existing local admin shell/Overview edits predate this plan. They are work in progress, not accepted as full admin modernization. Reassess them against this plan before building further.
- 12 Dec 2026 verification: repository structure, typecheck, and lint passed. The unit suite passed 200/201 tests; the single failure was Git's temporary-directory ownership check in this Windows sandbox, and that test passed when `safe.directory=*` was supplied to that test process only. A preserved admin CSS selector caused a real parse failure and was repaired. Next's Webpack production build then compiled, typechecked, generated pages and completed successfully. The default Turbopack build remains blocked by Windows sandbox denial when creating a dependency junction.
- 12 Dec 2026 implementation: selected and documented the provisional visual direction; rebuilt the real staff shell palette/navigation and shared workspace surfaces; replaced the Overview metric tiles with a compact analytical grid. Rendered the built synthetic preview in the local browser at desktop and phone widths, verified navigation expansion and content reflow, and fixed a global button style conflict exposed by the light screenshot. This is foundation evidence, not protected-module acceptance. A host-local standalone server made browser inspection reliable; copy `.next/static` into `.next/standalone/.next/static` after each build.
- 12 Dec 2026 environment: no pre-existing local PostgreSQL installation or container runtime was available. A workspace-local PostgreSQL 17.12 cluster was created from the official ZIP after SHA-256 verification. All 70 migrations applied to `tpa_modernization` on loopback, and `npm run test:db` passed 5/5. A synthetic administrator signed into the real admin route. See `LOCAL_MODERNIZATION_QA.md` for the exact setup and remaining fixture limits. No production credentials or records were used.
- 12 Dec 2026 protected-route visual review: Members, Events, Publishing, Communications and Finance rendered against the isolated database. The event creation dialog opened and closed without saving. The live-data shape exposed an eight-metric grid gap and desktop member-table overflow; those layout defects were corrected in source. This is a route review, not full acceptance of every workflow or state.
- 12 Dec 2026 isolated portal acceptance: 66 browser cases passed in the first broad run; eight failures identified duplicate Settings headings, a missing Participants heading, and an unintended redirect from ordinary member profiles. These source issues were corrected. The broad run also exposed three recent tables missing from the web-role rehearsal allowlist; least-privilege access was added after checking their API use. A focused rerun passed participant permission boundaries and staff workspace layouts at desktop, tablet and phone widths. The remaining failures exposed an outdated assertion that treated the vertical rail as page header height and a missing active navigation state for the member Profile route; both were corrected. A second focused rerun passed the complete route sweep at 320, 390, 768, 1024 and 1440 pixels in light and dark mode, plus member profile checks at desktop, tablet and phone widths (4 passed, 2 route-sweep viewport duplicates skipped). The updated standalone preview is running on loopback and the real Members page was visually inspected. No hosted database or external provider was used.
- 12 Dec 2026 broad portal regression: after removing obsolete generated `.next` output to restore disk headroom, the complete isolated portal browser suite passed with 74 passed, 28 expected viewport skips and zero failures. The previous rerun had two environment errors (`ERR_NETWORK_IO_SUSPENDED` and Playwright trace `ENOSPC`) under low disk space; neither recurred with free space restored. The real local Members page and expanding left navigation were visually checked in the browser. This validates the current portal milestone, while the route inventory and workflow-specific acceptance still govern the remaining modernization work.

## 13 December 2026 stakeholder alignment and finance priority

The current executive dashboard composition is accepted as the foundation for refinement. This supersedes the earlier Stage 5 visual hold in this plan and `DESIGN_CHECKPOINT.md`. Preserve the existing primary information architecture: the staff navigation exposes seven top-level groups (Overview, Directory, Events, Publishing, Communications, Finance, Settings), with nested workspaces. The stakeholder prototype's 13 menu buttons are an illustrative grouping, not a route inventory or approved design. The prototype stores sample data in browser `localStorage`; its voucher approval changes a status without double-entry posting. Do not treat those interactions or figures as production functionality.

### Requirements traceability

Status describes verified source capability, not production acceptance. `Working` means a real server-backed path exists; `refine` means it needs the stakeholder's requested depth or visual treatment; `partial` means important workflow steps are absent; `missing` means no matching model or route was found. `External` and `policy` are gates, not implied authorization to connect providers or set rules.

| Requirement | Status | Current evidence and next slice |
| --- | --- | --- |
| Public pages, governance, events, resources, contact | Working; refine | Public routes and CMS exist. Audit publication consent, mobile details and shared components before visual migration. |
| Approved membership plans and direct application | Working; policy | `membership_plans`, `/join`, `/signup`, application drafts and member application route exist. Eligibility, categories and fees remain governed by approved association rules. |
| Professional profile and document review | Working; refine | Verification submissions, private application documents and staff review exist. Review sensitive field change approvals. |
| Membership payment submissions and approval separation | Working; external | `membership_payments` and finance review exist. Online gateway capture, callback verification, refunds and settlement integration are unverified or missing. |
| Membership number, renewal and upgrade | Partial; policy | Membership activation and plan lifecycle exist. Confirm issuance, renewal and upgrade end-to-end rules before changes. |
| Member portal and one account | Working; refine | `/member/**`, `/account/**`, events, payments, settings and security routes share identity. Validate all self-service histories with fixtures. |
| Governance directory, tenure and archive | Partial; policy | Governance profiles and public pages exist. Tenure and past-leadership completeness, contact publication consent need review. |
| Event registration, capacity, payment states | Working; refine | Events, registrations, payment history, participant operations and staff pages exist. Gateway settlement remains external. |
| Attendance, learning hours and certificates | Partial; policy | Event attendance, badges, entitlements and event `cpe_hours` exist. Verify correction history, downloadable certificates and any accreditation claim separately. |
| Insights, gallery, notices and publishing approval | Working; refine | Content/media/revision routes and editorial approval exist. Audit all nested views and public publication links. |
| Email templates, campaigns and delivery tracking | Working; external | Communications routes, worker tables and mail sink exist. Provider delivery, WhatsApp and consent coverage need separate validation. |
| Staff roles and module permissions | Working; refine | Eight concrete staff roles in `src/domain/access.ts`; server-side guards and audit events exist. Finance needs distinct create, verify, approve, post and export actions. |
| Current event finance and member receipt review | Working; refine | `finance_entries`, history, proof and private line files; expense sheets, other income, approvals and exports. Entries are approved operational records, not a general ledger. |
| Chart of accounts and double-entry general ledger | Partial | Migration 071 adds unpopulated account/period/journal tables, balance/immutability guards and history. No staff UI, posting API, historical conversion or reports yet. |
| Vendor bills, purchasing and payables | Missing | Introduce vendor master, bill lines and due/payment states after ledger and policy review. Existing expense sheets are not vendor liabilities. |
| Sales invoices, receivables and partial payments | Missing; policy | Existing event/member fee records are not invoices or receivables. Numbering, recognition and credit-note rules require finance-owner decisions. |
| Maker-checker-approver for all finance types | Partial; policy | Existing admin versus super-admin/finance-approver separation is real but narrow. Define transaction thresholds and delegated authority before operational rollout. |
| Secure multi-file finance attachments | Partial | Private proof and finance line-file paths exist; add record-level attachment metadata/history and retention policy. Never use public media URLs. |
| Bank accounts, statements and reconciliation | Missing; external | Collection-account instructions are present; they do not constitute bank ledgers or reconciled statements. |
| Financial year close and opening balances | Missing; policy | Add period primitives first; fiscal calendar, opening balances and controlled reopening require approved accounting policy. |
| GST/TDS configuration and tax reports | Partial; policy | Event registration GST fields and expense-line tax inputs exist. Registration status and treatment are unconfirmed; no statutory filing claim. |
| Budgets and cost centres | Missing; policy | Event linkage exists but no general budget allocation/commitment engine. Confirm ownership and limits. |
| Trial balance, balance sheet, income/expenditure | Missing; policy | Existing event-based totals/exports are not ledger-derived final accounts. Build only on posted, balanced journals and approved opening balances. |
| PDF/Excel/CSV reporting and drill-down | Partial | Existing finance export is event/entry based. Accounting reports and record reconciliation are future slices. |
| Jobs, referrals, forums, surveys, AGM/voting | Candidate roadmap | No approved functional specification. Evaluate value, constitution and moderation/privacy needs after core work. |

### Finance architecture and dependency order

Use one integrated PostgreSQL data model and existing `/admin/workspaces/payments` navigation as Finance's entry. Introduce secondary finance navigation within it, preserving current URLs. Keep `finance_entries` as operational payment/expense records. A separate append-only accounting layer will hold `ledger_accounts`, `accounting_periods`, `journal_entries` and `journal_lines`, with links back to source records and idempotency keys. Paise remain the monetary unit. A posted journal must have at least two lines, positive amounts, equal debit and credit totals, an open period and an authorized approval by a different actor. Database constraints/triggers and server transactions must both enforce posting; immutable posted lines may be corrected only by a linked reversal or adjustment. No historical `finance_entries` are auto-posted by schema migration.

Next vertical slices: (1) safe schema and isolated invariant tests (implemented locally); (2) chart-of-accounts and journal draft/review UI with action-level RBAC and audit; (3) controlled source-to-ledger posting for approved member/event receipts with replay protection; (4) vendors/bills/payables and secure document linkage; (5) banking/reconciliation; (6) ledger-derived reports and budgets. Each slice requires a migration rehearsal, permission review, actual route inspection and a rollback plan before later deployment. Accounting reports must never combine operational totals with posted balances as if they were one basis.

| Finance action | Proposed authority boundary | Current state |
| --- | --- | --- |
| View operational entries | `finance:read` | Implemented |
| Create/edit operational draft | `payments:manage` and existing finance writer rules | Implemented for current record types |
| Verify member proof | `payments:manage`, separate from creator | Implemented for current member receipts |
| Approve admin finance entry | `finance:approve` or scoped `finance:approve-expenses`; never creator | Implemented for current entries; expand per policy |
| Manage chart of accounts, periods, journal draft | New explicit accounting permissions | Planned; no implicit super-admin posting |
| Approve/post/reverse journal | Separate accounting permissions, different actors, audited | Planned; policy threshold and delegation needed |
| Export accounting reports | Explicit finance export permission and row-level scope | Planned |

Policy decisions for the Treasurer/authorized accountant: fiscal-year dates and opening balances; chart-of-accounts mapping; cash versus accrual recognition; treatment of membership/event fees, advances, refunds and gateway deductions; who can prepare, verify, approve, post, pay and reopen by amount and role; GST registration and transaction-specific tax treatment; TDS; invoice/receipt numbering; document retention; approval of historical conversion balances. These decisions block final posting automation and statutory statements, not isolated schema or design work.

### Incremental release plan

1. **Assessment and visual polish:** this matrix, accounting boundaries, compact official wordmark, typography, sidebar states and calmer chart accents. Review rendered admin, public login and a finance route with synthetic data.
2. **Accounting foundation:** additive schema and database invariants are implemented on this branch and tested in the isolated QA database. Server posting API, action permissions and UI are the next slice. New tables are empty after the rollback-only test and unused by existing workflows.
3. **Operational ERP:** source-linked accounting, vendors, bills, documents, approvals, bank reconciliation and reports in reviewable vertical slices.
4. **Remaining platform gaps:** finish route-level component consistency and confirmed member/event/governance needs; defer speculative modules.
5. **Release preparation:** isolated migration/rollback rehearsal, permission and financial integrity tests, end-to-end and responsive review. Production approval remains separate.

Progress: stakeholder text, functional prototype, current/approved screenshots, existing plan, migration 001–070, navigation/permissions and finance implementation reviewed. The login/dashboard references remain visual direction; the prototype is not accounting evidence. No production data or providers were used in this assessment.

### Accounting foundation verification and rollback

Migration `071_accounting_foundation.sql` was applied only to the loopback `tpa_modernization` database after URL/database/mail-sink identity checks. `scripts/test-accounting-foundation.mts` wraps all fixtures in a transaction and rolls them back. It verified balanced posting, self-approval rejection, unbalanced approval rejection, immutable posted journal and history, idempotency-key uniqueness, and closed-period protection. The migration does not alter `finance_entries`, assign opening balances, seed accounts, or grant the web runtime write access to the new tables.

The rendered Finance route exposed an important semantic gap: its existing event-entry total and exports called receipts less expenses a surplus/deficit. The UI, dashboard and exports now call that figure **net approved entries**, with signed values in export rows. It remains an operational calculation, not a ledger-derived income/expenditure statement or bank cash balance.

The operational Finance overview now separates approved source totals from review work visually and offers a direct, count-based shortcut to the existing Approvals queue. The shortcut was exercised against the isolated QA fixture in the rendered application. This is an incremental usability change to current operational records; it does not activate journal posting or represent an accounting command centre yet.

## Final attachment pack and release-candidate gate — 13 December 2026

The final pack's `START-HERE.md`, stakeholder conversation, HTML prototype, baseline plan, latest screenshots, approved login/component/dashboard references and earlier-state images were reviewed. The pack confirms that the latest protected Finance and dashboard screenshots are the current baseline; the prototype is a functional sketch with browser-only state and no verified posting, payment gateway or accounting controls. The latest user prompt supersedes the earlier instruction to pause broad implementation at a visual checkpoint. The existing dashboard composition remains the accepted foundation, while Finance is the main functional expansion.

Baseline source inventory before this slice: 35 page entry files, 96 API route files, and 182 component files. These are implementation counts, not claims that every route or workflow has passed acceptance. The route groups above remain the authoritative product map; nested and dynamic route variants require separate rendered checks. The QA database is isolated on loopback with synthetic identities and a mail sink. No production record or provider was used.

Release-candidate work is **in progress**. The next dependency order is: (1) consolidated operational Finance overview with true source totals and clear basis; (2) accounting account/period and journal preparation/review APIs with explicit permissions; (3) posted-ledger reports and reversible correction path; (4) source-to-ledger integration after account mapping and recognition decisions; (5) bills, suppliers, allocations and reconciliation; (6) shared control/form/table migration and route-level QA; (7) broad regression and handover. Existing event/member payments and approval routes must continue to work throughout. Do not call operational net entries a statutory surplus, bank balance or posted ledger balance.

Finance overview slice: `/api/staff/finance/overview` aggregates approved `finance_entries` (using line dates and paise for income/expense sheets) plus separately confirmed `membership_payments`. Submitted entries are excluded from the measures and counted as pending. The new first Finance tab displays a 6/12 month trend, source breakdown and links to Events, Memberships and Others. No opening balance, GST interpretation or ledger posting is inferred. The computation has a pure-domain regression test. The local production build and authenticated browser preview were checked at normal and desktop widths; the chart style override was fixed and the six-month control exercised. The QA preview showed ₹88,700 approved event receipts and one pending entry, with pending excluded from the measure.

Accounting slice in progress: protected `/api/staff/accounting` and the Finance Accounting tab expose account/period setup, balanced manual draft journals, maker submission, independent checker approval, posting and a posted-only trial balance. Action permissions are separate from operational Finance permissions and checked on the server. The database migration 071 enforces the core balance, self-approval, immutability and period lock invariants. Journal review now includes account-line inspection; return/rejection reasons, reversal/adjustment, opening balances, source mapping, bills, banking and statutory reports are still outstanding. Manual journals have no operational source linkage and must not be combined with operational overview totals. One clearly named synthetic QA journal was posted only in the loopback database to inspect the populated trial balance; the empty view was inspected before seeding.

Verification so far: accounting foundation test passed with nine rejected invalid operations; the local production build passed; the full unit suite passed 202/202 with a per-process Git safe-directory override needed by its temporary-repository test. A stale member-navigation test expectation was updated to include the existing profile route. The authorized HTTP maker/checker flow passed with two synthetic QA actors: draft, submit, self-review denial, independent approval, posting, replay denial and account-line retrieval. The fixture script is idempotent and guards the exact loopback database. The rendered Accounting tab was inspected empty and with two synthetic posted journals; the account-line disclosure was exercised. The candidate remains **in progress** and has not been pushed or deployed.

Outstanding accounting decisions still block automatic posting and final statements: approved chart of accounts and mapping from each source; fiscal calendar and opening balances; cash versus accrual treatment; recognition of fees, advances, refunds and gateway deductions; delegated maker/checker/poster authority and thresholds; GST registration/tax classification and TDS; voucher numbering and historical conversion. Implementing the protected ledger workflow can proceed without assuming these answers. No production rollout is authorized.

### Fresh-start setup clarification — 13 December 2026

The stakeholder confirmed Option 2: implement configurable first-time finance and organization setup now, while gating source-to-ledger automation and official statutory reports until an authorized accountant or finance administrator reviews the required settings. The association expects to begin digital operations from scratch. Preserve any valid existing records and functionality; do not seed fictional production data. All synthetic preview records remain on loopback QA.

The remaining finance setup must cover fiscal year/periods, opening balances, chart and source mappings, cash/accrual method, GST component relationships and TDS applicability, bank/cash/payment methods, categories, vendors/customers, document numbering, approval authorities, cost centres, budgets, and report preferences. Each configuration needs a draft/review/approved state or equivalent accountable approval; a readiness panel must explain missing inputs and keep automation/official reports gated. Safe previews can use draft transactions but must label their basis. This is additive to, not a replacement for, bills/invoices, banking/reconciliation, reports, member/event/communications and complete route design synchronization.

Setup implementation checkpoint: migration `072_finance_setup.sql` adds twelve blank configuration sections with versioning, approved snapshots, independent review constraints and append-only history. `/api/staff/finance/setup` supports bounded draft save, validation on submission, account reference checks and independent approval. The Finance Setup tab renders guided section controls and a readiness indicator; the operational Overview links into it. This stores a reviewed configuration proposal and does **not** activate source posting, statutory output, tax calculation or configurable runtime RBAC. Full bank account identifiers are deliberately absent; only a label, ledger link, optional IFSC and last four digits are captured. These sections need domain-specific persistence and workflows before bills, bank reconciliation, taxes and budgets can be considered complete. Migration 072 was applied only to the verified loopback QA database. Rollback-only database tests passed four invariant rejections; the unit suite passed 205/205. The synthetic local HTTP test passed draft save, submission, self-approval denial, independent approval, stale replay denial and readiness remaining gated at 1/12 approved. The blank rendered setup and conditional GST fields were inspected. No production setup values were inserted.

Document workflow checkpoint: additive migration `073_finance_documents.sql` introduces normalized suppliers/customers and operational document drafts for invoices, bills, purchases, expenses, receipts, payments, contra and credit notes. Creator revision, submission, independent verification, third-person approval, return/rejection notes, optimistic versions, immutable final records and append-only history are supported in the protected Documents tab. These records have no ledger posting, official numbering, tax calculation, attachment or payment execution yet, and are explicitly labeled as operational. The finance setup party section remains a proposal and is not synchronized to the operational counterparty directory. Migration 073 ran only against the verified loopback QA database. The rollback-only guard test passed five expected database rejections; the local HTTP test passed create/revise/submit/verify/approve plus self-action and stale-replay denials; 208/208 unit tests and the v15 production build passed. The rendered Documents tab was inspected at normal desktop width and left open in the local preview. Repeated failed HTTP retries left two synthetic draft records and three synthetic supplier records in the isolated QA database, all visibly marked `LOCAL QA`; no production data changed.

Evidence checkpoint: migration `074_finance_document_evidence.sql` adds append-only PDF/JPEG/PNG evidence to operational finance documents. Only the creator can upload to a draft or returned document; upload is bounded at 5 MB, checks the file signature, increments the document version and records audit history. Authenticated Finance readers can download files with private no-store and nosniff headers. The rollback-only database test passed append-only and post-submission upload restrictions. The local HTTP test passed upload, authenticated download, anonymous denial and the complete three-person document review; the v16 build and TypeScript/lint checks passed. The rendered approved bill shows its evidence link and six-step audit history in the local preview. The local HTTP run created another clearly labeled synthetic supplier and bill only in the isolated QA database. The earlier statement that the document workflow lacks attachments is superseded by this checkpoint; allocation, payment execution, official numbering, source posting, reconciliation, tax and statutory reporting remain unimplemented.

Analytical report checkpoint: the Accounting API now returns per-period income and expense account movement from posted journal lines. The Ledger workspace provides a period selector, account detail, income/expenditure totals and movement surplus/deficit, explicitly labeled as an analytical preview rather than an approved statement. The isolated local HTTP check confirmed posted income rows for the synthetic QA period, and the v17 build and rendered Accounting tab were inspected; the preview showed ₹1,540 of synthetic posted income. Opening balance application, official statements, cash-flow classification and production reporting remain gated.

Journal correction checkpoint: migration `075_journal_review_notes.sql` adds append-only review reasons and a database guard that blocks period closing until all twelve finance setup sections are approved. The Accounting API/UI now support reviewer return/rejection with reasons, creator revision of draft/returned journals, and a linked reversal draft for a posted journal with exact swapped account lines; reversal lines cannot be edited, and it requires the normal independent review/post path. The local rollback-only foundation test passed ten expected rejections, including premature period close, while closing succeeded only after temporary synthetic approvals within the rolled-back transaction. The authenticated local HTTP test passed return, revision, posting, linked reversal posting, duplicate reversal denial, immutable account-line inversion and period-close gate. Full unit suite passed 208/208, targeted lint/TypeScript and v18 production build passed. The rendered Accounting tab showed the linked posted reversal, its original journal and review reason; this is local QA only. General-ledger source integration, controlled reopen and official statements remain outstanding.

Deployment is **not** authorized. Before a future deployment, back up the target, inspect applied migration checksums and existing finance totals, rehearse migration 071 against a staging copy, inspect web-role grants, then apply the reviewed additive migration. Rollback before any ledger use is to deploy the prior application build while leaving the inert new tables in place. Dropping the tables is acceptable only in a separately reviewed environment after proving they are empty; once journals exist, retain the tables and use forward corrective migrations. Before activating source-to-ledger posting, approve account mappings and opening balances, verify source idempotency, reconcile a sample period, and document how to disable new posting while preserving its audit history.
