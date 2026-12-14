# Promises Pro billing

The server fixes the web price at **US$2.99 per month**. The app never collects card details. For Stripe and Paystack, Pro begins or renews only when a signed successful event matches an independent provider lookup. Opening a checkout, returning to the app or refreshing access cannot grant Pro. Existing verified periods remain valid until they expire or the gateway revokes them. Legacy Clerk subscriptions and trusted account grants remain separate.

The paid Stripe path is disabled by default. Paystack and Google Play run in test mode only. This document describes the setup and acceptance tests. It does not certify that any gateway, webhook or device has passed them.

## Protected Stripe test setup without the CLI

1. Use the protected `feature/promises-edge-checkin` Preview of `ignite-promises`. Keep production and the public Expo project separate. Use the matching development Clerk instance, preview Neon project and branch migration in `scripts/preview-db.mjs`. Verify that `promises_edge_app` can access only the current member’s rows. If Clerk Billing is enabled, a Clerk outage blocks a second checkout.
2. In Vercel, scope every test setting below to **Preview and that Git branch only**. Store sensitive values in the server environment. Set `STRIPE_SECRET_KEY` to the sandbox API key. Set the first `APP_ORIGIN` to the protected HTTPS preview origin, or let the server use its `VERCEL_URL`. Leave `PROMISES_STRIPE_RECEIVER_VERIFIED` unset. Never put secrets in Expo configuration, a browser asset, URLs, reports or logs.
3. Keep deployment protection enabled. A Stripe server cannot complete the Vercel sign-in page. Arrange an approved HTTPS ingress restricted to `POST /v1/webhooks/stripe` on the protected deployment. It must preserve the raw bytes, `Content-Type`, and `Stripe-Signature`, return the upstream status and reject unrelated paths and methods. A forwarding service must pin the upstream host and path, refuse redirects and supply any required deployment-protection credentials only in a server-side header. Never include a protection credential in the Stripe destination URL. Stop here if there is no reachable receiver.
4. In the Stripe Dashboard, select the intended sandbox. Under **Workbench → Webhooks**, create a new event destination for this account, choose snapshot events and **Webhook endpoint**. Use `https://<approved-ingress-host>/v1/webhooks/stripe`. Preserve unrelated destinations. Select the following events.

   - `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`
   - `invoice.paid`, `invoice.payment_failed`
   - `customer.subscription.updated`, `customer.subscription.deleted`
   - `charge.refunded`, `charge.dispute.created`

5. Reveal the signing secret of this **specific** endpoint and save it as sensitive `STRIPE_WEBHOOK_SECRET` in the same branch Preview. Redeploy. Enable cancellation in the sandbox customer portal. The checkout sets the amount and monthly recurrence on the server.
6. Use a Stripe-signed sandbox event from that destination, such as a resend of an eligible test event. In Workbench, check for a 200 response from this receiver and verify that an unsigned request gets 400. An unrelated test event can be acknowledged without granting access. A signed event for a known checkout that is still settling can return 503 and should be retried. A login redirect or HTML success page is a failure. Only after those checks, set `PROMISES_STRIPE_RECEIVER_VERIFIED=true` and redeploy that branch. A free, signed-in tester with accepted terms should now see Stripe on the plan screen.
7. Complete the acceptance checks below before inviting other testers. To pause new starts, unset the receiver flag and redeploy while retaining the gateway and signing secrets for existing checkouts, management and callbacks. Redeliver missing positive events from the same destination.

## Paystack sandbox

Paystack setup remains deferred. Confirm the merchant supports recurring USD card subscriptions before enabling it. Keep the sandbox key in `PAYSTACK_SECRET_KEY`. The test receiver path is `POST /v1/webhooks/paystack`. It needs the original body, `paystack-signature` and the destination’s `PAYSTACK_WEBHOOK_SECRET`. Subscribe to `charge.success` and `refund.processed`. Apply the same delivery checks before setting `PROMISES_PAYSTACK_RECEIVER_VERIFIED=true`. A legacy `x-paystack-signature` is accepted for existing test events only if neither the new header nor a separate secret is configured. It cannot enable new checkout.

