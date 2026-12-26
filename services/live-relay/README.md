# Ignite Live device relay

An optional long-running Node process streams live audio to browsers and Expo listeners. It accepts online audio from the Expo host’s phone microphone or MP3 from an Icecast 2 encoder. It runs independently of the request-based Vercel API. The API checks the host, plan, room and guest admission. Neon stores the stream ID and guest leases. Voice samples travel through the relay in memory. The relay keeps no recordings.

## Provisioning

1. Apply the [schema migrations](../../db/README.md) in repository order, including `db/live.sql`, `db/production.sql`, `db/live-audio.sql` and `db/operations.sql`. Bind the relay to one environment per deployment. Never share signing material between environments.
2. Generate a fresh 32-byte random key using a secret manager. Store its 64 hexadecimal characters as `LIVE_RELAY_KEY` in the API and the relay process. Keep this out of Expo, browser bundles, public environment variables and logs. Without this key the API hides relay setup. Browser direct audio and private voice check-ins use separate paths.
3. Set `LIVE_RELAY_ENV` on both the relay process and corresponding API to `production` for `https://api.mypromises.xyz/v1/live`, or `test` for `https://ignite-promises-testing.vercel.app/v1/live`. The latter only issues grants when the exact isolated testing project, database and sandbox Clerk configuration match. Test grants use a different HMAC namespace; production v1 grants are unchanged. The relay must reach that endpoint. Set `LIVE_RELAY_CAPACITY` to a listener count validated for that host and its egress. The default process ceiling is 300. This is a guard against overload. Measured throughput and connection limits determine supported attendance.
4. Use Node 22 or newer. Run `npm ci --omit=dev` from the repository root, then run `node services/live-relay/server.mjs` as an unprivileged service. Node listens on loopback port 8080 unless `PORT` is set. Put a TLS reverse proxy on the same host for `media.mypromises.xyz` (production) or `media-testing.mypromises.xyz` (isolated testing). Provision certificates and the separate DNS records before enabling the respective feature. Both fixed origins have environment-specific allowlists and CSP; never point both at the same relay process or reuse their keys. A testing APK must use the exact known testing API and testing build channel.
5. Restrict inbound traffic to TLS on the proxy. Allow GET and continuous PUT for the exact MP3 route. Disable caching, access logs containing query strings, request-body buffering, response buffering, compression and proxy retries. Allow chunked HTTP/1.1 uploads for up to three hours. Keep Authorization on the secure upstream hop. Apply edge limits on failed requests and monitor anonymous counters for stalls, egress, saturation, connections and API probe failures. Disable provider URL collection on this route because playback URLs include temporary credentials. Keep system clocks synchronized.
6. Probe `/healthz` for 204. Run `node --test live-relay.test.mjs validation/db-protection/live-audio.test.mjs` before deployment. Verify with a synthetic local audio source, two disposable test devices and a final close from Console. Test Wi-Fi and cellular playback, blocked listeners, key replacement, failure of the probe endpoint, and closure in Cockpit. Verify logs contain no credentials. A process health check alone cannot establish that an encoder is online.

### Phone microphone

Apply the current `db/live.sql` changes before enabling the phone source. Install FFmpeg with the `libmp3lame` encoder on the relay host and confirm it appears in `ffmpeg -hide_banner -encoders`. Set `LIVE_PHONE_RELAY_ENABLED=true` in the relay and API environments after both are on the same revision. The flag is off by default. Set `LIVE_PHONE_RELAY_CAPACITY` on the relay to the concurrent phone encoders the host can sustain. It defaults to two and accepts 1–16.

Allow a TLS WebSocket upgrade for the phone PCM route. Preserve the short-lived publisher credential in the Authorization header. The existing MP3 route retains its GET and PUT configuration. For an NGINX relay on loopback, add this location to the existing TLS server block.

```nginx
location ~ "^/v1/[A-Z0-9]{6}/[0-9a-f-]{36}\.pcm$" {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Authorization $http_authorization;
    proxy_read_timeout 75s;
    proxy_send_timeout 75s;
    proxy_buffering off;
    access_log off;
}
```

