# Finance dashboard — Slice 1

29 December 2026. Local candidate on `codex/integrated-finance-ledger`. No commit, push, production migration or deployment.

Continuation: the locally verified transaction workflow is recorded in [Finance dashboard — Slice 2](FINANCE_DASHBOARD_SLICE_2.md). The Slice 1 record below remains its original scope and evidence.

## Result and scope

Finance now opens a selected-book Overview, with a persistent Association/Study Circle selector, period controls and one navigation: Overview, Transactions, Events, Accounts and Reports. Book settings remain reachable from the header. New voucher is available only to preparers.

The dashboard shows exact posted income, expenditure and surplus/deficit; up to twelve months of activity with a signed data table; role-aware work counts; book readiness; event source coverage; and recent posted entries. Amounts use Indian grouping without converting stored paise into floating-point values. Failed requests never display invented zero balances.

Slice 1 includes direct completion of the existing voucher review/posting and dated configuration approval flows. The complete transaction-editor, operational-entry and import/report redesign remains Slice 2. Automatic withholding thresholds, bank reconciliation, settlement ageing and statutory certification are not added.

## Accounting and access boundaries

- `src/lib/ledger-report-balances.ts` and `src/domain/ledger-overview.ts` share report/dashboard balance inclusion and arithmetic. Posted contra entries and reversals retain their signs. Exact closed-period scopes use retained closing balances.
- `GET /api/staff/ledger/overview` requires `accounting:read`, an explicit valid book and validated date bounds. Money is transported as decimal strings. Work counts expose only the actor's allowed responsibilities; own drafts/returns and independently reviewable submissions have separate counts.
- Website bridge status is read separately from the book, and its failure is shown explicitly. Website receipts and resulting vouchers are never added together. Event money uses immutable source receipt links; a linked reversal inherits its original voucher's event source.
- Setup checks use reviewed effective configuration, a reviewed period and active approved working account classes. They do not certify openings or activate posting. The accountant must reconcile the real opening position.
- The existing three databases, task permissions, independent review, posting, evidence rules, source ownership and closing controls remain authoritative. No migration is needed for this slice.

## Navigation and interruption

Book, destination, dates, queue filter and source/reference context can be restored from validated URL convenience parameters. They never authorize access. First entry without a valid book asks for a choice. Switching clears dates and record-specific context, retains the task when appropriate, remounts book-local forms and ignores obsolete requests. Unsaved edits require an explicit keep/discard choice.

Overview queue links intentionally open outstanding work across all dates. Readiness links open the exact Company, Tax, Numbering, Statements, Period or Account destination. Completed setup collapses; incomplete setup stays expanded. Event actions open a retained source trail and preserve that filter after reload.

## Visual direction and reuse

The implementation retains TPA's official identity, bundled Jakarta typography, navy structure and light/dark preference. Restrained brass marks context; the chart uses a darker bronze in light mode to preserve graphical contrast. A shared portal radius rule now leaves the explicitly scoped accounting workspace's own control geometry intact.

The design uses disciplined spacing, compact aligned registers, tabular figures and distinct hierarchy for figures, analysis and work. There are no number count-ups, staggered cards, decorative shimmer or moving reading rows. Existing timing tokens control short feedback; reduced motion removes it.

The reference method comes from [Refero Design](https://refero.design/mcp) and [Unslop by Damir Sokolovsky](https://heydamir.design/unslop), used with its CC BY 4.0 attribution. Refero live searches returned `NO_SUBSCRIPTION`; no new Refero screenshots are claimed. Primary GitHub research and existing TPA reference records supplied the design basis. Motion guidance was checked against [Emil Kowalski's design engineering](https://github.com/emilkowalski/skills/blob/main/skills/emil-design-eng/SKILL.md). No new UI or motion dependency was installed.

## Build repair

The first build exposed an existing client import of `event-invitations`, which also imported server-only crypto through the email domain. The unchanged invitation text defaults now live in a client-safe module and are re-exported by the original domain. The notification client imports its data type separately. Invitation delivery behavior is unchanged.

Isolated builds use `.next-finance-slice1`. Next's generated changes to `tsconfig.json` were restored; the documented pre-existing `next-env.d.ts` content retains SHA256 `0F70629890B72A0A82E91972CC032C04B658B26C265373CB711CF576BFBF8FCC`.

## Verification record

The final isolated run passed **25 acceptance groups**, with **250 unit tests passed and no skips**. The Next build, TypeScript, focused ESLint, formatting and repository structure checks passed. Email/import worker bundles also compiled in memory with the existing build options; no worker was started and existing worker build files were preserved. Structure checks cover indexed paths only; new files were also checked directly. The two book flows, current functional screens and rendered desktop/mobile captures were reviewed.

| Check | Observed result |
| --- | --- |
| Authentication | Two independent actors entered through the real admin login in fresh signed-out browser contexts. |
| Each book's voucher task | Dashboard work queue → independent review → posting → scoped figures → data table → persisted register drill-down completed in the browser. |
| Each book's setup task | Readiness → dated company proposal → save → submit → independent browser approval persisted. |
| Financial reconciliation | Overview matches report totals for live scopes and exact closed snapshots; pending money stays excluded. |
| Event ownership and correction | Reviewed source appears once in its selected book, stays absent from its sibling, and a posted linked reversal nets its event amount to zero. Event drill-down survives reload. |
| UI states | Empty books, missing setup, role restrictions, service failure/retry, unconfigured books, delayed cross-book responses and unsaved keep/discard behavior passed. |
| Appearance and access | Both books at 1440, 768 and 390 pixels in light/dark; no document overflow; rendered text and chart-series contrast checks passed. Tables/charts scroll inside their named regions on narrow screens. |
| Keyboard and motion | Focus and Enter operate settings/readiness. Normal feedback does not move figures; reduced motion disables control transitions. |
| Existing ledger | Independent review, immutable posting, reversals, GST/policy boundaries, documents/evidence, source retry/deduplication, imports, account amendments, closing/reopening and exports passed their existing regression groups. |

These checks establish the exercised synthetic cases, not every browser/device permutation or statutory acceptance. Screenshots contain clearly named synthetic records and are not real financial results.

Final build log: `.local/finance-slice-1/verified-build.log`. Unit log: `.local/finance-slice-1/unit-tests.log` (250 passed, no skips). Final acceptance evidence: `.local/finance-slice-1/run-1798555677643/`.

The build exits successfully, but reports the existing Windows standalone trace-copy problem involving the health route's temporary-directory reference, and a metadataBase warning. The local Next server is exercised by the acceptance harness; portable standalone packaging and hosted deployment are not certified here.

The harness creates randomly named, owner-checked disposable website and two book databases, uses restricted runtime roles, clears inherited provider settings and sends no live mail. Its finally block closes the server/browser and removes only its own databases and roles. Source baselines and previous evidence remain in ignored `.local/finance-slice-1/`.

### Captured screens

- [Association, desktop light](../../.local/finance-slice-1/run-1798555677643/slice1-association-light-1440.png)
- [Study Circle, desktop light](../../.local/finance-slice-1/run-1798555677643/slice1-study-circle-light-1440.png)
- [Study Circle, phone dark](../../.local/finance-slice-1/run-1798555677643/slice1-study-circle-dark-390.png)
- [Machine-readable acceptance](../../.local/finance-slice-1/run-1798555677643/acceptance.json)

## Next slice

Slice 2 completes the event/source-to-document/voucher working surface, operational entry integration, review history, imports, reports and closing presentation under the same context. Real policies, openings and source ownership remain accountant-supplied business inputs. Production release remains a separate action.
