# Promises backend

Deploy the repository root on Vercel with Node.js 22 or newer. Run `npm ci` and `npm test` locally. A static file server supports the guest experience only.

## Environment

Set each variable in the corresponding Vercel environment and redeploy. Use separate test and production credentials and database branches. Keep secrets out of client scripts, source control and logs.

| Variable | Purpose |
| --- | --- |
| `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Matching Clerk application keys. Only the publishable key is returned to the browser. |
| `APP_ORIGIN` | Comma-separated list of trusted app origins, including scheme. Set this for localhost, aliases or custom domains. If omitted, Vercel deployment and production origins are used. |
| `DATABASE_URL` | Pooled Neon URL with TLS for the dedicated `promises_runtime` login. See production setup below. |
| `YVP_APP_KEY` | YouVersion Platform key with access to Bible 206, World English Bible, American English Edition. |
| `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` | Spotify Web API application credentials for server-side catalogue lookups. |
| `SPOTIFY_MARKET` | Optional two-letter market, default GB. |

## Production database setup

1. On an isolated Neon branch, run [schema.sql](./schema.sql), [live.sql](./live.sql) and [production.sql](./production.sql) in order as the schema owner with permission to create roles. Use the same database and the `public` schema for all three. The scripts can be reapplied without deleting data. Review unexpected policies, elevated privileges or a schema writable by the runtime if the migration stops.
2. The migration creates the `promises_runtime` login without a password. Set its password securely via Neon’s role controls or the interactive psql command `\password promises_runtime`. Keep the owner URL for migrations only. Never put passwords in scripts or tickets.
3. Store the pooled TLS connection string for this login as the server-side `DATABASE_URL` for that environment. Redeploy the API. Production, `APP_ORIGIN=https://mypromises.xyz`, `PROMISES_DB_ENFORCE=true` or a runtime login activates scoped transactions. Use the flag to require this setup in a preview too. The legacy connection path is for non-production testing only.
4. Verify two test users can save different entries for the same day, then clear one history and confirm the other's entry remains. Create a Live room, share a theme as a guest, and close as the host. Monitor errors without logging credentials or personal content. Roll back the deployment to a version supporting the same login if needed. Keep the restricted credentials in place.

The backend supplies `database({ userId })` from the verified Clerk session. Live uses `database({ userId, roomCode, tokenHash })` after input validation, with a SHA-256 digest for guest voting. A room creation has no code yet. Guest viewing and sharing have no account identity. The driver sets all three values inside the same transaction as each query or `sql.transaction([...])` batch. A missing function, unexpected role or inactive row security aborts scoped queries. Use parameterized tags and retain explicit owner checks in the API.

Row policies protect against omitted query filters. The server is trusted to set the identity and return only the public room summary. Anyone with the database credential could set their own transaction context. Keep it out of browsers, mobile builds, logs and analytics.

For the local regression suite, install project dependencies and the locked dependencies in `validation/native`, then run `node --test validation/db-protection/rls.test.mjs` from the repository root. It executes Neon driver batches on a temporary PGlite instance, with no external credentials.

## Accounts and data

The browser uses a Clerk session bearer token for account routes. Set `publicMetadata.adFree` to the boolean `true` through a trusted Clerk admin or billing integration to enable voice for an account. A client setting cannot grant this flag. An on-device feature gate does not protect downloadable model files. See [subscription setup and suspension](billing.md) for the optional Clerk test checkout and access checks. Automatic account deletion webhooks remain separate work.

Without Clerk configuration, guests can use local features. With Clerk configured and no database URL, `GET /api/me` returns entitlement and `sync: false`. With Neon enabled it also returns settings and up to 366 recent entries. This read limit does not delete older entries. Saving on the same local day updates the selected card and retains the previous reflection if the submitted reflection is empty. `DELETE /api/entries` removes all entries for the signed-in user and keeps settings.

Only a confirmed catalogue ID goes into the media query. Keep query strings out of third-party analytics and review hosting log retention because this ID can reveal a feeling. Never send recordings or draft descriptions to these routes. Save only the selected card, date, reference and an intentionally written reflection.

## Providers

The app chooses a song and passage from its own catalogue. Spotify resolves the track and YouVersion supplies the referenced text. Provider responses do not train or prompt the model. Missing keys or upstream failures leave the curated verse and outbound music link available. Before release, verify attribution, access and quotas for the registered applications and test real accounts in a preview environment.

- [Clerk request verification](https://clerk.com/docs/reference/backend/authenticate-request)
- [YouVersion Bible API](https://developers.youversion.com/api/bibles)
- [Spotify client credentials](https://developer.spotify.com/documentation/web-api/tutorials/client-credentials-flow)

Before enabling account deletion, add a verified Clerk user.deleted webhook to erase the matching Neon history and profile, and verify removal. Clearing Journey alone leaves the profile.

## Ignite Live

Authenticated hosts create and end rooms. An active room can be joined using a six-character code. Responses contain a broad theme and a per-room opaque token. The server stores a hash of the token to support replacing or withdrawing one vote. Results below three per theme stay hidden. Host closure clears votes. Rooms expire after three hours. Creating another room removes that host’s expired records. Schedule the following query as the owner on the intended branch for cleanup across inactive hosts. The foreign key removes the associated votes.

```sql
DELETE FROM public.promises_live_sessions WHERE expires_at <= now();
```
