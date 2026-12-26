# Build 22 production database migration gate

Status: prepared and verified locally, **not executed on production**. Release source starts from signed Build 21 publication `a9a36f0075fd7b2b2af1bffffbe243adb1448e82`, then integrated elevation `a5beffbabc7127d70b6fee03ac0e5bcb49c97d03`. Keep production Vercel alias and APK unchanged until all rollout gates pass.

## Verified production metadata

Vercel project `ignite-promises-production` ID `prj_6qKsWAFTiH3G1nUNEvK6qfQudtTk`. The environment-variable listing was requested with decryption disabled and only names/types/targets processed. Production has sensitive `DATABASE_URL` and other existing provider configuration, but no owner URL, no `DATABASE_URL_UNPOOLED`, no `NEON_PROJECT_ID` and no elevation flags listed. This does not establish a production Neon endpoint, owner credential, or provider entitlement. Do not extract or elevate the runtime connection, nor inject an owner credential into Vercel. The existing test Neon project is explicitly rejected.

## Exact migration

`node scripts/production-elevation-migrate.mjs plan` prints only the deterministic SHA-256 of the exact SQL assembled from reviewed migration sections. At this checkpoint: `39dfcf14e8a1f5b4ee10bdd10a4cc3d0425d89a7f44f54c95cab1fdd381f8f5a`.

The delta adds the country constraint, notification read-receipt table and RLS, new prayer-sharing and optional spiritual-state tables/functions and RLS, spiritual-state anti-recreation/erasure integration, staff-name-only fallback function, route telemetry enum additions, and phone relay renewal function. It does not rerun unrelated historical backfills. SQL body is tested twice against the actual preceding Build 21 schema from repository history. Rollback rehearsal on PGlite leaves the new table absent; two applications retain original profile/journal records and runtime RLS. Test command: `node --test validation/db-protection/production-elevation.test.mjs` (3/3 passed).

## Operator execution procedure (separate from deployment)

1. In authorized Neon Console/API, confirm the exact production project ID, branch ID, read-write endpoint ID and unpooled owner connection. Independently confirm the endpoint matches the production Vercel runtime's existing pooled endpoint (ignore the pooler suffix). Do not copy credentials into notes, chat, GitHub, shell history, build logs or Vercel build environment. Record backup/restore capability and timestamp; do not clone live data into an unsecured test environment.
2. Use a secure operator shell/session with temporary injected variables. Bind the known Vercel project ID using `PROMISES_PRODUCTION_VERCEL_PROJECT_ID`, the independently verified Neon target IDs via `PROMISES_PRODUCTION_NEON_PROJECT_ID`, `PROMISES_PRODUCTION_NEON_BRANCH_ID`, `PROMISES_PRODUCTION_NEON_ENDPOINT_ID`, `PROMISES_PRODUCTION_RUNTIME_ENDPOINT_ID`. Supply `PROMISES_PRODUCTION_OWNER_URL` and `NEON_API_KEY` securely to the process only; never persist them. The script checks Neon API project, branch and endpoint metadata, owner URL binding and `neondb_owner` in database; wrong project/branch/endpoint, runtime role or testing project fail closed.
3. From exact candidate source, run `node scripts/production-elevation-migrate.mjs check`. It performs no DDL/DML; result reports only booleans and digest. If ownership cannot be verified, stop and resolve with authorized operator. No secrets or private records printed.
4. After explicitly approving the exact digest and coordinating the maintenance window, bind the digest in `PROMISES_PRODUCTION_MIGRATION_APPROVAL`, then `node scripts/production-elevation-migrate.mjs apply`. Advisory lock, short lock/statement timeouts, owner guard and final privilege/schema verification are in one transaction. Failed precommit readback aborts, and no uncertain commit should be retried until read-only `check` confirms state. Final postcommit readback must pass before continuing.
5. Do not reverse additive data changes or restore an older snapshot over new user data. Rollback is disabling corresponding feature flags and reverting the exact application/API deployment; leave compatible added SQL objects and records in place. If schema readback fails, stop before app promotion and inspect owner-safe migration state. A true DB restoration requires its own approved recovery plan.
6. Confirm actual isolated staging Clerk, Bible entitlements, relay and device flow separately. Only activate verified features with independently coordinated server/client gates; keep all subscription/paywall flags disabled. Production APK/web publication is a later gate, not part of this script.

No production migration, owner credential access, flag update, or deployment was done in preparing this handover.
