# Promises modular monolith

The Vercel project deploys one Node application and a static web client. Expo is a separately installed client of the same application. Web and Expo share the same domain modules and HTTP contract. A runtime can start many instances of the API under load. None of the business modules needs its own deployment, network address, queue or database credentials.

## Request flow

1. Vercel sends the five public API paths to [the Node entry](api/index.mjs). [The router](server/shared/http.mjs) resolves the request once and handles methods, error responses and private cache controls.
2. [The application factory](server/app.mjs) constructs the modules and supplies the dependencies for this deployment. Route handlers parse HTTP inputs. They pass data to services which own the use cases and rules.
3. A service calls its own repository for storage or a provider adapter for an external operation. The application passes the identity module's authentication function into Journey and Live. A module must never access another module's repository or import its private files.
4. A repository receives a scoped database function. PostgreSQL row policies use transaction-local account and room identity. Credentials stay on the server. Each transaction has its own context even when a pooled connection is reused.

| Owner | HTTP interface | Responsibility | Storage or provider |
| --- | --- | --- | --- |
| [Identity](server/modules/identity/index.mjs) | GET /api/config | Public client configuration, verified identity, suspension, entitlements | Clerk with optional billing |
| [Journey](server/modules/journey/index.mjs) | GET and PUT /api/me, POST and DELETE /api/entries | Preferences and intentional saves. The access-only read omits history. | promises_profiles and promises_entries |
| [Ignite Live](server/modules/live/index.mjs) | GET and POST /api/live | Anonymous room summaries and theme votes, authenticated host actions | promises_live_sessions and promises_live_themes |
| [Media](server/modules/media/index.mjs) | GET /api/media?id=grateful | Resolve a confirmed catalogue selection with independent local fallbacks | YouVersion passage reference and Spotify song metadata |

## Boundaries between clients and the server

[Check-in](modules/checkin/index.mjs) ranks up to four suggestions. [Recommendations](modules/recommendations/index.mjs) chooses a pairing and resolves permitted media fields. Both clients use [Journey](modules/journey/index.mjs) to allow only confirmed entries and explicit reflections into save operations. [Cards](modules/cards/index.mjs) owns artwork. A guest keeps entries in memory. The browser's identity, Live and voice adapters live in web/. Native equivalents live in mobile/. The on-device models and the optional offline training pilot have no privileged access to any account or journal.

The browser build and offline worker use [the same file list](web/assets.mjs). The worker ignores account and API responses. The [build script](scripts/build-web.mjs) produces a public directory containing only approved assets. Secrets, server files, original training data and SQL migrations stay outside it.

## Changing a feature

Start with the module's public index and services. Keep provider clients and SQL inside the owning module, inject dependencies in the application factory and register new public routes in the deployment rewrite. Add passing, denied and failure cases to the tests. Update both clients if a contract changes. For a new feature such as a staff console, define privileges and data ownership explicitly before exposing routes. There is no generic administrative database endpoint.

Run `npm ci`, `npm run build` and `npm test` under Node 24. The [architecture checks](architecture.test.mjs) validate imports, layer ownership, the deployment surface and offline cache. Run the [database isolation tests](db/README.md) and the [native simulations](validation/native/README.md) separately. Tests with substitutes cannot prove that provider credentials, hosted database policies or device builds work.

The current Live module supports rooms and shared prayer themes. Future real-time audio will need a media transport. Keep host permission checks and session decisions inside Live even if delivery uses an external streaming provider.
