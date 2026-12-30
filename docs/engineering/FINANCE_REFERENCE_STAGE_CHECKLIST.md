# Finance reference: spoken requirements and stage checks

26 December 2026. Applies to `codex/integrated-finance-ledger`.

The reference describes one company. The implementation has independently
scoped Association and Study Circle books. Organization identifiers, rates,
opening balances and ownership are not inferred from the reference examples.

The 3:54.87 recording was transcribed locally with Faster Whisper base/int8.
Private timestamped text and confidence metadata are in ignored
`.local/ledger-release/reference-transcript.txt` and `.json`. This is machine
transcription, not a certified verbatim record. Ambiguous phrases such as the
tax section example, the report/ratio name and the approval-remark wording must
not be treated as exact implementation specifications.

| Recording | Spoken requirement / reference stage | Implementation and evidence boundary |
| --- | --- | --- |
| 00:03–00:31 | Main work on vouchers; onboarding under Settings, company/address/entity/tax identity | Separate book choice and explicit active name; reviewed Company settings. Optional entity type added. PAN remains an explicit input; no automatic identifier extraction or provider verification is claimed. |
| 00:31–00:47 | Primary section reference followed by previous section/description | Configurable primary reference, previous label, description and policy source already exist. No legal renumbering or rates adopted from the recording. |
| 00:47–01:17 | EXP/category/date/sequence; configurable date order | Existing supported pattern tokens include prefix, category, year/month/day, financial year and sequence; reviewed numbering snapshots remain retained. |
| 01:17–02:06 | Report selection and inclusion switches change export contents | Report/unit controls and company-specific Excel/printable HTML output exist. Disclosures are reviewed inputs. Automatic statutory statements, ratios and party ageing remain outside the accepted adapter. |
| 02:06–02:46 | Expense/vendor/GST/input credit/withholding, attachments; supplier invoice optional | Multi-line voucher, server preview, confirmed withholding and linked approved documents. Invoice input is optional. Automatic threshold/catch-up/no-PAN withholding is still a gap, not implemented by storing threshold settings. |
| 02:46–03:15 | Pending edit/review/confirmation then Daybook | Draft/submitted/returned/rejected/approved/posted states; independent review and immutable posting. Only posted lines affect ledger totals. The prototype's different immediate-booking semantics are not copied. |
| 03:15–03:41 | Expense/asset/liability/income/equity masters; configurable/readable accounts | Reviewed masters and profile amendments retain identity; server search supports multiple tags. Further reference variations need individual coverage, not a blanket all-controls claim. |
| 03:41–03:54 | Reports and imports for vendor/customer/cash/bank/other accounts | Master template, validated preview and reviewed drafts; separate voucher/opening/prior-year import adapter with duplicate protection. Earlier source records retain reviewed ownership. |

## Current visual direction

Preserve the supplied screenshot hierarchy: organization and period first,
module strip second, voucher entry beside its review preview on desktop, stacked
on narrow screens; grouped Company/TDS/Numbering/Statements settings. Use the
existing TPA design tokens and keyboard focus states. Never imply verification,
statutory compliance or posting merely because a preview balances.

## Current test method

`scripts/test-ledger-book-configuration.mts --live-review` is local/disposable
only. It displays paced stages, captures numbered screenshots, and checks both
organizations, approvals, posting, source ownership, corrections, periods,
imports and reports. API/database assertions and browser-entered actions remain
separately described in the owning verification document. No production action
or all-reference-controls acceptance follows from a synthetic run.
