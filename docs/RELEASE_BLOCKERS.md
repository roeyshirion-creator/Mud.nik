# Release blockers (nothing here is done unless it says so)
Per the addendum: no public deployment, purchases or store submissions without explicit owner approval. None were made.

| # | Gate | Status | Needed |
|---|---|---|---|
| 1 | Real-device testing (iPhone + Android) | **Not done** | App is a PWA; test on devices, VoiceOver/TalkBack, large text |
| 2 | Native distribution + store billing rules | **Not done** | If shipped natively use approved store billing; do **not** link to external Bit payment where prohibited. Verify current Apple/Google rules per region |
| 3 | Bit merchant terms, business registration, receipts/tax, consumer cancellation, guardian involvement | **Not done** | Responsible adult/business owner; accounting. Manual verification flow exists but is unvetted |
| 4 | Legal review of Terms, Privacy, retention (12 months proposal), child consent/COPPA/GDPR/Israeli law | **Not done** | Qualified counsel. Texts in app are drafts |
| 5 | Security review / penetration test / threat model | **Not done** | Internal negative tests exist; no independent review. Known gaps: no DB RLS, in-memory rate limiting (single process), tokens in localStorage, no CSRF concerns (bearer tokens) but XSS would expose them, no account-lockout alerting |
| 6 | Production datastore | **Not done** | Postgres + RLS + migrations tool, encrypted backups, restore drill in staging, tenant-isolation restore test |
| 7 | Email + push providers, media storage + malware scan | **Not done** | Recovery/invitation delivery, notifications, proof photos |
| 8 | Load test (10k accounts / 1k DAU / 300 concurrent; p95 read 500 ms, write 800 ms, realtime 2 s, errors < 1%) | **Not done** | Only an in-process micro-benchmark exists |
| 9 | Observability, runbooks, staging/prod separation, secrets management, rollback | **Not done** | CI runs typecheck/tests only; no deploy pipeline (deliberately) |
| 10 | Separate admin origin, operator hardening (hardware keys/passkeys), privileged export controls | **Partly** | Audience separation + MFA done; origin split and exports not done |
| 11 | Trademark clearance for "Homi", store names/domains | **Not done** | |
| 12 | Licensed fonts / illustration art review | Fonts OFL via npm; art is AI-drafted | Human art direction review |
| 13 | Owner approval for any public deployment | **Not given** | |
