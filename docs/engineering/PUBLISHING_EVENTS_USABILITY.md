# Publishing and event workflow improvements

## Scope and preservation

Baseline main f960c2f, fetched and aligned with origin/main before edits.
Pre-existing next-env.d.ts modification is excluded from commits and preserved
byte for byte. Use installed tools and native synthetic PostgreSQL only; no
Docker, package installation, production database writes or content migrations.
Publish/review permissions, private portrait storage and optimistic concurrency
remain at existing server boundaries. No automatic membership approval or
production group reassignment is inferred from screenshots.

## Request checklist and implementation plan

| Request | Approach | Acceptance |
| --- | --- | --- |
| Distinct Office Bearers and Executive Committee sections | Render published groups under their own headings; omit group name from person cards; retain designation | Two group headings, separate rosters, designation on cards |
| Individual order | Expose existing assignment order in public profile editor | Lower order first; President 1, Joint Treasurer 2 can be configured |
| One profile creation flow | Group, designation and order in editor; automatically save a private draft when uploading first portrait | Save/publish without leaving editor; review-only roles cannot bypass approval |
| Consistent IST, 12-hour clock | Explicit hour, minute and AM/PM buttons over existing IST conversion | Noon/midnight and afternoon roundtrip |
| Reusable speakers | Authorized dropdown backed by saved event speakers, with photo snapshots | Reuse photo/details; editing selected copy does not change past event |
| Flyer layout | Two-column flyer/details on desktop, stacked on mobile; preserve image aspect ratio | No cropped flyer; narrow-screen layout stays usable |
| Upcoming ribbon | Title-first hierarchy, distinct gold time and secondary venue/speakers, gentle dot pulse | Keyboard focus and reduced motion; no persistent blinking text |
| Membership column | Distinguish recorded member number from missing TPA membership plan | Never approve TPA membership based on an unverified number |
| Smart participant search | Enter applies words, quoted phrases, field:value and exclusions | Payment/status match whole values; phrases and multiple terms combine |
| Participant editing | Inspect current sheet preview/apply path and test updates | Corrections retained without duplicate people or payment mutation |
| Event reminders | Assess existing reminders, announcements and Resend services | Document audience coverage and provider costs; send no real messages |
| Participant export | Keep downloadable roster; event name/date/time in first row; event key bound import | Roundtrip, leading zero identifiers, formula rejection and wrong-event rejection |
| Safe push | Run focused and integration/browser checks; review exact diff | Exclude pre-existing edit, commit verified scope, monitor CI |

## Visual plan and review

Retain the association's fonts and palette: deep navy #102638, blue #23485c,
gold #ffe09a, ivory #fff8e9, secondary blue #b9d1df. Keep the event title
strongest, date/time gold, venue quieter, speakers on their own line. Use a
brief two-pulse dot cue with reduced-motion support. The flyer belongs beside
the facts on wide screens, above them on narrow screens. No new fonts/assets,
rewritten event copy, stretched images or autoplay carousels are needed.

## Notification assessment

The platform already integrates Resend (src/lib/email-provider.ts), queues
event updates, schedules persisted reminders (src/lib/event-reminders.ts) and
provides Announcements in event details. Reminder scheduling joins platform
event_registrations and event_registration_contacts, so imported-only roster
overrides are not automatically covered. Never claim that all imported
participants receive these reminders. Past registers are not consent lists.

Resend's published free transactional allowance is 3,000/month, 100/day:
https://resend.com/pricing (checked 23 December 2026). A 105-person event
already exceeds one day's entire free allowance, before login/welcome mail.
Retain the established delivery, dedupe and eligibility controls. A useful
follow-up would preview recipients from the current roster, deduplicate by
email, exclude cancelled/invalid recipients, obtain confirmation and enqueue
within provider limits; time-sensitive sends require capacity for the whole
audience. This task sends no messages and enables no provider settings.

MSG91 SMS has channel charges, rather than an ongoing free SMS service:
https://msg91.com/in/pricing/sms and https://msg91.com/in/pricing/campaign.
Email through the existing Resend integration is the least disruptive option;
use verified sender DNS, server-held credentials and current delivery logs.

Brevo is a free-capacity alternative: its current free plan provides 300 emails
per day, enough for 105 recipients if the remaining daily quota permits:
https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan
(checked 23 December 2026). It would require a separately tested provider
adapter, account/sender setup and delivery-event handling; it has not been
silently substituted for Resend. No provider guarantees inbox arrival.

## Evidence

Local verification, using installed software only:

- Production web and both worker bundles build successfully.
- All 215 unit tests pass, with zero skips. The nine focused publishing/event
  tests include spreadsheet roundtrip, leading zero identifiers, wrong-event
  rejection, formula rejection, 1,000-row limit, private-field isolation and
  midnight/noon/afternoon IST conversions.
- Nine synthetic integration/browser scenarios pass on a disposable native
  PostgreSQL database and loopback object-storage stub. These exercise separate
  public group sections, President before Joint Treasurer, stale-save rejection,
  first-photo autosave/upload, portrait privacy until publication, publishing
  without leaving the editor, saving 3:30 PM IST as 10:00 UTC, reused speaker
  photos, edited participant export re-import without duplicates, smart search,
  mobile overflow and reduced motion. Screenshots were visually inspected.
- Full existing event-flow acceptance passed: booking/payment permissions,
  simultaneous last-seat registration, reminders/quotas, worker recovery,
  signed delivery events, and desktop/tablet/phone registration and attendance.
- Lint, typecheck, repository structure and diff whitespace checks pass.
- One unit run encountered a Windows EBUSY lock while cleaning a temporary
  runtime fixture; the complete 215-test rerun passed. No application code was
  changed to bypass that check.

Evidence is under ignored `.local/publishing-events/` (acceptance.json, build.log,
unit-final.log, focused.log, lint.log, typecheck.log, screenshots), and existing
event-flow `.local/event-flow/2026-12-23T09-34-58.165Z/acceptance.json`.

Limits: no real email delivery, SMS sending, production storage writes or
production profile/member edits were performed. Real cloud transport and local
container-runtime checks were not exercised; Docker was not used. No software
installation or package dependency changes were needed. Existing content and
historical migrations remain intact. The actual production profile order can
be set in Publishing: R N Singh 1, Prem Suman 2, then Publish to site; the
synthetic test proved this order without changing those production records.

## Exact task files

- `docs/engineering/PUBLISHING_EVENTS_USABILITY.md`
- `src/app/api/staff/event-sheets/route.ts`
- `src/app/api/staff/event-speakers/route.ts`
- `src/components/event-manager.tsx`
- `src/components/event-sheet-upload.tsx`
- `src/components/event-speakers.tsx`
- `src/components/events-workspace.module.css`
- `src/components/events-workspace.tsx`
- `src/components/governance-card.tsx`
- `src/components/homepage-motion.module.css`
- `src/components/homepage-view.tsx`
- `src/components/ist-time-input.module.css`
- `src/components/ist-time-input.tsx`
- `src/components/public-content-view.tsx`
- `src/components/public-governance.tsx`
- `src/components/public-profile-editor.tsx`
- `src/components/publishing-groups.tsx`
- `src/domain/event-sheet-context.ts`
- `src/domain/onboarding-import.ts`
- `src/domain/participant-search.ts`
- `src/domain/publishing.ts`
- `tests/publishing-events-usability.test.ts`
- `tests/publishing.test.ts`