Optionally set `PAYSTACK_PLAN_CODE` to a verified matching sandbox plan. Otherwise the first explicit Paystack checkout looks up or provisions a test plan under a database lease. It checks the mode, exact amount, currency and interval. The opaque example.com test payer does not receive email. A merchant rejection leaves the member on Free. The user can choose another enabled provider.

## Endpoints and recovery

| Request | Behaviour |
| --- | --- |
| `GET /api/billing` | Returns the current plan, price, eligible providers and management route. Can downgrade or revoke from gateway state. New positive evidence must arrive through the signed receiver. |
| `POST /api/billing` with `{"provider":"stripe"}` or `{"provider":"paystack"}` | Starts one checkout per member or resumes their existing open session with the same provider. The server rejects client prices and identities. |
| `POST /api/billing` with `{"action":"manage"}` | Rechecks ownership and returns a fresh, allowlisted provider portal link. |
| `GET /api/me?access=1` | Refreshes the signed-in member’s entitlement without journal content. |
| `POST /v1/webhooks/stripe` and `POST /v1/webhooks/paystack` | Aliases for `/api/stripeWebhook` and `/api/paystackWebhook`. A signed event is checked against the current matching payment before applying it. |

Database changes and consumed event IDs commit together. If a return precedes the signed event, the web app keeps the member on Free and blocks a second sale. Refresh after delivery. A receipt that arrives before settlement may return 503 for provider retry. A refund or dispute can remove access while a provider subscription remains renewable. Manage renewal through the provider. Suspending an account does not cancel renewal.

The public `ignite-promises-testing.vercel.app` API allows authenticated, owner-scoped `GET /api/billing` only, returning `plan` and `readOnly`. It never accepts billing mutations or webhook events. Keep gateway credentials off this project. After signed sandbox confirmation, refresh with the same Clerk test account in Expo.

## Google Play closed-test verification

The Android server adapter runs only in local development or on the designated branch Preview with explicit credentials. Use a Play license tester, an approved test build and a backend the build can reach. The current public Expo reader cannot verify purchases. Never embed a protection bypass key in a mobile app.

- Set `PLAY_SERVICE_ACCOUNT_EMAIL`, the multiline RSA PEM `PLAY_SERVICE_ACCOUNT_PRIVATE_KEY` and a stable, independently generated `PLAY_ACCOUNT_BINDING_SECRET` of at least 32 characters on the server. Limit Play permissions to this app and required purchase operations. Set `PROMISES_PLAY_TEST_ENABLED=true` after configuring package `com.onenetservers.ignitepromises`, subscription `promises_pro` and monthly USD base plan `monthly`.
- An authenticated `POST /api/billing` with `{"action":"playIntent"}` reserves the checkout and returns the product, base plan and obfuscated account ID. Pass this ID to Google Play when starting billing. Use the actual store price in the purchase sheet.
- Submit `{"action":"playVerify","purchaseToken":"<device receipt>"}` on completion and on restore. The server obtains a short-lived OAuth token, checks the Android Publisher API for the test marker, account, product, plan, payment order, expiry and state, then binds the token hash to the member. It acknowledges eligible purchases before returning Pro. Retry a failed acknowledgment by restoring. The database stores hashes of the purchase token and order ID, never the raw values.
- Pending transactions block a second purchase until resolved in Play and checked again. Account hold and pause withdraw access on verification. Cancellation preserves the paid period. An expired period cannot confer access. A replacement token must link to the existing token for that member. An authenticated receipt verification or the protected test worker below can recheck Play status. Production Play purchases and Apple payments are disabled. The native app supports manual refresh and plan details. On Android, a verified Play subscription offers a fixed Play management link. Starting and restoring a store purchase on the device still require a native store integration. Verify those flows on a real license-test device before considering release.

## Reconciliation and alerts

These are private, bounded command-line tasks. Deployment alone does not schedule them. Apply the idempotent `db/billing.sql` migration first. It adds a review timestamp, claim indexes and scoped claim functions. Claims are isolated by environment, made with row locks and leased before provider I/O. A worker cannot read a member’s full history. Run both from a scheduler with a matching deployment identity. Never pass payment identifiers as arguments.

