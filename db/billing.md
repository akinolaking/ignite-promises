# Promises Pro payment testing

The web preview uses hosted Stripe and Paystack subscription checkout for **US$2.99 monthly**. Clerk verifies the member and preserves previous Clerk test subscriptions and trusted staff grants. The server merges those checks with verified checkout records. The web app never collects card numbers. The mobile app can read access but does not initiate web checkout.

## Isolated setup

1. Use the designated preview Neon database. The guarded branch migration in `scripts/preview-db.mjs` applies the schema and billing changes in the isolated `promises_edge` schema. The application sets the `promises_edge_app` role and member scope inside each transaction. Confirm row security and cross-account tests pass. The public production site never reads test grants.
2. Configure the preview with matching Clerk development credentials. When `CLERK_BILLING_ENABLED=true`, a Clerk outage blocks new checkout to avoid selling a second subscription. The legacy `ad_free` plan or `voice_checkins` feature and boolean `publicMetadata.adFree` grants remain supported.
3. Scope sensitive variables to the protected `feature/promises-edge-checkin` preview. Set `STRIPE_SECRET_KEY` and/or `PAYSTACK_SECRET_KEY` to the respective test keys. Leave both unset on production. The adapter accepts only sandbox keys on a preview or local development server. The callback uses the first trusted `APP_ORIGIN` or the HTTPS deployment hostname from `VERCEL_URL`. Never put gateway secrets in Expo variables, browser assets, reports, logs or source control.
4. Redeploy the selected branch. Verify an authenticated `GET /api/billing` before inviting testers. A provider button means an eligible test key is present and local storage is accessible. Merchant acceptance still needs proof from checkout.
5. Save the Stripe test customer portal settings with cancellation enabled. For Paystack, confirm that the merchant supports monthly recurring USD card payments. Optionally supply the verified sandbox `PAYSTACK_PLAN_CODE`. Otherwise the first **explicit Paystack checkout** looks up or creates a matching test plan under a database lock. It rejects plans with the wrong currency, price, mode or interval. The test customer address uses an opaque checkout UUID at the reserved example.com domain. It cannot receive receipts. Use only test data on the Stripe form.

## Expo testing backend

The separate `ignite-promises-testing.vercel.app` project can read a verified member’s active test entitlement. Its project ID, production alias, deployment type, Neon project, test Clerk keys and allowed origin must match. Keep all gateway credentials off this project. Never copy the protected preview’s payment keys into Expo.

After completing a sandbox checkout, refresh access in the protected web preview first. Sign into Expo with the same Clerk test account. The testing API returns only the plan and a read-only flag on `GET /api/billing`. The query checks whether the signed-in owner has an active unexpired payment. It never returns gateway IDs, checkout links or card data. Checkout, provider portals and webhook callbacks are disabled on this target. Terms acceptance remains mandatory before saving entries.

Run `node --test validation/db-protection/preview.test.mjs` with the native validation dependencies installed to check access, isolation, expiry, revocation and the consent gate.

## Server contract

| Endpoint | Behaviour |
| --- | --- |
| `GET /api/billing` | Returns status, pricing, eligible providers and the original provider for management. Rechecks a stored checkout with the gateway. |
| `POST /api/billing` with `{"provider":"stripe"}` or `{"provider":"paystack"}` | Uses the verified identity and a server-owned price. Simultaneous attempts share one reservation. Resume an existing checkout with the same provider. |
| `POST /api/billing` with `{"action":"manage"}` | Resolves the current owner and rechecks the gateway customer. Generates a fresh hosted management link. No client-supplied subscription or customer identifiers are accepted. |
| `POST /api/stripeWebhook` | Requires the Stripe endpoint signing secret in `STRIPE_WEBHOOK_SECRET`. Checks a timestamped signature over the original bytes. |
| `POST /api/paystackWebhook` | Set `PAYSTACK_WEBHOOK_SECRET` for signed, timestamped events. A legacy signature is accepted only when the provider sends no new header and no separate signing secret is configured. |
| `GET /api/me?access=1` | Reads entitlement for this member without returning journal content. Call after refreshing billing status. |

A browser redirect does not confer access. The server grants Pro only after verifying the matching provider record, amount, currency and payment state. Database updates and event receipts commit together. The app keeps the last verified paid-through date and withholds new access on an unavailable database. Suspend a Clerk account with trusted `privateMetadata.suspended`. Suspension does not cancel an external subscription.

## Webhook delivery and limitations

A protected Vercel preview can block provider webhooks before they reach the server. **Keep deployment protection in place.** Use the member’s authenticated refresh for manual testing. For automatic testing, provision an approved test ingress for these two signed webhook routes. Keep other project routes protected and preserve unrelated merchant callbacks. No public webhook registration is created by the code.

Subscribe to Stripe checkout completion and expiry, subscription changes, paid and failed invoices, refunds and disputes. Subscribe to Paystack successful charges and processed refunds. When an event matches a checkout the adapter rechecks it with the test provider. Without automatic events, a renewal, cancellation or refund may be reflected only after refresh or expiry. A refund may leave a provider subscription renewing. Use its management portal to stop renewal as well.

The preview does not charge real cards or enable production billing. Before a paid release, isolate production persistence, enable and verify store billing where required, reconcile provider outages and old subscriptions, agree on data retention and record end-to-end acceptance results.

## Verification

Run `npm ci --prefix validation/native` to install the local PostgreSQL harness, then `node --test checkout.test.mjs web-billing.test.mjs billing.test.mjs` from the project root. The tests use synthetic gateway responses. They do not prove merchant access or completed payments.

For each provider, use a different free test member. Finish a hosted sandbox checkout, return, refresh, verify Pro on a second device and verify another account stays Free. Test declined and interrupted payments, simultaneous attempts, renewal, the cancellation portal, refund, duplicate events and a failed signature. Capture only sanitised IDs, status, times and the preview revision. Exclude checkout URLs, management links, tokens, API keys and card details.

[Stripe Checkout](https://docs.stripe.com/api/checkout/sessions/create) · [Stripe portal](https://docs.stripe.com/api/customer_portal/sessions/create) · [Stripe signing](https://docs.stripe.com/webhooks/signature) · [Paystack subscriptions](https://paystack.com/docs/payments/subscriptions/) · [Paystack verification](https://paystack.com/docs/api/transaction/) · [Paystack signing](https://paystack.com/docs/payments/webhooks/)
