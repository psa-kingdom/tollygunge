# Admin interface inventory

This inventory describes the routes present in the current checkout. It distinguishes protected workflows from the synthetic design preview.

| Route | Current implementation | Status |
| --- | --- | --- |
| `/admin` | `AdminDashboardView`, operational overview, attention, activity | Protected, live data |
| `/admin/workspaces/members` | `MembersWorkspace` | Protected, live data |
| `/admin/workspaces/verification` | `VerificationWorkspace` | Protected, live data |
| `/admin/workspaces/onboarding` | `BulkOnboarding` | Protected, live data |
| `/admin/workspaces/onboarding-email` | `OnboardingEmailSettings` | Protected, live data |
| `/admin/workspaces/imports` | `HistoryImport` | Protected, live data |
| `/admin/workspaces/communications` | `CommunicationsWorkspace` | Protected, live data |
| `/admin/workspaces/content` | `ContentWorkspace` | Protected, live data |
| `/admin/workspaces/events` | `EventsWorkspace` | Protected, live data |
| `/admin/workspaces/crm` | `CrmWorkspace` | Protected, live data |
| `/admin/workspaces/reports` | `OperationsReports` | Protected, live data |
| `/admin/workspaces/payments` | `PaymentsWorkspace` | Protected, live data |
| `/admin/workspaces/membership-plans` | `MembershipPlansManager` | Protected, live data |
| `/admin/workspaces/payment-details` | `PaymentDetailsManager`, `OrganiserUpiManager` | Protected, live data |
| `/admin/workspaces/access` | `StaffAccess` | Protected, live data |
| `/admin/workspaces/payments/events/[eventId]` | Event payment details | Protected, live data |
| `/admin/content/[id]` | Private saved draft preview | Protected, live data |
| `/preview/admin` | Dashboard with synthetic metrics and review queue | Preview only |
| `/preview/admin/workspaces/[workspace]` | Synthetic workspace samples | Preview only |

The shared staff shell and portal style sheets cover the protected workspaces. Module components also have their own CSS. The preview workspace pages are separate from the protected workspaces and do not demonstrate the full live workflows.

## Current redesign coverage

- Shared staff navigation, header, page spacing, form controls, buttons, and common table surfaces have revised styling. The rail has a fixed width and cannot expand over content.
- The dashboard has a revised metric composition, inline metric details, a priority filter, and a compact activity feed.
- Protected module components retain their existing internal layouts and interaction patterns. They require module-by-module redesign and authenticated review.
- The synthetic preview workspaces remain separate demonstrations. They should not be counted as completed redesigns of their protected counterparts.

No award nomination or award management route exists in this checkout. Adding one requires a product and data model implementation. Historical finance and membership series are not available in the dashboard response, so trend charts cannot be derived from the current overview payload.

## Verification still needed

- Review every protected module with a staff account and configured database.
- Exercise record details, forms, dialogs, permissions, and transaction paths using appropriate test data.
- Compare desktop and mobile rendering on the real routes.
- Check nested content and event payment pages separately.

These checks cannot be completed through the synthetic preview. Do not treat a successful preview render as verification of a protected workflow.
