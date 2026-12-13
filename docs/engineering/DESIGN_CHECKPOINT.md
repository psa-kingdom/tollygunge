# TPA modernization design checkpoint

12 December 2026. Branch `feature/ishan-test`. Local isolated PostgreSQL and synthetic accounts only. No production write, push, merge, or deployment.

## Consolidated direction

References 01–05 establish the approved direction: Admin Login for brand and color, TPA Component Language for shared controls, Executive Dashboard for analytic hierarchy, and the two external finance examples for clarity and density. References 06–11 document deficiencies in the current implementation. These are one modernization request. The route examples are representative; the eventual migration scope is the whole platform. Visual acceptance of six representative experiences is required before that migration.

## Stage 1 audit

The main inconsistency is layered CSS ownership. `globals.css` held one palette and later overrides; `v3.css` gave the landing page another; `portal-theme.module.css` assigned blue-gray surfaces and yellow active controls to authenticated pages; `portal-horizontal.module.css` assigned a separate teal staff palette. Hundreds of component and route rules contain hardcoded colors. The login page used its own refined navy/blue presentation. Synthetic `/preview/admin/**` routes are separate from the protected functional `/admin/**` routes.

| Area | Real routes | Main components / styles | Checkpoint role |
| --- | --- | --- | --- |
| Public | `/`, `/[page]`, `/join`, `/events/[id]`, `/resources/[slug]` | `homepage-view`, public header/footer, `v3.css`, `public-ui.css` | Landing |
| Auth | `/login`, `/signup`, `/invitation`, recovery routes | `auth-layout`, `auth-review.module.css` | Admin/member auth |
| Member | `/member`, `/member/application`, payments, events, inquiries, profile, security | `application-draft`, portal shell, member form styles | Application and registration |
| Staff | `/admin`, `/admin/workspaces/[workspace]`, nested payments/event and content routes | Operational overview, metric explorer, shared workspace body, portal themes | Dashboard, directory/review, finance |
| Synthetic preview | `/preview/admin/**` | Preview-specific components | Excluded from functional acceptance |

Migration strategy: centralize foundational tokens in `src/app/tpa-tokens.css`; replace scoped palette overrides; preserve server-backed routes, permissions, data contracts and CMS content; modernize shared controls and shells; then validate real route rendering before applying the system to every module.

## Stage 2–5 progress

- Central navy, royal blue, semantic colors, surfaces, focus, typography, spacing and motion values now live in `tpa-tokens.css`. Public and authenticated palettes consume them.
- A live `/design-system` specimen uses the same global buttons and fields, production `StatusBadge`, and production `MembershipTrend` as functional routes. Its chart series is explicitly marked illustrative. Real staff navigation, search dialog, finance tabs, and member application remain available on linked functional routes.
- The executive dashboard now queries 12 months of actual `memberships.valid_from` dates for authorized reviewers. Range controls, accessible month selection, table view and honest empty state are present. Records without start dates are excluded.
- The landing hero uses a more controlled scale, and member file controls and application step indicators use the shared interaction colors.
- Initial screenshots identified a portal-only blue-gray surface and yellow selected-state override. Those overrides were removed, and the corrected pages were recaptured. Mobile chart labels were given a contained horizontal scroller after the first populated-data capture exposed wrapping.

The isolated database contains almost no domain records. The dashboard, directory and verification screenshots use temporary, clearly named synthetic membership dates and one pending review; capture cleanup removes them. The finance workspace screenshot is a genuine zero-data state. The review detail was opened, but no approval or rejection was submitted. The synthetic member account and sessions are likewise removed after capture.

## Rendered Stage 5 evidence

Screenshots and machine-readable route results are in Git-ignored `.local/design-checkpoint/` for 1440, 1024, 768 and 390 pixel viewports. A dark appearance set at 1440 and 390 is in `.local/design-checkpoint-dark/`. Forty light route captures and twenty dark captures returned HTTP 200 with no document-level horizontal overflow. The chart's six-month toggle and table view were exercised at all four light widths. Staff search focus/Escape passed at desktop and phone widths. The left sidebar expanded from 62 to 190 pixels on hover without covering content (main content began at 214 pixels). The real signup form was inspected with registration enabled only in the isolated preview process; the repository's `.env.local` remains disabled.

| Representative experience | Evidence | Review finding |
| --- | --- | --- |
| Public landing | `landing-{1440,1024,768,390}.png` | Controlled editorial hero, cohesive palette and buttons; no overflow |
| Authentication | `login-*`, `signup-*` | Navy/white identity, form controls and signup journey render; no account submitted |
| Executive analytics | `dashboard-*`, `dashboard-table-1440.png` | Real membership-date query, temporary fixture chart, accessible range/table, honest empty state without dated records |
| Membership directory/review | `members-*`, `verification-*`, `verification-detail-*` | Populated synthetic directory, pending queue and responsive review inspector; no approval performed |
| Member application | `application-*` | Step navigation and dense address form render; local postal dataset absent, so lookup reports unavailable |
| Finance workspace | `finance-*` | Shared colors, controls and real zero-data state; no financial action performed |

Build with Webpack, TypeScript, ESLint, repository structure check, and local interaction checks passed. The browser screenshots are a design checkpoint, not proof that every workflow or route is migrated. The user must visually accept this representative direction before Stage 6 begins.

## After visual acceptance

Create a route-by-route Stage 6 completion matrix and migrate every public, member, auth and administrative route, including nested detail/form states. Stage 7 removes obsolete overrides and completes functional/accessibility validation.

## 13 December 2026 — revised representative dashboard, awaiting review

The user rejected the initial dashboard checkpoint as too close to the previous counter grid. The protected `/admin` route now uses a new executive composition: four compact KPIs, interactive monthly membership growth, approved receipt and outflow analytics, upcoming event capacity, operational priorities, and a collapsed full action queue. A targeted exception to the old global button rule lets chart controls use the new component styling. The UI labels loopback QA figures as synthetic. No other route migration, merge, push, or deployment was performed.

The repeatable fixture scripts `scripts/seed-executive-preview.mts` and `scripts/clear-executive-preview.mts` require the loopback `tpa_modernization` database, port 55439, disabled SSL, and mail sink. The populated local state has 126 synthetic members, 218 registrations across four events, approved finance entries, one submitted member receipt, and three pending profile reviews. The clear script was run to inspect the real zero-data dashboard and the fixture was restored afterward. The Next route loading skeleton was visually inspected while an isolated QA query was held. The route error boundary was visually inspected after that blocked query was cancelled, then the populated dashboard was restored and verified in the browser. The revised dashboard still requires the user's rendered visual approval before Stage 6 begins.

## 13 December 2026 — direction accepted for targeted refinement

The stakeholder brief accepted this dashboard composition as the foundation. The visual hold above is superseded for targeted refinements: compact official wordmark, clearer title hierarchy, calmer finance chart colors and refined navigation states. This does not certify nested routes, accounting features or a production release. The Finance ERP remains an incremental development priority, tracked in `PLATFORM_MODERNIZATION_PLAN.md`.
