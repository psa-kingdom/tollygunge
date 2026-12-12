# TPA platform modernization — living plan

Status: active implementation, 12 December 2026. Branch: `feature/ishan-test`. Update this document when evidence or scope changes. This plan does not authorize a production release.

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
