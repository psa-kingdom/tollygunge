# Past events, photo uploads and website group order

Past dates can be saved in the event editor. A notice identifies a past start
date; the explicit **Publish past event** action confirms historical publication.
The API requires that confirmation, keeps optimistic version checks and staff
permissions, and closes booking and automatic reminders at publication. Paid
history can be published without configuring a current collection account.
Future-event collection account validation and payment snapshots retain their
existing behavior. Completed or archived events still require reopening before
correction.

Website photo inputs accept static JPEG, PNG and WebP source files up to 40 MB
and 60 megapixels. Browser processing fits photos inside 2400 pixels, strips
metadata by redrawing and progressively reduces dimensions to fit the upload
budget. JPEG stays JPEG; PNG/WebP becomes PNG to preserve transparency. Speaker
portraits retain their existing square crop. Event banners use a smaller upload
budget. Existing server size limits, signature checks, normalization, storage
access and publication review remain in force. This applies to editorial media,
page images, profile portraits, event photos, banners and speakers. Financial
proofs, payment QR images and documents retain their existing rules.

In Publishing → Member profiles → Manage groups, **Move up** and **Move down**
immediately update published group order on the same website page. Root groups
can move across that page's placement areas; subgroups move only within their
parent. Founding Members on About remains independent from Governance. Only the
order fields change, so unpublished names or content are not published by a
move. Concurrent stale actions are rejected; each move is audited. Public
rendering preserves individual member order and displays each original placement
area's copy/media once. Canonical page content records are not rewritten.

The home event ribbon uses a pinned upcoming-event label, fixed IST date and
flowing event details inspired by the supplied HTML reference. It uses local
brand styles and dynamic event data, with no imported scripts or remote fonts.
Ribbon branding identifies Tollygunge Professional Association; the stored event
organiser and collection account owner are unchanged. There is no play/pause
button. Hover or focus pauses movement, Escape on the event link stops it and
reduced-motion preferences show wrapped static details. The event link remains
outside the moving content; the decorative copy is hidden from assistive tools.

Regression coverage: `tests/profile-group-order.test.ts`,
`tests/governance.integration.ts`, `tests/browser/website-photo.spec.ts`,
`tests/browser/event-ribbon.spec.ts` and `scripts/test-event-flow.mts`.
Use disposable synthetic databases and a local storage/mail sink for mutations;
do not test registrations, publications or notifications against production.
