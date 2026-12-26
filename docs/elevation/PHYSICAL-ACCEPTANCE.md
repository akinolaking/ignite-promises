# Physical-device acceptance checklist

Product owner to complete after the gated candidate is built. Use a spare/test device or an environment where installing an internal test build is acceptable: the existing signed `device` build profile uses the original application identifier and targets isolated test accounts/storage. Do not replace a production install containing unsynchronised data. Never enter production credentials into a testing build. Keep signing keys unchanged. This document is a checklist, not a claim that device tests passed.

Record candidate commit, app build number, APK checksum, device OS/screen size and date. Use synthetic test accounts only. For each row record PASS/FAIL/BLOCKED plus evidence and retest result. The following checklist supplements automated/visual QA; it does not replace entitlement or hosting checks.

## P0A / P0B: dashboard, notifications and identity

- [ ] Fresh onboarding with a first name; restart and sign in again; see the correct name on dashboard, Profile, Clerk and authorised Cockpit member detail. Existing profile with missing Clerk name is repaired without overwriting unrelated last name.
- [ ] Edit first name, choose an optional country, restart, verify both profile and Clerk/Cockpit. Clear country; no inferred location. Verify a second account never reads the first account's private profile information.
- [ ] Dashboard at small/large phone widths; normal/large accessibility text; long name; top greeting/name reduced 15% against baseline; inspect every scroll fold for breathing room, clipping or card overlap. Open existing Today, Prayer, Explore Faith, Bible, Journey and profile flows without route regression.
- [ ] Create a real notification event (saved check-in / verified partner event); bell badge increments; open inbox, select event and deep link; mark one/all read; reload and verify persistent read state. Empty/loading/error behaviour, OS push permission denied and sign-out/account switch.

## P1: Bible

- [ ] Install fresh and open the offline BSB reader in airplane mode; select and read WEB, LSV and FBV as available. Compare book/chapter/verse numbering and visible attribution; omitted verses are clearly identified, never filled by another edition.
- [ ] Change default translation in settings and return to reader after relaunch; verify current passage reference, offline indicator and edition label. New live Scripture resolution should use authorised actual text, Today historical excerpts keep original edition.
- [ ] Navigate directly by book/chapter/verse, search, next/previous, adjust reading typography/theme. Test long passages and accessibility.
- [ ] Select single and multiple verses, save, create/edit/delete notes, change colours and emoji marks, revisit from Scripture library and filter/find. Share preview/copy correct actual version/reference/attribution; private notes not included without explicit action. Offline share restrictions and account isolation.
- [ ] NKJV remains unavailable as a bundled edition absent explicit offline licence; after legitimate online entitlement approval, verify actual authorised text, notice, no permanent cache and clear offline fallback. Do not mark this entitlement-dependent item passed before approval.

## P2: Gatherings

- [ ] Real host, co-host and participant using separate test accounts/devices/networks. Create private/scheduled room, QR and invite, verify admissions, lock, remove/revoke, co-host permissions, rejoin and end.
- [ ] Host private microphone test and start muted, meters and independent mic/music volume, mute, monitor/audible mix, music selection and ducking; exercise interruption/permission denied. Record whether actual relay health and remote playback are available.
- [ ] Select only authorised audio assets, multi-file set preview/reorder/remove, save/reopen, previous/next, pause/resume/stop and expiry/rights. Verify no local-only monitor accidentally broadcasts.
- [ ] Arbitrary book/chapter/verse/range with approved version, preview then present; correct exact title/version/notice on participant. Try invalid range and restricted edition, verify rejection. Close presentation/full-screen QR.
- [ ] History and attendance metrics reflect genuine sessions; check reconnect, waiting, connection/relay diagnostics and role restrictions. Compare approved Figma/Console fixtures if access is available.

## P3/P4: Quiet Time, prayers, rhythms and private insight (non-AI)

- [ ] Quiet Time 5/10/15-minute guided Scripture, silence, reflection and prayer. Start, pause/cancel/complete; resume/recover after backgrounding and restart.
- [ ] Optional Focus permission initially off. Android: deny permission, enable manually, test interruption/safe timeout and end; existing user DND, alarms and emergency settings remain unaffected; existing OS permission state is not overwritten. iOS: follow explicit system Focus setup, verify behaviour without claiming app-level DND control. Physical OS tests mandatory.
- [ ] Prayer Journey create/read/update/answer/revisit private prayer; optional testimony; private by default. Share to verified chosen partner only, revoke/expiry/unlink, confirm no cross-account data exposure. Offline/private storage remains scoped; verify export/deletion if enabled.
- [ ] User-selected Scripture/prayer/reflection rhythm and time-zone-safe reminders. Schedule, snooze, pause, cancel/resume; deny notification permission and change local clock/time zone; no forced notification or shame/streak scoring.
- [ ] Private deterministic Journey summaries reflect only actual user-confirmed data, permit opt-out/delete/hide and are not visible elsewhere. No AI model, diagnosis, sentiment classifier or AI moderation expansion.

## Release sign-off

- [ ] Existing sign-in, account switching, onboarding, Today, Prayer, Explore Faith, Bible WEB, reminders and Gatherings old behavior are preserved when new flags are off.
- [ ] Candidate exact source revision and all automated/regression evidence reviewed in GitHub.
- [ ] No secrets or private user records recorded in test notes or screenshots.
- [ ] No production promotion or production elevation flags until product owner signs physical acceptance and remaining rights/relay requirements are confirmed. Record explicit sign-off and use new signed release build rather than republishing test APK.
