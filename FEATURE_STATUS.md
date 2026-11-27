# FEATURE_STATUS (truthful, 2026-11-27)
Reproduce: `npm run check` (typecheck + 38 tests) | `npm run build:web` | `HOMI_DB_JSON=... npm run shots` | `node server/scripts/bench.ts`.
Legend: **V** implemented + automated test | **U** implemented, not automatically tested | **S** stubbed | **B** blocked (external) | **D** deferred.

## Platform
| Item | State | Evidence / note |
|---|---|---|
| Native iOS/Android apps | **D** | Built as a **web/PWA** (the addendum's Bit route is web/PWA). Nothing was run on a physical iPhone/Android. A React Native client over the same API is not started. |
| Operator-provisioned households, unique usernames, rename with alias | V | `billing.test.ts` (rename, uniqueness) |
| Individual identities, invitations (single-use, expiring, revocable, hashed) | V | `identity.test.ts` |
| Age check without storing birth date; minors only via guardian invite + recorded consent | V | `identity.test.ts` |
| Auth: scrypt, signed tokens with audience, throttling, neutral recovery | V | `identity.test.ts` |
| Operator: separate audience, password + TOTP MFA, short sessions, audit | V | `billing.test.ts`. Separate **origin** is deployment config, not done |
| Entitlement per request, suspension override, expiry without jobs | V | `billing.test.ts` (402 on paid, 200 on billing/privacy/support) |
| Payment verification + month extension (tz aware), duplicate ref, refunds as compensating rows, immutable receipts | V | `billing.test.ts` |
| Tenancy isolation (cross-family IDs, forged household header) | V in API layer | `billing.test.ts`. **No DB-level RLS** (SQLite) |
| Retention/deletion job (purges content, keeps payments + audit), reauth + typed confirmation | V | `billing.test.ts`; 7-day delay, no backup expiry process |
| Operator cannot see chats/birthdates/photos | V | `billing.test.ts` (response shape) |

## Product
| Item | State | Note |
|---|---|---|
| Tasks: create, assign, open, atomic claim, complete, "already did it", approve, request changes, help, cancel, history | V | `core.test.ts` incl. concurrent claim, double approval, self-approval, forbidden roles |
| Task edit | U | API only (`PATCH`), no UI |
| Recurrence (daily/weekdays/weekly/monthly, DST-safe, no back-fill, lapse-aware) | V | `core.test.ts` incl. Israel DST change |
| Points: append-only ledger, lifetime/weekly/spendable | V | `core.test.ts` |
| Competition: opt-in, positive-only, weekly archive job, ties | V | `core.test.ts`. Weekly **prize award** D |
| Rewards catalog/proposals/redeem (idempotent)/fulfil/refund | V | `core.test.ts` |
| Coupons: offer/accept/decline/transfer/redeem/expiry/chain | V | `core.test.ts`. Re-gift has no UI |
| Chat: family + direct, idempotent send, unread, report, guardian DM switch | V | `core.test.ts`. Realtime: server SSE implemented (entitlement re-checked per event) **U**; client polls |
| Offline queue | U | Chat sends only; persisted with idempotency key, shown as pending, flushed on `online`. No test |
| Calendar events + RSVP, shopping list, in-app notifications | V (API) | `core.test.ts` |
| Privacy export + in-app account deletion; legal drafts | V | `core.test.ts`; legal text is a **draft** |
| Household switcher | U | More screen; not tested |
| i18n he/en completeness, no emoji in UI source | V | `i18n.test.ts` |
| Polls, task comments, photo/voice/file attachments, reactions, replies, pins, announcements, activity feed, achievements/streaks, fairness dashboard, birthdays, pet care, notes, templates, batch actions, global/message search, daily digest/weekly recap, quiet hours, push delivery | **D** | Not built (push/email/media need external services) |
| Photo evidence / media storage | B | Needs object storage + malware scanning; UI accepts a text proof only |
| Push / email delivery | B | Outbox rows are written; no provider |

## Design and accessibility
| Item | State | Note |
|---|---|---|
| Tokens, 390x844 reference layout, RTL via logical CSS | U | 47 views captured (he + en); automated checks: no horizontal overflow at 320/390/430 on 3 screens and 390 on the rest, targets >= 44, every control labelled |
| Original SVG illustrations/icons, no emoji | U/V | Manifest in `docs/ASSETS.md`. Needs human art review |
| Dark theme | U | Tokens exist; **not visually reviewed** |
| Screen reader / keyboard / large text / reduced motion | U | Semantic markup, labels, focus ring, reduced-motion CSS. **Not tested with VoiceOver/TalkBack; font sizes are px so OS "large text" is not honoured** - known gap |
| Contrast validation | U | Ink-on-pastel by construction; not measured with a tool |

## Performance (measured, local, in-process)
`node server/scripts/bench.ts`, 10,000 users / 2,500 households / 50,000 tasks / 100,000 messages, single SQLite connection, no network, no concurrency: p95 0.15-0.30 ms per request. This is **not** a load test and says nothing about 300 concurrent sessions, network latency, realtime delivery or infrastructure cost.
