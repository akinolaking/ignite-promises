# Prayer partners

The web app and Expo use `/v1/partners` through their authenticated request adapters. All operations require a signed-in account. Use GET to list your links and blocks. POST accepts one action at a time and rejects unrelated fields. The response has no partner account IDs, email addresses, telephone numbers, journal entries or recording data.

## Lifecycle

1. A Pro member sends `invite` with a chosen name. The response carries the only copy of the one-use link token. Send it as a URL fragment through a trusted channel. It expires after 24 hours.
2. A signed-in recipient submits `accept` with a name and token, or `decline` with the token. Either consumes the invitation. A successful claimant can read an eight-character code for 24 hours. They give that code to the inviter by an independent, trusted method. Names are self-chosen. The app cannot verify someone’s real-world identity.
3. The inviter posts `verify` with the link ID and code. A wrong recipient can be removed with `stop` or blocked. Sharing remains unavailable while verification is pending.
4. After a new check-in, the member approves a feeling and named recipient. The app sends `prepare` with `id`, `moodId`, `confirmedAt` in epoch milliseconds and `scope`. The same fields and returned token are required by `share`. The two-minute approval is single-use. The timestamp must be within the last 15 minutes, no more than 30 seconds ahead, after verification and newer than the prior confirmation or privacy reset. The client supplies the confirmation time. This protects against accidental replay but does not attest to the contents of an on-device check-in.
5. `once` shares up to 24 hours. `week` begins seven days of permission and shares one feeling. `continue` always requires an explicit choice and never extends the week. Sharing replaces the previous status. Only the most recent status is visible. Expiry is enforced on reads and writes. Expired database fields may remain until overwrite, clearing or link deletion. `clear` removes the status. `revoke` also cancels permission.
6. Responses include `id` and `moment` from the current status. A recipient can send the fixed messages `pray` and `check` and one `call` request. The owner can accept, decline or suggest a time using `reschedule` and `at` in epoch milliseconds. The recipient can accept or decline a proposal. Call arrangements use existing contact details outside the app. The app exchanges no numbers and places no call. No push delivery is implied.

## Safety

- `ghost` clears current sharing, replies and pending calls and gives the verified contact an in-app notice. The partner may use `ack` with the notice ID. Acknowledgement never controls whether the owner can return with `visible`.
- `quiet` ends all connections and pending invitations without sending a notice. The other person may still notice the link has gone. `return` allows fresh invitations and restores nothing.
- `block` affects both directions. `unblock` accepts the block ID and restores nothing. `stop` ends a single link. Disconnecting cannot erase anything previously seen or copied.
- A member can revoke, clear, stop, block, decline and leave quietly without agreeing to an updated notice. Other actions require current acceptance in deployed environments. Pending notice reads omit status, codes, replies and contact details.
- Pausing an account invokes quiet exit before updating Clerk. A persisted session cutoff blocks earlier sessions even if provider revocation is delayed. A new login with recent verification is required to resume. Sharing remains off. This does not cancel subscriptions.

## Deployment and checks

Apply the standard database scripts together, including `partners.sql` before `privacy.sql`. Preview and production use separate roles. Existing accepted links are preserved. Older feelings expire 24 hours after their original share. A newer unverified claim stays unverified across repeated migrations. Deploy the API and updated clients in the same release. Older clients can stop and block but must update to verify new links or approve sharing.

Run the focused checks from the project root.

    node --test partners.test.mjs validation/native/partners.test.cjs validation/db-protection/{privacy,preview}.test.mjs

For acceptance, use two authorised test accounts on different devices. Check confirmation, skipping, an intentionally forwarded link, loss of contact while offline, blocking, account pause, resumption and expiry. Observe that a stale screen cannot submit a response after the server has revoked access. Open partner views refresh on a timer or on return to the app. Previously rendered views can remain visible briefly.
