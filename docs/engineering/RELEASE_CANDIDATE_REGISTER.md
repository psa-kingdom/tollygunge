# TPA final release-candidate completion register

Status as of 13 December 2026. Branch: `feature/ishan-test`. This register tracks implemented behavior, not navigation labels. `LOCAL QA` means the isolated loopback database and synthetic records; no production release is authorized.

| Area | Verified baseline | Remaining acceptance work | Dependency / gate |
| --- | --- | --- | --- |
| Finance command centre | Approved operational receipts, expenses, refunds, monthly/source drilldowns; rendered with local fixtures | Receivable/payable, reconciliation, budget and event performance measures; range/year/search/detail controls | Normalize the dependent records and expose basis-specific aggregates |
| Accounting master data | Chart, periods, balanced journals, independent review, posted trial balance, return/reject reasons, creator revision, linked exact reversal and period-close readiness guard | Opening balance activation, account lifecycle, controlled reopen and adjustment classification | Approved fiscal/opening setup and segregated review |
| Accounting source integration | Controlled source-linked draft journals for approved nonlegacy finance entries and membership payments; 12-section setup snapshot, independent activation, duplicate/immutable link guards and final posting gate; local HTTP maker/checker test passed | Document-to-ledger links, richer account allocation and source-change reconciliation; acceptance of tax and recognition policy | Production control defaults disabled; no historical backfill; accountant/finance administrator must approve actual setup |
| Operational finance documents | Counterparties, bill/invoice/voucher drafts, revision, three-person approval, secure evidence | Line items, tax classification, official numbering, allocations, partial payments, ageing, purchase/credit workflows, cost-centre integration | Approved numbering, tax, banking and account mappings |
| Banking | Draft banking setup proposal | Operational bank/cash records, statement import, matching, reconciliation, contra and balances | Reviewed bank accounts and source/payment linkage |
| Tax and budgets | Reviewable setup proposals only | Transaction GST/TDS calculations, tax summaries, cost centres, budgets vs actual | Approved policy and actual relational master records |
| Accounting reports | Posted trial balance and per-period income/expenditure movement preview | General ledger detail, balance sheet, cash flow, P&L when applicable, period/year filters, PDF/XLSX/CSV, official certification gate | Opening balances, posting/reconciliation, signed report approval |
| Public/member/admin design | Shared tokens and representative dashboard/Finance design; earlier broad portal route sweep passed | Consistency audit across every nested route, field, table and dialog; responsive and theme review | Finish core functional surfaces first; preserve sidebar hover behavior |
| Fresh-start modules | Existing content, event, member and communication routes remain functional; several empty states already exist | Route-by-route empty, create, edit, review, search, error and permission acceptance | Audit actual route and workflow matrix; no fictional production fixtures |
| Release | Local migrations 071–077, synthetic QA tests, accounting source flow verified through localhost API and rendered preview | Full integration/browser/security/financial checks, migration/backup/rollback rehearsal, route acceptance register and screenshots | Separate explicit authorization before push, merge or production deployment |

## Next executable dependency order

1. Convert reviewed setup proposals into controlled operational master records and activation state; test full local configuration with synthetic decisions.
2. Extend source-linked posting to reviewed documents and account allocations, preserving the independent final posting gate.
3. Complete document line items, allocations, partial payments, banking/reconciliation, tax/budgets and ledger-derived reports.
4. Finish cross-platform component synchronization, all-route acceptance and release rehearsal. Update this register with concrete evidence after each slice.

Known policy gates remain: association-approved fiscal/opening balances, account mapping and cash/accrual recognition, GST/TDS treatment, delegation thresholds, numbering, bank details and official statement approval. The technical workflows can be built and exercised with clearly marked local QA configurations while these gates remain closed in production.