The host opens a Pro gathering, confirms broadcast rights and starts **Phone microphone** in the app. Expo Audio captures 48 kHz mono PCM after permission is granted. FFmpeg encodes a single 64 kbps mono MP3 stream for all admitted listeners on the existing playback route. The app stops capturing when the host ends the source or leaves the foreground. Configure health checks and admission monitoring on the owned relay endpoint.

## Hosting

Open a Pro room in Console. Under **Broadcast from an external encoder**, verify licensing and prepare the device. Enter the displayed HTTPS URL in an Icecast 2 client using PUT, username `source` and the separately copied password within ten minutes. Use a continuous MP3 source with the `audio/mpeg` content type, typically 128 kbps. Hardware requiring the legacy SOURCE method, RTMP or a plaintext password in a URL needs a compatible encoder bridge.

Listeners scan the ordinary room QR and join the session. Tapping **Listen to broadcast** on web or **Listen to worship audio** in Expo connects at the current point in the stream. A ticket expires after 45 seconds for new connections. An open connection continues until disconnected. The host can revoke a guest, replace the encoder key, stop the relay or end the room. Verified co-hosts can stop audio. A signed API check runs once per stream every five seconds. Revocation applies on the next successful check. A failed or timed-out check disconnects the stream. The external encoder password opens connections for ten minutes. The app obtains a fresh phone grant when starting or resuming its microphone. Secret rotation invalidates all credentials.

## Limits and rollout

The process uses one live publisher per stream and at most one simultaneous socket per visitor. It drops backlogged sockets and stale publishers. Capacity is per process. To add rooms across relay hosts, consistently route both `.pcm` and `.mp3` by the same stream ID to the same instance. Drain active streams before changing the routing pool. A single room's fan-out stays on its assigned process. At 64 kbps, 300 phone-source listeners consume at least 19.2 Mbps before protocol overhead. A 128 kbps external source needs at least 38.4 Mbps for the same audience. Independently measure CPU for concurrent encoders and egress for listener sockets. Larger single events require their own distribution tier and verification of revocation, tenant isolation and capacity.

Browser microphone and local worship sets use direct WebRTC, supporting five Free peers or twelve Pro peers. Separate TURN settings are required for relaying WebRTC on different networks. Arbitrary remote media and Spotify streams cannot be rebroadcast through the Console. An encoder operator is responsible for the rights to their source. Playback timing depends on network and device buffering. This service does not provide sample-accurate synchronization, RF broadcasting, or a Bluetooth multipoint connection.

## Rehearsal and admission checks

1. Start a restricted room from Console. Keep the 12-character pass separate from the QR or invitation URL. The server stores a digest. A pass is valid until 30 minutes after creation or the scheduled start, whichever is later. Confirm the guest's seat before approving them. Change the pass to clear pending requests and invalidate the previous pass. Remove existing attendees separately. For co-hosting, confirm the intended seat out of band and grant only the controls needed for this gathering.
2. Check the microphone level, audition an instrumental and select the output before connecting a direct audio source. Local files stay on the host device until played. An exported set lists the selections and does not include the recordings. Re-select the files and reconfirm rights after import. The rights checkbox and expiry date are operator declarations. The software cannot verify a licence.
3. Join with headphones on a separate device. Test speech over the instrumental, the end of the track, output device removal and a network interruption. Check the guest's playback status and Console figures. The counters measure player events reported by clients. They cannot verify that a person heard the audio. Ended rooms stay in the host list only until their original expiry.
4. For external audio, also test blocking a connected seat. A dropped guest heartbeat alone does not revoke an already open relay connection. Use explicit removal, stop the publisher or end the room to revoke access.

Run `node services/live-relay/check-capacity.mjs` for the loopback external encoder check and repeat with `--phone` for synthetic microphone PCM encoded by FFmpeg. Both use signed connections and a simulated admission probe. They check delivery to 300 listeners, refusal of the next connection and shutdown on loss of the publisher. Use separate production tests to establish internet bandwidth, database throughput, device audio and cross-region behaviour.
