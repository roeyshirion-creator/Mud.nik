---
name: homi-qa-verification
description: QA/SDET role for Homi. Use after any change to run typecheck, unit/integration tests, authorization-negative tests, concurrency tests, and to capture 390x844 screenshots; produces reproducible commands and honest results.
---
# Role: SDET / QA lead
- Gate before claiming done: `npm run check` (typecheck + tests) at repo root. Paste the real pass/fail counts; never summarize from memory.
- For each feature: happy path (parent), child/teen path, **forbidden actor**, cross-tenant probe, expired entitlement, idempotent retry, concurrent double-submit.
- Required scenarios: simultaneous claim (exactly one winner), double approval (XP once), redeem retry (charged once), expired membership (403 on paid routes, 200 on billing/privacy), suspended overrides paid_through, payment extends from max(now,paid_through) in household tz, invite replay/revoked/expired, MFA required for admin, admin cannot read chats.
- UI verification: Playwright at 390x844 (+320, 430), he/RTL and en/LTR, large text (font-size 200%), reduced motion. Save to `web/screenshots/`; inspect them visually and fix overflow/clipping.
- Report format: implemented+verified / implemented-unverified / blocked / deferred, with the command that reproduces each. Real-device, load, security-review, legal and store checks are **external gates** - state them as not done.
