# TPA Finance: onboarding and first feedback

Version 3.2 | 29 December 2026 | Association and Study Circle

This guide describes the local Slice 2 candidate. The hosted release has not been updated by this work.

## Start here

Please read this guide and return the feedback at the end. You can give the first feedback from this document alone. Allow 20–30 minutes; mark anything you cannot try as **Not tested**.

Open [TPA Finance](https://tpassociation.org/admin/workspaces/payments) and sign in with your own staff account. Choose **Tollygunge Professional Association** or **Tollygunge CA CPE Study Circle of EIRC of ICAI**. Check the book name and current module at the top before working. Use the **Finance book** selector at the top to switch organisations.

The two organisations have separate finance databases on the existing service and share the website login. Settings, masters, vouchers, documents, numbering, periods and reports stay separate. Current finance staff permissions allow both books; choosing a book does not grant new permissions. Ask the administrator if an action is unavailable.

**The ledger needs each organisation’s real setup before routine use.** No historical ownership, opening balance or tax rate is guessed. Reading this guide does not approve accounting policies or authorise payments.

## 1. Agree who prepares and reviews

| Responsibility                 | What the person does                                                                                      |
| ------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Administrator                  | Assigns staff access.                                                                                     |
| Preparer                       | Proposes settings and masters, prepares documents and vouchers, and corrects returned items.              |
| Independent reviewer           | Reviews settings, masters, ownership, periods and vouchers. A preparer cannot approve their own proposal. |
| Poster                         | Posts approved vouchers. Only posting changes ledger balances.                                            |
| Document verifier and approver | Supporting documents require a preparer, a different verifier and a third approver.                       |

One person may hold several responsibilities, but every item must follow its independence rules. Agree the names with your administrator before the full flow.

## Reading the book overview

Finance opens the selected organisation's Overview. Use the persistent Finance book selector to switch organisations; unsaved edits require an explicit keep/discard choice and never transfer between books. Financial period and custom report dates are separate from a voucher's entry date.

Income, expenditure and surplus/deficit use posted ledger lines only. The chart covers up to the latest 12 months within the selected range; Show data table gives exact signed figures. All monetary display uses exact paise with Indian digit grouping. The figures do not represent an available or reconciled bank balance.

Your work contains only your permitted actions across all dates. Book setup links to each prerequisite; reviewed setup does not post openings. Failed queries show unavailable rather than zero. Website ownership/transfer status is read separately from the ledger. Event coverage is explicit; unassigned website money is never silently added to a book.

## 2. Set up each organisation

Repeat these steps separately for both organisations. **Save** creates a proposal; **Submit** sends it for review. An authorised colleague enters the same book and **Approves**, **Returns** with a reason, or **Rejects** it. Approved versions remain in history.

1. **Overview → Book setup → Company identity**, or **Book settings → Company:** enter the legal name, address, state and applicable registration/PAN/GST details. Use a CIN only where it applies. Reviewed company data supplies voucher and report headings. Expand Book setup when all its checks are reviewed.
2. **Book settings → Periods & closing:** create the period’s start/end dates, submit it and obtain independent approval to open it. Voucher dates must belong to an open period.
3. **Accounts → Create account:** create the required bank/cash, party, income, expense, liability and fund accounts. Set their code, class, group and useful search tags. Save, submit and review them. **An empty account chooser means usable masters have not been created and approved yet.**
4. **Book settings → TDS Configuration:** enter reviewed tax references, rates, bill/period/HUF limits, their source and effective date. The primary section appears above the previous section/name. Current component choices are CGST/SGST or IGST; please confirm the ambiguous labels discussed. Withholding is a confirmed amount, account and explanation; automatic threshold/catch-up calculation is not provided.
5. **Book settings → Voucher Numbering:** choose prefix, category, date/year pattern, sequence width/start and reset basis for each type. **EXP/REN/2026-12-27/0001** is supported. Numbers are issued on submission and retained. **Copy reviewed version** starts a new dated proposal.
6. **Book settings → Financial Statements:** confirm units, decimals, policies and relevant disclosure, auditor, signatory and share reference details. The accountant must review these; they do not certify statutory statements.
7. **Opening balances:** obtain a reconciled trial balance. Use a balanced journal, or **Transactions → Import → Vouchers / opening / prior year** with purpose **opening** on the first day of the open period. Imports create drafts for review and posting. If the real opening position is zero, retain the accountant’s explicit decision.

Master profile switches store reviewed reference information. They do not initiate bank transfers, payroll, depreciation or tax filing.

## 3. Follow one voucher through the system

Use one genuine, agreed transaction in live books. Request a separate rehearsal environment for fictional examples.

1. Select **New voucher**, or **Transactions → New voucher**, and choose Expense, Income or Journal. Enter date and narration. Search accounts by code, name, group or tags. The external supplier/invoice reference is optional.
2. Enter the lines. Where applicable, explicitly choose GST treatment, inclusive/exclusive amounts, ITC, confirmed withholding and rounding accounts. Journals use explicit balanced debit/credit lines, including tax where required.
3. For supporting evidence, use **Transactions → Documents**. Prepare a bill, invoice, payment or other supported document, attach PDF/JPEG/PNG evidence and complete its three-person review. Link the approved document to the voucher. A financial document must match the voucher date/total and cannot be posted twice. Reference-only documents stay outside balances.
4. Select **Preview voucher entries** and check accounts, debit/credit totals and tax. **Save voucher draft** persists it; **Save draft & print** produces an identified draft. **Continue saved voucher** opens the exact saved record. Saving does not post it.
5. In **Transactions → Drafts & review**, submit it. The reviewer returns it for correction, rejects it, or approves it. Approval moves it to **Transactions → Ready to post**. The overview work queue opens the corresponding action across all dates.
6. The authorised poster checks and posts it. Review **Transactions → Posted**, the printable voucher and **Reports**. Only posted vouchers affect balances.

Approved ordinary financial documents offer **Prepare voucher with this document**. It carries date, narration, reference and counterparty into the composer; choose and check the classification, amounts and tax. Imported documents instead offer **Continue through source trail** so their original ownership and evidence stay linked.

Correct drafts with **Edit** or **Withdraw unposted voucher**, with a reason. Return reviewed items before correction. Posted items use a **linked reversal**, reviewed and posted normally; **Open linked reversal** and **View original voucher** preserve the two-way trail. **Reconcile in reports** opens the voucher date; check the header dates before exporting.

## 4. Assign existing website records

Open **Transactions → Website sources**. Website finance entries, membership payments, existing supporting documents and historical journals are available for assignment. Event organiser information helps the decision but never assigns ownership automatically. The Events view separates the operational **Event source register** from posted event balances. It shows available event sources before ownership or posting; source amounts are not book balances. Use **Source trail** for one record, or **View source trail** beside a posted event. The operational register lists the most recent 500 available website sources; retained event links open their exact event scope.

Propose the organisation and a reason. Choose **posting required** if the amount must enter this ledger. Use **reference-only** only when it is already accounted for, with an explicit reconciliation reason. A different reviewer approves ownership. Then map to reviewed accounts and prepare the source. Historical journal mappings preserve account classes.

Use **Open linked document** to complete imported document review, then **Continue through source trail** to prepare its voucher. **Open linked voucher** follows the exact draft through review and posting. Imported documents retain original evidence and need review in the chosen book before voucher preparation. Transfers are retry-safe: repeat the existing action after a connection failure, rather than create a second ordinary voucher. Received ownership cannot be reassigned by editing it; use a reviewed accounting correction.

## 5. Review, import and close

**Reports:** choose dates, report scope and rupees, hundreds, thousands, lakhs or crores. Check trial balance, account movements and running statements. Reviewed reporting heads come from master classification. Excel/HTML exports retain scope and units; print HTML to save a PDF. Contents switches control notes, account breakdown, auditor details and company identifiers. An exact closed-period report uses its retained closing snapshot.

**Transactions → Import:** download the relevant master or transaction template, enter data and preview it. Correct every error before committing. Imports create drafts requiring review. Keep voucher keys unique. Withdraw an unreviewed transaction batch to correct it; posted imports require reversals. These normalized templates replace the prototype’s particular workbook layouts.

**Close:** in **Book settings → Periods & closing**, resolve pending vouchers, financial documents and owned sources requiring posting. Request closing with a reason. A different reviewer approves the balanced snapshot. Closing blocks new activity for those dates. Reopening also requires a reason and independent approval. History is retained.

## Are the old 12 setup sections enough?

**No.** They belong to the former shared setup and do not configure the two dedicated books automatically. The route above covers company/year, approved accounts, tax, banking masters, numbering, review responsibilities, categories, openings and reporting. Cost centre references can accompany documents; budget proposals are not automatic enforcement. The former shared ledger’s write routes are closed; original website records remain available for reviewed ownership.

Routine use needs approved setup, assigned people, reconciled openings, correct source ownership and one genuine transaction checked against reports. Automated settlement/ageing, statutory comparative/ratio schedules, TDS catch-up/no-PAN calculation, payroll/depreciation runs, bank reconciliation and budget enforcement are not included. Please identify which are essential next.

## Return your first feedback

In the HTML copy, select **Download feedback**. Alternatively, annotate the PDF and reply through your agreed contact. Nothing is sent or saved automatically. Omit passwords, full bank numbers and personal records.

| Please tell us | Your response |
| --- | --- |
| Reviewer, role, date and organisation | |
| Document-only or live; could you follow without a call? | Where did you get stuck? |
| Setup, voucher, document, source, report and closing | Mark each Pass, Blocked or Not tested. |
| Details needing confirmation | Identity, ownership, tax/date example, numbering and responsibilities. |
| A problem to reproduce | Book/screen; action; expected result; actual result or exact error. |
| Three priorities and next step | Impact; another review, correction or setup help. |
