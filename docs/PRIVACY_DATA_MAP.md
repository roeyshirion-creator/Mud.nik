# Data map (DRAFT - must match processing; needs qualified legal review)
| Data | Why | Where | Retention (proposed) |
|---|---|---|---|
| Email, display name, password hash (scrypt) | Account | `users` | Until account deletion (anonymised) |
| Role, consent (guardian id + time) for minors | Child safeguards | `memberships` | With household |
| Birth date | **Not stored.** Age checked once at sign-up | - | - |
| Tasks, task events, points ledger, rewards, coupons | Core product | household tables | 12 months after lapse, then deleted |
| Messages | Chat | `messages` | 12 months after lapse; deletion on request |
| Guardian contact (operator-entered) | Provisioning/billing | `households.guardian_contact` | Until household deletion |
| Payments (amount, reference, time) | Accounting | `payments` | Retained for legal/accounting period (confirm with counsel) |
| Audit log (actor, action, target; no content) | Security | `audit_log` | Retained |
Processors: none wired yet (email/push/hosting/storage/analytics not integrated). Analytics: none. Crash reporting: none.
