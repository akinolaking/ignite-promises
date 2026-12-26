# Build 23 — Explore Faith

Implementation: gated native Faith Hub, existing secure Prayer Journey record and activity, evergreen resource reader/search/bookmark/follow, existing resource table expanded with contributor grants and public/editorial views. The existing Today contributor identity is reused; an administrator grants resource-author access independently from staff/minister roles. The contributor workspace and Cockpit Resources reuse one editorial component. Draft, submit, revise, publish, feature and retire are backed by DB state and human review. Existing reviewed ministry resources remain compatible; care links to Explore instead of duplicating the resource reader.

Gates: `EXPO_PUBLIC_PROMISES_FAITH_V3=true` (native), `PROMISES_FAITH_V3=true` (API), `NEXT_PUBLIC_PROMISES_FAITH_V3=true` (site build). The API is off by default. Apply `db/faith.sql` after operations/today and before privacy; include `faith` and `faithEditorial` in request metadata allowlists. Paths: `/v1/faith` and `/v1/faithEditorial`. The native hub accepts optional decision and prayer-support callbacks for Phase 3 integration.

Verification:
- `node --test faith-hub.test.mjs`: 4 passing tests.
- Combined architecture, operations, transport and release-contract tests: 30 pass, one previously optional APK check skipped, no failure.
- Isolated PGlite 0.6.4 actual PostgreSQL restricted-runtime transactions: migrated full schema; authenticated explicit grant, drafts, duplicate retry, review/revision/publication, anonymous reads, bookmark isolation, shared contributor follow, admin book curation/feature/retire, revoked author denial, legacy resource publication, schema replay with route telemetry, and account erasure/cascade verified. To repeat, install PGlite in a temporary folder, then `PROMISES_PGLITE_MODULE=/path/to/pglite/dist/index.js node scripts/faith-db-check.mjs`.
- Site TypeScript and native JSX parse checked. Actual hosted credentials, device acceptance, and final integrated build remain the release gate. No production data or deployment changed.
