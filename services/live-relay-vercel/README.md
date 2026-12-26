# Promises Vercel media relay — isolated distributed proof

Separate from APK 22 / the elevation candidate. Vercel Hobby has a 300-second function lifetime. This adapter rotates at 240s, uses Redis Pub/Sub for transient MP3 frames, and writes only short TTL owner, admission and reader lease metadata. No audio is written to Redis keys, disk or a recording store.

## Deployment
Project root services/live-relay-vercel; Dockerfile.vercel packages Node 22, Redis client, ws and FFmpeg/libmp3lame. Container framework preset, port 8080, Vercel system environment exposed, dedicated Redis region nearby. Created testing project promises-media-relay-testing, domain media-testing.mypromises.xyz, project ID prj_CDcoTuy288l08trCeuelWMoBxEcw. Production project promises-media-relay, domain media.mypromises.xyz, project ID prj_rdvLqOeH3i91SRlRtFPBGLEyzKDv. Do not activate production. The adapter rejects unrelated project IDs/preview environments.

Non-secret variable names/settings: LIVE_RELAY_ENABLED=true only after acceptance; LIVE_RELAY_ENV=test for isolated project; LIVE_RELAY_KEY independently generated matching API secret, never client/log/Git; LIVE_RELAY_REDIS_URL dedicated TLS TCP Redis connection; LIVE_PHONE_RELAY_ENABLED=true when verified; LIVE_RELAY_CAPACITY default 1 max 4 publishers; LIVE_RELAY_LISTENER_CAPACITY default 6 max 50 per room; PORT=8080. Do not share Bark Rush production Redis or production/test keys. Disabled health returns 503; configured health 204 only confirms Redis and encoder startup availability, not streaming. No remote Docker build or physical test yet.

## Evidence
2/2 npm test passed using real local Redis 8.0.2 and FFmpeg. Two independent relay HTTP servers, separate Redis connections, real WebSocket PCM publisher, actual encoded MP3 through the other server, production credential rejected by test relay, duplicate publisher denied, duplicate/over-cap listener rejected, planned 4001 short-window disconnect, fresh same-stream fixture grant reconnects to alternate server and new listener, revocation and inactive probe close access. API probe is synthetic local stub. Diagnostic tones only. This proof is independent of actual hosted deployment. Audio queue bounded 64KiB, slow response disconnected above 128KiB, atomic Lua ownership checks, metadata/lease expiry 10–12s.

## Client compatibility
Build 22 lacks short-window renewal; old clients stop safely on the renew event. A separate gated API and mobile/web client reconnection follow-up is required. Host renew must check exact unexpired owned phone stream, current entitlement, licence; guest should reconnect only to a fresh admitted ticket; no replay or resume after revoke/leave. External HTTP MP3 encoder path needs a separate real hosted check within request-body/window limits.

## Capacity
Upstash free permits one DB/account, 500k commands/month, 10GB bandwidth. Connected free database is Bark Rush production, not used here. At 64kbps, 200ms batching, one room ~18k publications/hr plus 900 lease calls per participant/hour and extra commands. Six listeners and publisher ~24.3k calls/hr, under ~20 small room-hours/month before overhead. Base64 ~38.4MB/listener-hour plus publisher ingress; 300 listeners exceed 11.5GB broker fanout/hour alone. Small isolation rehearsal only, not proof of a viable free-tier 300-person gathering. Vercel CPU/transfer allowances also apply.

Sources: https://vercel.com/docs/functions/websockets ; https://vercel.com/docs/functions/runtimes/container ; https://vercel.com/docs/limits ; https://upstash.com/docs/redis/overall/billing ; https://upstash.com/docs/redis/howto/connect-client . No production activation, DNS or paid provisioning in this branch.


## Same-stream gated reconnect follow-up

Separate test-only API flag PROMISES_VERCEL_RELAY_RESUME=true and testing native flag EXPO_PUBLIC_PROMISES_VERCEL_RELAY_RESUME=true. The API renewRelay action is authenticated, entitled, licence-confirmed and owner-only, exact existing unexpired phone stream; it renews only that lease and returns a fresh signed phone grant. Wrong/stale/revoked/closed streams and guests are denied; the corresponding additive SQL change is in db/live.sql and must be applied to the isolated testing schema before activation.

Studio V2 recognizes the planned relay renew event, clears queued microphone samples, pauses music and reopens the same stream; it does not release the live stream on successful rotation; it fails closed if identity, grant, rights or foreground changes. User can explicitly resume music. Older APK and gate-off transport stop safely at rotation. Admitted mobile/browser listener attempts fresh tickets only, with bounded retries; sign-out, leave, loss of admission or background stop pickup. No physical or hosted test yet.

Verified actual local SQL owner renewal/stale/wrong guest/closed stream test, phone publisher renew event, native Studio control test with mocked transport/PCM verifies two sockets, exact stream renew request, no close request during planned rotation and silence after rotation (no buffered audio replay). Existing live/focused tests pass. Actual guest remote ticket rollover and hosted media stream beyond 4 minutes remain acceptance gates.
