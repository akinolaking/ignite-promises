# Phase 2 release and observability acceptance

Use an isolated QA deployment, synthetic records and the exact release revision. Treat the automated acceptance job, protected preview and signed-device evidence as separate release checks.

## Local rehearsal

| Check | Evidence |
| --- | --- |
| Service observations | Run `node --test transport.test.mjs operations.test.mjs`. The transport fixture correlates the response header, request event and sink record. A simulated storage failure emits only the event name and request ID, and preserves the response. The Operations fixture checks filtered request history, aggregate failures, authorised incident handling and role isolation. |
| Browser recovery | Build the web assets and run `node validation/browser/offline.mjs`. Its Chromium fixture installs the real worker, warms the public shell, simulates a temporary static server failure, goes offline, completes a guest check-in and reconnects. Authorised, API, query, range and notices requests stay outside the worker cache. |
| Device runner safety | Run the Android and Firebase unit suites in the [verification guide](TESTING.md). These use local fixtures and mock SDK calls. Record physical and signed-device evidence separately. |

## Protected-preview evidence

1. Record the revision, GitHub run, environment and observed request IDs. Collect only allowlisted endpoints, methods, status codes, timestamps and elapsed times. Keep tokens, URLs with query data, request bodies, journal content and provider errors out of the report.
2. Compare the preview response `X-Request-Id` with Vercel's `api.request` event and Cockpit Service health, using the intended technical role. Include an approved authenticated call and an expected rejection. Use synthetic accounts and keep signed-out and role-limited responses distinct.
3. In an isolated rehearsal, correlate a `telemetry.missing` warning with its request event. Confirm the API response is still delivered, record the gap and check the next normal observation after the test ends. Avoid forcing failures in a deployment serving real people.
4. Review the last compatible revision and recovery evidence before promotion. After an approved rollback rehearsal, repeat the request-ID checks and confirm the restored revision. Record which account, provider and device checks ran and which still need evidence.

## Alert delivery

The app exposes request events and a staff incident queue. The local test uses an in-process warning sink. To verify paging, connect an approved preview-only destination in the chosen monitoring service, agree the trigger with the on-call owner and use a synthetic canary. Confirm that only the same allowlisted metadata reaches the destination, one test alert is delivered, and the recovery closes the alert. Record delivery and recovery evidence before calling paging verified.
