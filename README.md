# Homi - private family workspace (web/PWA + API)

Paid (ILS 10 / household / month), operator-provisioned, individual identities, guardian-controlled child accounts.
**Status: working vertical slices with tests. Not production-ready** - see `FEATURE_STATUS.md` and `docs/RELEASE_BLOCKERS.md`.

## Run
```bash
npm install
npm run check                      # typecheck (server+web) and 38 tests
npm run build:web
HOMI_SECRET=<16+ random chars> npm run server      # API + PWA on :8787 (SQLite file homi.db)
HOMI_OPERATOR_EMAIL=you@example.com HOMI_OPERATOR_PASSWORD='<12+ chars>' npm run seed   # prints the operator TOTP secret once
```
Operator UI: `/#/admin`. Provision a household there, deliver the one-time owner invitation to the guardian out-of-band, verify the Bit payment, then the guardian invites the rest of the family.

Demo data (synthetic) + reference screenshots:
```bash
HOMI_DB=/tmp/demo.db node server/src/demo.ts
HOMI_DB=/tmp/demo.db HOMI_SECRET=demo-secret-demo-secret npm run server &
HOMI_DB_JSON=/tmp/demo.db.json npm run shots     # writes web/screenshots/*.png + report.json
node server/scripts/bench.ts                      # in-process micro-benchmark (not a load test)
```

## Layout
`server/` zero-dependency Node 22 API (`node:sqlite`, `node:crypto`) | `web/` React PWA | `docs/` architecture, screens, blockers | `.claude/skills/` the five team-role skills used to build it.