1. On the protected branch Preview, set `PROMISES_BILLING_RECONCILE=test` and run `node scripts/billing-reconcile.mjs` every minute. One run claims up to 12 due web checkouts and processes at most three concurrently. Stagger additional runs for a backlog. The task can reduce access and flag missing signed receipts. It cannot grant a paid month on the basis of polling alone. Check the matching provider destination and redeliver missing signed events. For a separately approved paid environment, the equivalent switch is `live` with the production identity and credentials below.
2. To receive Play updates on that Preview, configure a dedicated test Google Cloud Pub/Sub pull subscription for Play notifications. Grant its consumer permission only on that subscription. Set `PLAY_TEST_PUBSUB_SUBSCRIPTION=projects/<project>/subscriptions/<subscription>` and `PROMISES_PLAY_TEST_NOTIFICATIONS=enabled` alongside the test settings above. Run `node scripts/billing-play-updates.mjs` frequently. Each run pulls at most five messages and rechecks linked purchases with Google Play. A notification alone never grants access. Monitor redeliveries and dead letters. No public notification endpoint is exposed.
3. Alert on nonzero exits and on `billing.review` warnings. Exit 1 means the command failed. Exit 2 means the batch requires attention or retry. Check for missing receipts, mismatched payments, failed lookups, late payments and unacknowledged messages. Correlate timestamps with provider delivery records. Never paste purchase tokens, headers, payloads or secrets into the incident log.

The web and native clients remove access at a known paid deadline and recheck on refresh. The server enforces that deadline independently. Test an active session across expiry, including backgrounding the device. Confirm a later signed renewal restores access without loss of saved entries.

## Paid release controls

Use an isolated production database with `db/billing.sql` applied after the core production migrations. The paid tables begin empty, have forced row-level security and never copy sandbox records. Never create a paid grant from a test transaction.

Only the designated Vercel production project with `https://app.mypromises.xyz` as its first `APP_ORIGIN`, live Clerk credentials, a distinct Neon project and the `promises_runtime` database role qualifies. Keep `PROMISES_BILLING_MODE` unset until separately authorized. After approval, set it to `live` with the dedicated `STRIPE_LIVE_SECRET_KEY` and `STRIPE_LIVE_WEBHOOK_SECRET`. This enables the live receiver and management. The server still refuses new checkout until both `PROMISES_STRIPE_LIVE_RECEIVER_VERIFIED=true` and `PROMISES_STRIPE_LIVE_CHECKOUT=enabled`. Remove only the checkout flag to halt new starts while retaining subscriptions and reconciliation.

Before enabling payments, verify published terms and refund disclosures, cancellation and receipt settings, provider approvals, delivery monitoring and an incident recovery process. Keep separate records of explicit release authorization and acceptance results.

## Verification

With the project dependencies and `npm ci --prefix validation/native` installed, run the following command.

```sh
node --test --test-concurrency=2 checkout.test.mjs web-billing.test.mjs play-billing.test.mjs billing.test.mjs billing-recovery.test.mjs validation/native/billing.test.cjs validation/db-protection/preview.test.mjs
```

These tests use synthetic providers and local PostgreSQL. For each enabled sandbox provider, complete an actual checkout with a separate free test member. Check the signed event, second-device access and another member’s isolation. Exercise an interrupted checkout, duplicate attempts, a late event, replay, wrong signature, renewal, cancellation and refund. Record only sanitized results, times and deployment revision.

[Stripe Webhooks](https://docs.stripe.com/webhooks) · [Stripe subscriptions](https://docs.stripe.com/billing/subscriptions/webhooks) · [Paystack Webhooks](https://paystack.com/docs/payments/webhooks/) · [Play verification](https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.subscriptionsv2/get) · [Play acknowledgment](https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.subscriptions/acknowledge) · [Play lifecycle](https://developer.android.com/google/play/billing/lifecycle/subscriptions) · [Play notifications](https://developer.android.com/google/play/billing/rtdn-reference) · [Pub/Sub pull](https://cloud.google.com/pubsub/docs/reference/rest/v1/projects.subscriptions/pull)
