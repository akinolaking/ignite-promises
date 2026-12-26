# Promises — Scripture and Spiritual Growth Development Plan

**Draft development plan | 26 December 2026**

Purpose: make Promises a calm, Scripture-centred companion for daily faith, prayer, reflection and community. The app is free; subscription functionality is disabled. Preserve the approved Today and dashboard experience. This is a plan, not a claim that the changes have been implemented.

## 1. Scripture rights and translation decision

A free, advertisement-free and paywall-free app may qualify for YouVersion's non-commercial Platform access. That removes the subscription-related obstacle, but a Platform key does not grant every publisher's rights. Each Bible edition must be available to the Promises organisation under its accepted licence. [Platform eligibility](https://help.youversion.com/l/en/article/72ghg45c41-how-to-sign-up-for-platform) · [Content licences](https://help.youversion.com/l/en/article/tybg12tv73-managing-content-licenses)

**NKJV:** desired default if Promises has the appropriate approved edition entitlement. The public NKJV catalogue entry is not evidence of that entitlement. The standard API does not authorise distributing a complete permanent offline Bible; the Thomas Nelson quotation allowance is not a whole-Bible distribution licence. Obtain explicit offline distribution permission before bundling it. API display, caching, sharing and gatherings presentation must follow the accepted edition's particular terms. [NKJV catalogue](https://www.bible.com/versions/114) · [Publisher](https://www.thomasnelsonbibles.com/nkjv-bible/) · [YouVersion caching](https://developers.youversion.com/guides/caching)

**Current evidence:** Promises has a YouVersion app-key configuration, but the current provider is hardcoded to WEBUS and gated by a commercial-approval flag. Live media returned WEB; Today content can contain ASV. The actual organisation-specific NKJV entitlement has not been verified. Do not bypass the commercial gate by falsely setting commercial approval. Replace the gate with an explicit, verified free-app eligibility and edition-rights configuration. No key or secret should be exposed.

### Offline translation catalogue

| Edition | Approach | Offline distribution | Recommendation |
|---|---|---|---|
| BSB — Berean Standard Bible | Modern, balanced, source-faithful | Public-domain dedication by publisher | Preferred offline starting default; readable for daily devotion |
| LSV — Literal Standard Version | Strongly literal/formal | Publisher's unchanged CC BY-SA edition; retain notice and verify exact source licence | Optional literal pack |
| WEB Updated | Formal-leaning, modern | Public-domain source, retain version identity | Retain existing offline library and user choices |
| FBV — Free Bible Version v5.2 | Meaning-focused/dynamic | CC BY-SA 4.0, with attribution and applicable share-alike obligations | Recommended dynamic offline pack |
| ASV 1901 | Formal, older English | Public-domain edition | Optional study pack; preserve existing Today attribution |
| NKJV | Formal, modernised traditional English | Separate publisher permission for complete offline distribution | Preferred online default after entitlement verification; offline only with explicit permission |
| NLT, GNT, NIV and other protected editions | Dynamic or balanced, depending on edition | Not approved for bundling merely because the app is free | Optional online choices only after individual licence approval |

Official downloadable sources: [BSB rights](https://berean.bible/terms.htm), [BSB downloads](https://berean.bible/downloads.htm), [LSV publisher](https://www.lsvbible.com/get-the-lsv), [LSV edition rights](https://ebible.org/englsv/copyright.htm), [WEB rights](https://www.ebible.org/engwebp/copyright.htm), [FBV publisher](https://www.freebibleversion.org/), [FBV v5.2 distribution](https://open.bible/bibles/english-freebible-text-bible), [ASV rights](https://ebible.org/eng-asv/copyright.htm). Verify each exact downloaded edition, licence and full 66-book coverage before release; use immutable source text. KJV is not a blanket worldwide public-domain choice because of UK publication rights. [Cambridge rights example](https://www.cambridge.org/sites/default/files/media/documents/Sample%20Text%20Pages.pdf#page=2).

**Default behaviour:** until NKJV rights are established, new users may start with BSB offline and select WEB, LSV or FBV. Preserve existing users' explicit choices and saved references. If NKJV becomes approved online, let users select it and clearly show offline availability; offer a user-selected offline alternative when disconnected, never label BSB/WEB as NKJV. If offline NKJV rights are granted, add it as the preferred default across the reader, Today, check-in, prayer and gatherings wherever the actual edition can be retrieved. Historical excerpts remain correctly attributed.

## 2. Phase 0 — Foundation and release gates

- Verify the YouVersion organisation's edition licences using its secure key and compare app-entitled versus available catalogues; retrieve a representative passage and confirm its actual edition and notice. [API usage](https://developers.youversion.com/api-usage) · [API errors](https://developers.youversion.com/error-codes).

- Record each edition's source, revision, licence, attribution, territorial constraints and permissions for retrieval, caching, offline files, excerpts/sharing and gathering presentation. No permanent protected text cache by default.

- Import only approved offline sources. Use versioned, hashed content packs and automated coverage/verse-mapping checks. Retain WEB for existing users. Include BSB locally; make LSV and FBV optionally downloadable to limit app size. Confirm fresh offline install versus previously downloaded packs.

- Establish the current Build 21 baseline (APK, dashboard, Today, Prayer, Explore Faith and navigation). Preserve the established Android signing key and existing flows. Obtain and compare the approved Figma gathering designs before implementing changes, since direct Figma parity was not verified in the prior audit.

- Gate each feature with a staging flag and migration/rollback plan. Do not publish until visual and functional acceptance is recorded.

### Phase 0A — Dashboard breathing room and working notifications

- Refine the existing dashboard fold by fold, not as an entire redesign. Audit the initial viewport and every subsequent scroll section on compact, standard and large phones; establish a consistent spacing rhythm, section margins and readable card separation. Preserve content, order, cards, navigation, safe areas and scroll behaviour. Avoid forced fixed-height folds, clipped content and excessive gaps.

- Reduce the main greeting and displayed name font sizes by exactly 15% relative to their approved baseline (multiply the current font sizes by 0.85); adjust line heights proportionally while respecting system text scaling. Verify long names and accessibility at larger text sizes.

- Make the notification bell genuinely functional: audit the current event model and route, then wire the bell to a real account-scoped notification centre with unread count, read/unread state, mark all as read, refresh, pagination, empty/loading/error states and links to permitted destinations. Use real app events (e.g. gathering invite or reminder where configured), not fabricated badge values or dummy content. Keep in-app notification inbox independent from optional OS push permission; test permission denied and signed-out/account switching. Do not accidentally expose another user's notifications.

- Acceptance: capture matched before/after screenshots of every fold on small and large Android/iOS viewports, light/dark and larger type. Verify the exact 15% change, screen readability, all previous dashboard actions, scroll and navigation, and a real staging notification from creation through bell badge, open, read, deep-link and persistence after restart. Test a second user for isolation.

- Gate dashboard spacing and notification changes independently, default off until approved. Use feature-specific staging flags with an existing-layout fallback and additive database migration if needed. Do not combine a navigation rewrite, dashboard rebuild or unrelated refactor with these changes.

### Phase 0B — Profile identity and country

- Correct the first-name persistence path from sign-up/onboarding and profile edit through the account-scoped application profile, Clerk identity profile and authorised Cockpit user management. Preserve real names, and do not infer from email addresses.

- Add an optional, user-editable country using a validated ISO country code, readable name, clear/unset choice and existing design conventions. Do not infer a country from IP or request device location. Store minimal private metadata in Clerk and display it only to permitted Cockpit staff. Test create, edit, clear, reload and account boundary behaviour.

- Keep profile repair and country independently gated. Verify both old and new accounts and keep names/settings intact on a transient identity-provider error.

**Implementation scope:** the owner has approved all non-AI phases. AI moderation and AI emotional classifiers are deferred; deterministic private Journey insights remain in scope. Physical-device acceptance will be performed by the owner. Automated, simulated, and browser verification remains part of this work. Progress and handovers are tracked in GitHub without secrets or user records.

## 3. Phase 1 — Scripture foundation and elevated Bible reader

The full Bible screen should feel like a quiet reading space, not a dense utility screen. Keep the existing theme and add a restrained reading-focused layout: clear book/chapter and translation selector, comfortable typography and line spacing, light/dark reading modes, previous/next chapter, precise search and continuous reading position.

**Core experience:**

- Tap or long-press a verse, select one or multiple verses, then open a simple action sheet: Save, Note, Highlight, Emoji, Share, Copy.

- Save/bookmark personally meaningful verses, add/edit/delete private notes, mark with a small colour palette or optional emoji such as 🙏, ❤️, ✨ and 🕊️. Use accessible names as well as colours. Allow removing or changing each mark without altering Scripture text.

- One personal Scripture library for saved passages, notes, marks, and reading history; filter by book, date, translation, colour or emoji. Opening an item returns to the correct passage.

- Share a preview with reference, actual translation and required copyright. Use allowed excerpts or approved links; never include private notes unless explicitly selected. Provide a neutral fallback when sharing rights restrict copying.

- Per-user defaults and offline pack management in Settings. A clear indicator distinguishes locally available and online editions. Preserve prior bookmarks, notes and preferences. Avoid changing unrelated dashboard flows.

**Data and acceptance:** Store stable book/chapter/verse-range references plus edition/revision and map cross-version versification explicitly. Prefer encrypted, account-scoped offline storage for private notes, with opt-in secure sync and deletion/export. Test 66-book coverage, correct verse numbers, text/edition identity, fresh install in airplane mode, saved-reference migration, multi-verse notes and marks, cross-version selection, dark/light and accessibility, offline sharing and copyright limits, then real Android/iOS visual and interaction checks. Success means a fresh user can read, annotate, revisit and share a passage end to end.

## 4. Phase 2 — Gatherings and safe community

### Elevation feature 1 — Full mobile Gatherings parity

The prior code audit found basic create/schedule/reopen/end, invites, lock/admit/remove, co-host, reading presets and metrics. Complete the missing host workflow rather than patching screens:

- Match Console controls for voice/music mixer and meters, private microphone test, start muted, independent mute and music/ducking, multi-file worship sets (preview, reorder, add/remove, save, expiry/rights, transport controls and monitoring), presentation/full-screen QR, detailed diagnostics and historical attendance/playback views.

- Add searchable Bible picker: choose book, chapter, verse/range and approved translation; search and preview before presenting. Hosts can add any valid passage, not only curated suggestions. Respect version-specific rights for broadcast and share.

- Verify server relay and configuration, role permissions and permission revocation. Previous public media health probe returned 503 and required relay configuration could not be confirmed; this must be investigated, not described as an established production outage or a successful rollout.

- Real test: host, co-host and guest on separate devices/networks, private room and admission, microphone/music transitions, scripture presentation, lost connection/rejoin and end session. Compare screens and control states against Figma and Console. Run existing live tests plus explicit new interaction tests.

### Elevation feature 3 — AI-assisted moderation and safeguarding (future integration)

Moderate public gathering text, public posts and contributor submissions with a human review queue, severity rules, clear feedback, reports, appeals and audit history. Start with text; assess consent, retention and live-audio feasibility before any audio analysis. No default recording or monitoring of private prayers/check-ins. Use staged synthetic tests for harmful content, context, false positives and misses. No AI training or unapproved processing of licensed Scripture; keep recommendation retrieval distinct from classification. [YouVersion terms](https://platform.youversion.com/terms).

## 5. Phase 3 — A meaningful private daily rhythm

### Elevation feature 4 — Guided Quiet Time and optional Focus

Offer 5-, 10- and 15-minute sessions with Scripture, silence, reflection and prayer. Keep optional distraction control under You → Settings → Reminders & Focus, default off. Users can select Bible reading, check-in, Today and prayer sessions. Android: request notification policy access only when enabled; use an app-owned DND rule, restore only the app's own state at session end, preserve user/emergency exceptions, and provide a timeout/recovery path. iOS: offer user-controlled system Focus/Shortcuts setup; the app cannot silently suspend everyone else's notifications. [Android DND behaviour](https://developer.android.com/about/versions/15/behavior-changes-15#dnd) · [Apple Focus](https://developer.apple.com/documentation/appintents/focus/).

Acceptance: test permission denial, active pre-existing Focus/DND, calls/alarms, normal exit, crash, interrupted session, timeout and device restart. Scripture and check-in remain fully usable without this permission.

### Elevation feature 5 — Prayer journey

Private prayer requests, follow-ups, journal entries, mark answered, private testimony, revisit answered prayers, and optional sharing with a specifically chosen prayer partner. Clear consent and granular visibility. Keep prayer and testimony distinct from public social engagement. Test private-by-default, sharing/revocation and offline sync.

### Elevation feature 6 — Spiritual rhythms

User-selected gentle plans for Scripture, prayer and reflection; schedule and reminders respecting time zones, snooze, pause and resume. No shame-based streaks or spiritual productivity scores. Let users choose a rhythm (e.g. morning reflection, weekly prayer review) and change it without losing history. Test reminder time-zone and daylight-saving changes, cancellation, opt-out and device permissions.

## 6. Phase 4 — Emotional depth and personal insights

### Elevation feature 2 — Nuanced emotional classifier (future integration)

Expand mood classification to mixed feelings, intensity, context, recurring patterns and user corrections. Make emotional suggestions optional, confidence-aware and understandable. Low confidence prompts a neutral choice rather than making a confident inference. Do not diagnose illness. Connect user-confirmed feelings to accurately sourced Scripture references, optional reflection and prayer, without generating Bible text or training on protected translations. Test against labelled consented/synthetic examples, ambiguity, safety cues and overconfident classification. Keep private material out of public moderation.

### Elevation feature 7 — Deeper Journey insights

A private weekly/monthly reflection of user-confirmed emotional trends, Bible passages saved, prayer journey and chosen rhythms. Surface connections gently (e.g. passages a user returned to), allow hiding/deleting entries and opt-out of insights. No spiritual score, medical claim or inferred judgement. Test consent, cross-account isolation, export/deletion, factual links and data minimisation.

## 7. Release verification and order

1. **P0 — rights + existing release baseline, followed by P0A dashboard refinement.** Resolve translation entitlements and Gatherings relay/configuration evidence; preserve the current flow. Gate spacing, greeting/name typography and notification centre separately.

2. **P1 — elevated Bible reader + offline versions.** Read, save, note, mark by colour/emoji, share, search and set defaults. Release independent of pending NKJV offline rights using authorised alternatives.

3. **P2 — Gatherings parity + public safeguarding.** Validate actual mobile host/co-host/guest sessions and all Console equivalents. AI moderation moves from test queue to release only when safety criteria pass.

4. **P3 — Quiet Time, Prayer Journey and rhythms.** Real device Focus permission and recovery, prayer privacy, reminder delivery.

5. **P4 — emotional classifier and deeper Journey.** Consented private signals, controlled evaluation, transparent correction and privacy tests.

For every release: compile/typecheck, automated functional tests, data migration and security tests, staging deployment, exact signed APK/build identity, visual QA against approved designs, actual end-to-end device interactions, regression checks, and a requirement-by-requirement acceptance ledger with evidence links. Distinguish implemented, automated-tested, visually inspected, device-tested and signed off. Do not treat a screenshot or passed unit tests as complete. Keep production promotion separate from staging acceptance.

**Product priority:** Scripture reader first, Gatherings parity second, then the private daily faith experience. No subscription or paywall should be introduced in this work. No source code, licences or deployment settings have been changed by this plan.