# Finance dashboard — Slice 2

29 December 2026. Implemented and verified locally on `codex/integrated-finance-ledger`. No commit, push, production migration or deployment. Real accounting acceptance and hosted release remain separate.

## Implemented transaction workspace

The existing three-database system remains in place. The website owns operational event/member records; each organisation owns its separate ledger, settings, documents, periods and reports. A website organiser label does not establish accounting ownership.

Events now includes an operational source register above the posted event register. It distinguishes source amounts from ledger balances, includes unassigned event sources, excludes sources assigned to the sibling book, and opens an exact source in the selected book. The list shows the most recent 500 available website sources; retained posted-event links can open older event scopes. Source and event filters apply before the source query limit. Events without financial activity remain in the existing website Events workspace; the finance register does not invent balances or duplicate event administration.

Sources show the retained source → ownership → transfer → voucher stages. Direct actions open the exact imported document or linked voucher. Completed records and staff without preparation rights do not see unused mapping inputs. Mapping edits participate in the unsaved-work guard. Existing economic keys, immutable snapshots, independent ownership review, transfer receipts and retry behaviour remain authoritative.

Document links preserve exact book and document context, including after reload. Imported documents return to their retained source for voucher preparation. Approved ordinary invoices, receipts, bills, purchases, expenses and payments can open a document-linked composer with date, narration, reference and counterparty prefilled. Account classification, line amounts and tax remain explicit decisions. Contra and credit-note treatment remain in the existing document/journal workflow rather than inferring an accounting treatment. Voucher preparation is only offered to staff with `accounting:prepare`.

The composer groups transaction details, line items, tax and supporting evidence, with a desktop preview beside the form and a stacked narrow layout. The server-generated preview shows debit and credit totals; a successful save opens the exact draft. Source-backed drafts state that source date, total and identity are retained. Preview, submission, independent review and posting remain separate.

The register retains workflow filters and exact voucher links across reload. Vouchers link to their source, approved supporting documents and date-scoped reports. Originals link to their reversal; reversals link to their original and inherit the original source trail. Manual and historical entries without a website source are identified explicitly. The existing register actions, issued numbers and audit history are retained. Ordinary and imported documents open their existing voucher; already-used documents are excluded from new-voucher choices.

## Presentation and accounting boundaries

The TPA navy, warm brass, neutral surfaces and existing typography remain the visual foundation. Ruled workflow stages, restrained panels, compact table headings, consistent spacing and a stationary amount preview replace decorative effects. Shared ledger styles carry through Accounts, Settings, reports and imports. No template framework, animation package or chart dependency was added. Reduced-motion behaviour remains supported.

The Unslop method is credited to [Damir Sokolovsky](https://heydamir.design/unslop), CC BY 4.0. The approved Slice 1 research and reference decisions remain documented in its report and the finance plan. Refero access was unavailable during research; no live Refero result is claimed.

There are no schema migrations or new automatic accounting rules in this slice. The existing GST split/IGST, inclusive/exclusive amounts, input-tax treatment, confirmed withholding, rounding, dated tax policies, evidence validation, imports and period closing remain the implementation. This is not a statutory certification or an automatic TDS threshold/catch-up/no-PAN engine. Real setup, openings and ownership still require the accountant's review.

## Verification

All **35 acceptance groups passed** in `.local/finance-slice-2/run-1798568594248/acceptance.json`. The test extension is `scripts/test-finance-transactions.mts`, invoked only by `--slice-two` inside the owner-checked disposable three-database harness. It uses real browser clicks, independent authenticated actors, real ledger/API/database writes and downloaded files. Existing dashboard, import, permission, closing and failure-recovery checks remain in the same run.

The browser traversed these paths in **both Association and Study Circle**:

| Path                                                                                    | Verified result                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Events → source → ownership                                                             | Unassigned event source visible; independent ownership; sibling source excluded.                                                                                                                                                      |
| Source → voucher → returned correction → posting                                        | Mapping edits guarded; retry reuses one receipt and one voucher; corrected draft independently reviewed and posted.                                                                                                                   |
| Posted voucher → reports → downloads → book switch                                      | Exact event amount reconciles with overview/reports; actual Excel and printable HTML downloads succeed; workbook parses; switching clears record/date context.                                                                        |
| Original → reversal → review/post                                                       | Linked reversal opens directly; original/source remain reachable; event income nets to zero.                                                                                                                                          |
| Ordinary document → evidence → three-person review → composer → posting                 | Upload persists; verifier and third approver differ; approved evidence prefills composer; exact document link survives posting and reload; returning to the document opens the same voucher rather than offering another preparation. |
| Imported source document → copied evidence → review → source → posting → original proof | Source ownership retained; imported document cannot become an unrelated manual voucher; original PDF bytes match; sibling evidence request returns 404.                                                                               |
| Split GST / inclusive IGST → withholding / rounding → posting                           | Input tax and tax-in-expense treatments both work; server snapshots retain reviewed policy; debit/credit balance; exact tax-day expenditure of 21992 paise reconciles with both overview and reports.                                 |
| Desktop / mobile / light / dark                                                         | Sources, voucher register and tax previews captured; no document overflow; settled dark transaction navigation exceeds 9:1 contrast.                                                                                                  |

This run includes fresh signed-out login journeys, role restrictions, stale-response protection, service-failure recovery, keyboard use, reduced motion, unsaved-edit keep/discard, master review, imports, opening/prior-year handling, duplicate prevention, closing/reopening and frozen report snapshots. These are isolated synthetic scenarios, not writes to production or evidence of live provider execution.

Browser checks found and corrected three application defects: reloaded `all` queue filters fell back to approved-only, GST included in expense cost submitted hidden empty tax-account IDs, and ordinary documents continued offering preparation after their voucher existed. The successful run includes regressions for all three.

The final source manifest is `.local/finance-slice-2/build-source.json`; all ten implementation files match the tested build. Evidence includes `slice2-<book>-source-desktop.png`, light/dark voucher mobile captures, split/IGST desktop/mobile previews, actual `.xlsx` and `.html` reports and contrast readings. These files are local, ignored QA artifacts. The harness cleaned up only its own disposable databases and runtime roles.

The optimized Next build, TypeScript, lint, formatting and repository-structure checks pass. All 250 unit tests pass without skips. Email and import workers compile in memory; neither worker was started. The build-generated Next environment and TypeScript include changes were restored byte for byte to the pre-existing files.

The optimized Next build retains the previously observed Windows standalone trace-copy warning around the system temporary directory and the existing `metadataBase` warning. Local application acceptance and portable deployment packaging are separate gates; no deployment readiness is claimed here.
