# Subscription access and suspension

The server checks Clerk for personal subscription access. Neon stores no payment details or plan flags. This integration ships with billing disabled. Existing accounts with the boolean `publicMetadata.adFree` set to `true` retain access, even if billing is disabled.

## Test in a preview

1. Use matching development keys for Clerk on the web, server and Expo app. Point Expo at the preview API with `EXPO_PUBLIC_API_URL`. Configure the trusted web origin as described in [backend setup](./README.md).
2. In the Clerk development instance, enable [Billing for users](https://clerk.com/docs/guides/billing/for-b2c). Create a publicly visible personal plan with slug `ad_free`, or give a personal plan the feature slug `voice_checkins`. Use Clerk's test payment environment. Prices, currency, intervals and trials come from Clerk.
3. Set `CLERK_BILLING_ENABLED=true` on the preview server and redeploy. Leave this unset on production until pricing, payment setup and end-to-end checkout are approved. The flag controls the app's pricing table and entitlement checks. It does not deactivate an existing Clerk Billing configuration or cancel subscriptions.
4. Sign in on the web with a test user who has no manual grant. Open **You → Subscription**, complete a test checkout in the [Clerk pricing table](https://clerk.com/docs/js-frontend/reference/components/billing/pricing-table) and tap **Refresh access**. Check the same account in Expo and refresh access there. Expo reads the account status and does not start a purchase.
5. Open **Manage subscription** on the web to use [Clerk's user profile](https://clerk.com/docs/js-frontend/reference/components/user/user-profile). Test cancellation, the remaining paid period, and eventual removal of access. Also verify that a different account keeps its own access.

## Server behavior

Both `GET /api/me` and `GET /api/me?access=1` require a verified Clerk session. The shorter response contains only `adFree`, `billingEnabled` and `access`. It skips the journal and profile queries. Both endpoints read the current [user subscription](https://clerk.com/docs/reference/backend/billing/get-user-billing-subscription) when billing is enabled and the user has no manual grant.

| Access | Voice | Meaning |
| --- | --- | --- |
| `included` | Yes | Trusted Clerk administrator granted `publicMetadata.adFree`. |
| `subscription` | Yes | A personal plan or feature matches and covers the current period, including a valid trial or a canceled item through its remaining paid period. |
| `free` | No | No qualifying current subscription. Default free plans, organization plans, expired items and past-due subscriptions do not qualify. |
| `unavailable` | No | The subscription lookup failed. The app withholds checkout until a successful refresh. Journal sync can continue. |

The server uses the authenticated user ID, ignores user-editable metadata, and rejects plan fields in profile writes. On-device voice controls are a product feature. They cannot prevent someone from downloading public model files. Any future paid server operation must check access on the server.

## Pause or restore an account

An administrator can set `privateMetadata.suspended` to the boolean `true` in Clerk. The next authenticated request returns HTTP 403 with code `account_paused`. The same restriction applies when Clerk reports a banned, locked or deprovisioned user. These checks run before personal data access and Ignite Live host actions. Public guest features remain available.

To restore access, remove the suspension flag, resolve any separate Clerk restriction and sign in again. Suspension leaves saved data and subscription billing in place. Handle any required cancellation separately in Clerk.

Run `node --test billing.test.mjs` for the local verification suite. It uses generated test keys and simulated Clerk responses. It does not contact a payment provider.
