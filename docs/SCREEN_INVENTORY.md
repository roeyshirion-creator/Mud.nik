# Screen inventory (S01-S59)
Legend: **done** = implemented, wired to the real API, screenshot captured at 390x844 (`web/screenshots/`), automated layout checks pass (no horizontal overflow, targets >= 44, labelled controls, no console errors). **partial** = some of the spec is missing (stated). **deferred** = not built. API-level behaviour is covered by `server/test/*`; UI flows have **no automated E2E tests yet** (screenshots + layout assertions only).

| S | Screen | Route | Component | API | Status |
|---|---|---|---|---|---|
| 01 | Welcome | `#/` | entry.tsx `Welcome` | - | done (he + en) |
| 02 | Age gate | `#/age` | `AgeGate` | `POST /api/auth/age-check` | done |
| 03 | Guardian consent | `#/consent` | `GuardianConsent` | invitation model (guardian issues invite) | partial: explains the flow; no "send verification" to a guardian email (email delivery blocked) |
| 04 | Login | `#/login` | `Login` | `POST /api/auth/login` | done |
| 05 | Recovery | `#/recover` | `Recovery` | `POST /api/auth/recover`, `/reset` | partial: link goes to an outbox row; email provider not wired, no reset screen in UI |
| 06 | Household access | `#/join` | `Join` | `POST /api/auth/register`, `/api/invitations/redeem` | done |
| 07 | Payment request | gate | billing.tsx `EntitlementGate` | `POST /api/billing/request` | done |
| 08 | Pending payment | gate | `EntitlementGate` (pending state) | `GET /api/billing/status` | done (refresh = reload) |
| 09 | Expired membership | gate | `EntitlementGate` | entitlement 402 | done |
| 10 | Child home | `#/home` | home.tsx | tasks/points/events/leaderboard | done |
| 11 | Parent home | `#/home` | `ParentHome` | tasks/approvals/events | done |
| 12 | My tasks | `#/tasks` | tasks.tsx `Tasks` | `GET /api/tasks?scope=mine` | done |
| 13 | Open tasks | `#/tasks?s=open` | `Tasks` | claim / complete | done |
| 14 | Task detail | `#/task/:id` | `TaskDetail` | `GET /api/tasks/:id` | partial: no comments |
| 15 | Task editor | `#/task-new` | `TaskEditor` | `POST /api/tasks` | partial: create only (edit exists in API, not UI) |
| 16 | Recurrence editor | sheet | `RecurrenceSheet` | `POST /api/recurrence/preview` | done |
| 17 | Completion sheet | sheet | `CompletionSheet` | `POST /api/tasks/:id/complete` | partial: text proof only (no photo upload) |
| 18 | Help request | sheet | `HelpSheet` | `POST /api/tasks/:id/help` | partial: no proposed-deadline field in UI |
| 19-20 | Approval queue/detail | `#/approvals`, `#/approval/:id` | `Approvals`, `ApprovalDetail` | approve / reject | done |
| 21 | Leaderboard | `#/leaderboard` | rewards.tsx | `GET /api/leaderboard` | done |
| 22 | Competition archive | `#/archive` | `Archive` | `GET /api/competition/archive` | partial: list only; weekly prize not implemented |
| 23 | Rewards shop | `#/rewards` | `Rewards` | rewards/redeem | done |
| 24-25 | Reward proposal / review | `#/reward-propose`, `#/reward-review/:id` | | propose/review | done |
| 26 | Redemption review | sheet + `#/redemption/:id` | `RedeemSheet`, `Redemption` | redeem/fulfill | done |
| 27-30 | Coupons wallet/editor/detail/redeem | `#/coupons`... | rewards.tsx | coupons API | done (no re-gift UI; API only) |
| 31-32 | Chat inbox / thread | `#/chat`, `#/thread/:id` | social.tsx | conversations/messages | done; polling every 5s (SSE endpoint exists server-side, client does not use it yet) |
| 33 | Chat report | sheet | `ReportSheet` | `POST /api/messages/:id/report` | done (no moderation list UI) |
| 34 | Poll editor | - | - | - | **deferred** |
| 35-36 | Calendar month + agenda | `#/calendar` | `Calendar` | events | done (agenda = selected day; no week view) |
| 37-38 | Event editor / detail | | | events + RSVP | done |
| 39 | Birthday settings | - | - | - | **deferred** (no birth dates are stored by design) |
| 40 | Notifications | `#/notifications` | `Notifications` | notifications | done (in-app only) |
| 41 | Notification settings | `#/notif-settings` | `NotifSettings` | `PUT /api/prefs` | partial: competition opt-in only; quiet hours / categories deferred |
| 42 | Shopping list | `#/shopping` | `Shopping` | shopping | done (no quantity/assignee editor) |
| 43 | Routines | - | - | recurring tasks exist | **deferred** |
| 44-45 | Family / invitation | `#/family`, `#/invite` | more.tsx | members/invitations | partial: no QR preview |
| 46-47 | Privacy / account deletion | `#/privacy`, `#/delete-account` | more.tsx | export / delete-account | done |
| 48 | Support | `#/support` | `Support` | `POST /api/support` | done (no operator inbox UI) |
| 49 | Admin sign-in | `#/admin` | admin.tsx | login + TOTP MFA | done |
| 50 | Admin overview | `#/admin/overview` | | `/admin-api/overview` | done |
| 51-52 | Directory / create | | | households | done |
| 53 | Admin detail | `#/admin/h/:id` | `AdminDetail` | detail | done |
| 54-57 | Payment verification / suspension / rename / deletion | sheets in detail | `AdminSheet` | payments/suspend/rename/deletion | done |
| 58 | Audit | `#/admin/audit` | | `/admin-api/audit` | done (no export) |
| 59 | Revenue | `#/admin/revenue` | | `/admin-api/revenue` | done (no export, no period picker) |
