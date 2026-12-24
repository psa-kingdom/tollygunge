# Event experience and notification plan

Scope confirmed after traversing the live landing-page ribbon/public popup and
the admin event details, registrations, announcements and edit form.

## Verified gaps and preservation

- The ribbon hardcodes TPA although this event stores `CA CP Study Circle`.
  Keep the existing organiser keys and payment-account linkage. Display the names
  **Tollygunge CA CPE Study Circle of EIRC of ICAI** and **Tollygunge Professional
  Association** through one display helper.
- Public and admin summaries have separate layouts. Extract a shared responsive
  poster/facts summary; retain existing registration/payment actions and access.
- Homepage promotion is automatic. Add an independently saved, versioned ribbon
  schedule (IST), without saving/re-versioning the event or queuing event-update
  mail. Keep existing unconfigured events' current visibility; new events opt in.
- Photo uploads already append asset records; the cover image is intentionally
  replaceable. Make that distinction explicit and show a manageable resource
  library. Keep append uploads and existing eligibility/publication controls.

## Notification design

Email and in-account invitations are separate channels. Add a full-width event
notification centre, with drafts, recipient review, explicit release, pause,
per-recipient channel status and audit history. No release/send action will be
used against production during implementation or acceptance.

Audiences cover registered participants (including imported rows) and eligible
TPA accounts, or their combined audience. Available in account, explicitly marked as read, provider accepted and
provider delivered are distinct facts. A personalized invite appears in the bell
and an account workspace after explicit release. A missing account is shown as
unavailable; no account is silently created. New recipients require selection and
review, rather than inheriting permission to send without an administrator's choice.

Reuse encrypted mail payloads, provider receipts, signed webhooks, suppression,
quota checks and durable idempotency. Recheck event/audience state at delivery;
stale, cancelled or inaccessible invitations must not send. Preserve campaign
consent rules for unregistered accounts and service notices for registrants.
Respect held-account access and member-only event visibility. Keep existing
onboarding, reminders and announcements operating independently.

Resend's published free plan currently lists 100 emails/day and 3,000/month;
actual provider usage/reset data is authoritative. Existing security-email reserve
is preserved for bulk invitations. Queues wait until quota reset rather than
marking waiting mail delivered. Unknown delivery remains unknown.

Sources: https://resend.com/pricing,
https://resend.com/changelog/idempotency-keys,
https://resend.com/docs/webhooks/retries-and-replays.

## Media design

One cover image plus an append-only photo/resource library. Support documents,
HTTPS recording/YouTube links, and bounded MP4/MP3/WAV uploads, with explicit file
signature/MIME/size checks scoped to event assets. Do not widen private-document
limits. Use controlled playback without autoplay; never fetch remote recordings
on the server. Replacements get a new object identity and archive the old record
only after successful storage/transaction, retaining original content.

## Acceptance and rollout

Use installed tools and native disposable PostgreSQL, never local Docker. Cover
organiser labels/payment identity preservation, banner scheduling, shared layouts,
private/public resources, multiple-photo append/replacement failures, imported
recipient reconciliation, cross-account access, no-release/no-send defaults,
quota waits/resume, webhook status, pause/stale events, and personalized bell and
workspace views. Run a second source/diff/data-preservation pass before any push.
Production verification stays read-only; protect the upcoming event and its
registrations. Exclude the user's pre-existing `next-env.d.ts` edit from commits.

## Operational boundaries

Account publication and email are explicitly released together or separately by
channel. Held/archived accounts and inaccessible member events are excluded.
Unregistered accounts without promotional consent still receive an eligible
in-account invite when selected; their email reason remains visible. A known
registration email does not silently create an account. Selecting new registrants
is a new administrator decision. Existing released receipts are not duplicated.

The email role gets SELECT on plans and receipts, plus UPDATE on the plan's
`updated_at` column solely to permit a PostgreSQL row lock. The version trigger
rejects an actual timestamp-only update; business columns remain ungranted.

Event edits require saving and explicitly reviewing the invitation plan again.
Only never-attempted mail can be refreshed with new event details. Previously
attempted stale messages require separate review and cannot reuse an idempotency
key with changed content. Uploaded recordings are bounded at 20 MB; larger files
use HTTPS links. Playback uses full authorized streams, without byte-range seek
support. Private verification-document limits are unchanged.

## Verified local acceptance - 24 December 2026

- Isolated production build, lint, TypeScript, 233 unit tests, indexed repository
  structure and staged diff checks passed. One Windows temporary-directory
  cleanup lock passed its individual rerun and the complete 233-test rerun.
- The nine event-experience scenario groups passed twice, including a real
  browser, restricted web/email roles, personalized bell/workspace/read state,
  explicit no-send drafts, quota reserve/reset, pause/resume, late registrations,
  deduplication, audience expansion, changed-event reapproval, gallery append and
  resource metadata changes. All releases were in disposable synthetic databases.
- Existing website control, event flow/payment table, engagement/resource access
  and operational browser suites passed. Local-only test copies redirected the
  older hardcoded QA port/build paths to native PostgreSQL 55479 and the isolated
  `.next-finance-event-experience` output; tracked guards were unchanged.
- Migrations 079-081 applied transactionally to the existing production service.
  Thirty-three existing tables were fingerprinted before/after and matched. Four
  new configuration/invitation tables remained empty. No grants changed and no
  invitations were released. Asset comparison ignores only the new null
  `replaces_id` column, retaining every pre-existing field in the fingerprint.
- No local Docker, software installation, production registration, message send
  or production media upload was used. Real provider delivery and recording
  playback with client-supplied files remain untested; synthetic transport and
  file-signature fixtures are not provider/content acceptance.

## CI compatibility follow-up

The first hosted run exposed a legacy HTTP fixture cleanup that hard-deleted an
event now protected by ribbon history. Production constraints were retained.
Operations acceptance now requires an explicitly disposable loopback test DB and
retires its fixtures with that DB/container. Both supported HTTP harnesses set
this contract; the native acceptance harness verifies complete DB retirement.
The full HTTP batch passed 12/12. Ribbon/landing browser assertions now verify
the correct Study Circle organiser and the shared Event summary region; all six
desktop/tablet/phone cases passed. Lint and TypeScript passed for the follow-up.
