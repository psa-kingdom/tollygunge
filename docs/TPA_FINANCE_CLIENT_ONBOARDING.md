# TPA Finance: first review guide

Version 1.1 · Live release verified 25 December 2026 · For the association's finance team

## Start here

Use this guide to review the finance platform and return your first feedback. You can give useful feedback before completing setup. Allow about 30 minutes for the first review; accountant decisions and approvals may take longer.

**Current position:** the setup improvements are live and ready for guided setup and first feedback. The 25 December check found zero ledger accounts, no accounting periods, 0/12 setup sections approved and source posting disabled. The association must supply and approve its real configuration before routine processing. Existing saved drafts remain available; saved does not mean approved.

**Are the 12 sections enough?** They record the configuration proposal. Each needs a different authorized reviewer's approval. Accounts, periods, a reconciled opening position, separate source activation and a successful transaction rehearsal are also needed. Report previews are not approved financial statements.

## 1. Open the platform

Open [TPA Finance](https://tpassociation.org/admin/workspaces/payments) and sign in with your own staff account. If Finance or an action is missing, record it in the feedback form; the platform administrator must check your assigned access. Do not share passwords.

For first feedback, view Overview, Setup and Accounting. An assigned finance administrator may enter real setup details once the accountant has approved the inputs. Use a separate test environment for fictional transactions and the practice tasks on page 4. If none is available, mark those tasks "Not tested" and still return feedback. Do not activate posting as a trial.

## 2. Resolve the empty account dropdown

An account mapping connects a type of income or expense to a ledger account. The current dropdown is empty because no ledger accounts exist.

In **Setup > Account mappings**, select **Add ledger account**. Enter an accountant-approved code, name and class, then select **Create ledger account**. The choices refresh while your section edits are retained. This form is also available in Opening balances and Bank & cash. Groups and supplier names do not create ledger accounts.

The alternative route is **Finance > Accounting > Chart of accounts**, near the bottom of that page. Use **Create account**, then return to Setup. The live pickers show only active accounts of the required class. Empty choices explain which class is missing; create the approved account first.

## 3. Gather the decisions

- Ask the finance administrator to prepare setup and a different authorized reviewer to approve it. Supporting documents use three distinct people: preparer, verifier and final approver.
- Ask the accountant for the year dates, cash/accrual basis, account codes and mapping choices, opening trial balance, and GST/TDS decisions.
- Bring bank/cash labels, last four bank digits, document prefixes, approval responsibilities, categories and any cost centres/budgets.
- Create the approved accounting period under **Accounting > Financial periods**. Check both dates carefully; period boundaries cannot be edited through this form.

---

# Complete setup: sections 1 to 6

Drafts may be incomplete. Save progress, then submit only when the information is correct. Use the accountant's actual decisions; examples in the supplied HTML are not association settings.

| Section | What to enter | Check before submitting |
| --- | --- | --- |
| 1. Financial year & method | Start month, cash or accrual basis, INR and Asia/Kolkata. | Create an accounting period beginning in the chosen month first. Agree the cutover date and basis with the accountant. |
| 2. Opening balances | Opening date and balanced debit/credit lines. If the real opening position is zero, explicitly choose Yes for zero opening balances. | Both sides must match. A saved or approved proposal does not post an opening journal; arrange a separately reviewed opening entry and reconcile it. Never choose zero just to pass setup. |
| 3. Account mappings | Select the six ledger destinations shown below. | Create active ledger accounts first. Confirm the correct class and purpose with the accountant. |
| 4. GST & TDS | Explicit Yes/No applicability decisions. If applicable, complete the visible identity/rate fields and reviewed policy details. | Rates in basis points: 900 means 9%. Additional voucher GST rates use percentages. These are input-format examples, not recommended rates. The platform does not determine legal applicability. |
| 5. Bank & cash | Add at least one bank or cash row with a label, kind and asset ledger. For banks, enter only the last four digits; IFSC is optional. | Check the linked asset account. This proposal does not connect a bank, import a statement or transfer money. |
| 6. Document numbering | Invoice, bill, receipt and voucher prefixes; starting sequence. | Prefixes use 2-16 uppercase letters, numbers or hyphens; sequence starts at 1 or above. Agree how existing numbers will be preserved. Setup approval does not make draft identifiers official document numbers. |

## Choose accounts for section 3

- **Income class:** Membership income for membership receipts; Event income for event income/participant receipts; Other income for other receipts; Refund for reversing income. Ask the accountant which income account to use for refunds.
- **Expense class:** Expense for operational spending.
- **Asset class:** Settlement for the bank/cash destination used by source posting.

**One settlement mapping:** listing several banks in section 5 does not make the source-posting engine choose between them. Review multi-bank handling before activation. Avoid posting the same receipt through both a manual journal and a source journal.

---

# Complete setup: sections 7 to 12

| Section | What to enter | What it does today |
| --- | --- | --- |
| 7. Approval hierarchy | Preparation, review and posting roles; threshold in paise. | Stores the proposed policy. It does not grant staff access or automatically change approval thresholds. The administrator assigns actual access separately. |
| 8. Cost centres | Event/department codes and names, or explicitly confirm none yet. | Records the setup proposal. It does not automatically create event allocations or enforce spending limits. |
| 9. Budgets | Budget code and planned income/expense in paise, or explicitly confirm no budget yet. | Records planning inputs. It does not enforce expenditure controls or produce a complete budget-monitoring workflow. |
| 10. Suppliers & customers | Names and supplier/customer type, or explicitly confirm none yet. | Records the initial proposal. For usable document counterparties, add the party separately in **Documents > Add a counterparty**. Party names are not ledger accounts. |
| 11. Finance categories | At least one income category and one expense category, one distinct name per line. | Records the proposed classifications. Existing operational category records are separate; do not assume this list updates every finance screen. |
| 12. Reporting preferences | Association/commercial layout, draft-preview choice, PDF/Excel preference; optional entity label and policy notes. | Records presentation preferences and reviewed notes. It does not create certified statements, activate a preferred export everywhere or turn policy text into automatic calculations. |

**Amounts:** in setup fields marked paise, INR 100 = 10,000 paise. Voucher and manual-journal fields marked rupees accept INR 100 as 100. Confirm units before saving.

## Save, submit, approve

1. The preparer completes a section and selects **Save draft**. Check the saved notice before moving away.
2. The preparer selects **Submit for review**. Validation may identify missing details or prerequisites. Correct them, save again and resubmit.
3. A different person with review access opens the same section and selects **Approve section**. The preparer cannot approve their own section, even if they also hold a senior role.
4. Repeat until the counter shows **12 / 12 sections approved**. Saved and submitted sections do not count as approved.
5. To correct an approved section, use **Revise approved section**, save and repeat review. The earlier approved version is retained for audit. Setup changes close the source-posting readiness gate.

**The live page protects unsaved edits:** it asks before leaving a changed section or tab, and blocks Submit until your latest edits are saved. Explicit zero/none choices and a blank optional IFSC are supported. Never enter invented balances or rows to complete setup.

**If blocked:** record the section and exact message. Setup has no Return/Reject action; the preparer revises and resubmits.

---

# Try the first review journey

Use a designated test environment with fictional data. Ask the platform administrator for the test link and separate staff access through the usual secure channel. Until these are supplied, complete the read-only review and mark write tasks "Not tested".

## A. Check navigation and setup

Open Overview, Setup and Accounting. Find Chart of accounts and Financial periods. In the test environment, create the approved practice accounts/period, then complete one setup draft. Reload and confirm the saved values remain. Have the reviewer submit feedback on the wording and required details.

Expected: account choices become available after creation; saved data survives reload. A page that loads with no accounts is not evidence that a voucher can be saved.

## B. Prepare a simple voucher

In **Accounting > Vouchers**, choose Expense, an open period/date, a practice bank/cash ledger and an expense ledger. Add one item for INR 100, a description and narration. Use Non-GST only for a fictional non-GST test case agreed for the rehearsal. Select **Preview account entries**, then **Save draft voucher**.

Expected: debit expense INR 100 and credit bank/cash INR 100. The journal queue shows a draft. Ledger balances remain unchanged until posting. Select **Daybook** and **All statuses, including proposals** to see the draft.

The preparer submits the journal. A different authorized reviewer approves it and an authorized posting user selects **Post**. Reload, check the ledger movement and download the filtered Excel report. Check its account names, dates and amounts. If correction is needed, prepare a linked reversal through the review flow; posted entries are retained.

## C. Review supporting documents

Under **Documents**, add a fictional supplier/customer and prepare a small draft of the relevant type: invoice, bill, purchase, expense, receipt, payment, contra or credit note. Submit, have a second person verify and a third person approve. Review any supporting evidence only in the designated test storage environment.

Expected: approval is recorded, but does not pay a supplier, issue official numbers or automatically post a ledger journal. An approved supporting document can be linked to a voucher. Avoid recording the same transaction twice.

## D. Review advanced items only if relevant

Try a multi-item voucher with accountant-approved GST treatment, inclusive/exclusive values, rounding and confirmed withholding. Check the preview against an independently prepared example. The supplied HTML's thresholds and rates are not a substitute for approved tax policy. Record untested cases.

## E. Activate source preparation after readiness

After all 12 sections are approved and opening balances reconcile, go to **Accounting > Source-to-ledger control**. The administrator requests activation; a different reviewer approves. Select an eligible source and **Prepare journal**, then use the journal's normal submit/approve/post steps. This is deliberate preparation, not background automatic posting. Revising setup requires renewed activation review.

---

# What from the supplied review is covered?

The attachment is a working browser prototype with sample masters and in-memory vouchers. It is not a connected production ledger or a durable shared record system. Its labels, sample tax tables and buttons are reference material. The website implements the following parts with its own controls.

| Reference area | Platform position for first feedback |
| --- | --- |
| Expense and income vouchers; multiple items | Available under Accounting. Preview and save a draft before independent review/posting. |
| GST split/IGST, inclusive/exclusive values, tax credit versus cost and rounding | Voucher calculations are implemented. Accountant-approved policy and suitable tax/rounding accounts are needed. Review the calculated lines. |
| TDS rules and threshold catch-up | Enter a confirmed withholding amount and basis. Automatic section-specific thresholds, catch-up deductions and TCS are not implemented as a compliance engine. |
| Journal builder and pending review | Manual journals and voucher drafts use independent review. Draft/submitted/approved proposals stay out of posted balances. |
| Master creation and chart of accounts | Ledger codes/classes exist. Nested groups and purposes are configurable. The prototype's full master fields, statutory classifications and party-to-ledger automation are not fully reproduced. |
| Supplier/customer masters and attachments | Operational counterparties and controlled evidence exist separately from setup proposals. Supporting-document approval uses three people. |
| Ledger balances and account statements | Posted opening movement, debits, credits, closing and running balances; period/date/account filters and Excel export. Opening movement requires actual posted entries. |
| Daybook and draft visibility | Posted default; switch status filter to review proposals. Status remains visible. |
| Numbering, entity settings and accounting policies | Reviewed setup fields exist. Policy notes are descriptive; official numbering and complete runtime application of all preferences remain unfinished. |
| Balance sheet, profit/loss, detailed notes, ageing, ratios and signed statements | The full prototype statement pack is not implemented. Current trial balance and income/expenditure views are analytical previews requiring review. |
| Bulk workbook/CSV and prior-year import, undo/reset | No equivalent general ledger-master/voucher/prior-year importer is provided by this update. Existing membership/event imports serve their own workflows. Arrange a reviewed migration plan; do not upload a full ledger expecting automatic conversion. |
| Bank workflows, payments, budgets and statutory automation | Bank/cash setup is descriptive. Full bank-statement reconciliation, document settlement/allocation, automatic budget enforcement, payroll and depreciation remain further work. Setup does not move money. |

## What must happen before live use?

The association supplies and approves the financial decisions. The platform team confirms the released version, staff access, recovery arrangements and a safe migration plan. Together, reconcile opening balances and one sample period; verify evidence access, review/posting, correction and exports. Approve source treatment and duplicate-prevention procedures before activation.

First feedback can begin now. Routine live processing needs the above rehearsal and agreement on the unfinished features that matter to your work. There is no assumption that 12 approvals certify complete onboarding.

---

# Return your first feedback

Review using this document alone. If an instruction is unclear or an expected action is missing, record that as feedback instead of guessing. You do not need to complete all 12 sections to respond.

**Your name / role:** ____________________

**Review date and environment:** ____________________

**Version/build shown, if known; device/browser:** ____________________

## Mark each task

Use Pass, Blocked or Not tested. For a blocker, add the exact message and the first step at which you could not continue.

| Task | Result | What happened / change needed |
| --- | --- | --- |
| Sign in and find Finance | | |
| Understand the 12 setup sections | | |
| Find/create accounts and choose mappings | | |
| Save and reload a setup draft | | |
| Use independent setup approval | | |
| Preview/save a voucher | | |
| Review/post and reconcile the ledger | | |
| Review a supporting document | | |
| Filter/download a report | | |
| Understand activation and remaining limits | | |

## Tell us what to fix first

**Could you follow this guide without a call?** Yes / Partly / No

**Section or screen; action taken; expected result; actual result:**

________________________________________________________________________

**Exact error; repeatable steps; redacted screenshot if useful:**

________________________________________________________________________

**Most important missing capability; impact on your work:**

________________________________________________________________________

**Decision:** Ready for another test / Needs correction / Need help with setup decisions

Return your answers to the guide's sender through your agreed channel. In HTML, type below and select **Download feedback** before closing; nothing is sent or autosaved. In PDF, annotate or reply using these headings. Omit passwords, full bank numbers and personal records.

Basis: client HTML reference dated 23 December; deployed platform and live checks on 25 December 2026. Full write/approval journeys were tested separately with fictional data; live checks preserved financial records. This is a product guide, not statutory sign-off.
