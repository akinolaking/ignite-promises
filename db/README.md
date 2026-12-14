# Promises backend

Deploy the repository root on Vercel with Node.js 22 or newer. Run `npm ci` and `npm test` locally. A static file server supports the guest experience only.

## Environment

Set each variable in the corresponding Vercel environment and redeploy. Use separate test and production credentials and database branches. Keep secrets out of client scripts, source control and logs.

| Variable | Purpose |
| --- | --- |
| `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Matching Clerk application keys. Only the publishable key is returned to the browser. |
| `APP_ORIGIN` | Comma-separated list of trusted app origins, including scheme. Set this for localhost, aliases or custom domains. If omitted, Vercel deployment and production origins are used. |
| `DATABASE_URL` | Neon connection string with TLS. Run [schema.sql](./schema.sql) and [live.sql](./live.sql) on the same branch in the Neon SQL editor as the app database role. |
| `YVP_APP_KEY` | YouVersion Platform key with access to Bible 206, World English Bible, American English Edition. |
| `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` | Spotify Web API application credentials for server-side catalogue lookups. |
| `SPOTIFY_MARKET` | Optional two-letter market, default GB. |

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

Authenticated hosts create and end rooms. An active room can be joined using a six-character code. Responses contain a broad theme and a per-room opaque token. The server stores a hash of the token to support replacing or withdrawing one vote. Results below three per theme stay hidden. Host closure clears votes. Rooms expire after three hours and expired records are purged on subsequent room creation. Configure scheduled cleanup for strict retention.

Use the application database owner role with the Neon server driver. All four tables have row-level security enabled and public grants revoked. No end-user policies grant direct access. The backend scopes personal records to the verified Clerk identity. Keep database credentials out of mobile and browser builds.
