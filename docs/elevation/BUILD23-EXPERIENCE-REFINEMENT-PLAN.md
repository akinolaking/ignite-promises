# Promises — Build 22 physical feedback and proposed Build 23 refinement

**Status:** read-only source review and planning. No application code, production data, APK or deployment changed. Build 22 remains live. Retain current Today, Journey, check-in, prayer, Bible, listening, account, Gatherings and Android Focus behavior. AI enhancements and physical acceptance remain outside implementation scope.

## 1. Notifications, navigation and dashboard

**Verified source:** mobile/Notifications.js explicitly appends Listening activity and Back to Today. Each notification is a bordered card with a separate full-size mark read/unread button. In mobile/SpiritualRhythms.js, SpiritualLinks is a pair of generic rows. Both the Quiet Time card and SettingsMenu.js refer to Moon, which does not exist in glyphs.mjs; Glyph.js silently returns null.

- Inbox: remove both unrelated bottom links; use normal back navigation to the actual origin. Keep Listening activity under Activity. Use compact 64–80 dp typical rows with icon, title, short detail, relative time and unread dot, variable height and accessible touch targets. Mark on successful open, mark unread/read through accessible overflow; keep refresh, mark all, pagination, loading, errors, account isolation and correct destination. Empty state: “You're all caught up.”
- Dashboard: replace generic rows with a well-spaced “Make room for God” section. Elevated **Quiet Time** card with calm art/valid crescent or candle glyph, duration and Start; **Your spiritual rhythm** card showing real next practice/time (e.g. Prayer · 8:00 pm), or Set your rhythm, and Manage. Use existing design tokens and type hierarchy, responsive stacking at narrow width/large text; retain mood/check-in, Today, greeting/bell, recap, verse and all shortcuts. No guilt-based streaks or fake completion.
- Quiet Time start: “Scripture · Silence · Reflection · Prayer”, duration selector, Start and small Focus link. In session one brief prompt and clear timer/finish. Keep actual safe Focus and session history.
- Fix registered/missing glyphs and make Reminders & Focus visible and consistently named in Account Settings and profile. Separate Notifications inbox from Listening activity while preserving both routes.

**Acceptance:** compact inbox and both dashboard cards on 320/360/390 logical widths and large type; correct unread/pagination/marking and navigation; valid icons and no dashboard regression; context-specific Focus permission/exit and session save verified.

## 2. Spiritual Rhythms and a single reminder scheduler

**Verified source:** mobile/reminders.mjs has existing daily Check-in and Prayer schedules (promises.daily.v1 and promises.prayer.v1). mobile/spiritualRhythms.mjs schedules separate per-weekday Scripture, Prayer and Reflection reminders. Two prayer schedules can coexist. The new screen repeats explanatory text and large forms, including private backup.

- Authoritative schedule model for Check-in, Scripture, Prayer, Reflection: Reminders & Focus and Spiritual Rhythms edit the same plan, not independent values. Daily/selected weekdays, native time picker, on/off, one next-notification time, pause/snooze; route taps to correct existing screen. Preserve silent private lock-screen text, widgets, opt-in, local time, permission and account binding.
- Idempotent migration: preserve existing enabled check-in/prayer settings across upgrade. If old and new prayer schedules collide, reconcile to one effective schedule, preserve prior user choices and surface conflicting times for review rather than losing them. Verify new OS schedule before canceling superseded IDs; handle restart, sign-out, timezone/DST, permission denial, snooze and device switch.
- Compact rhythm rows (Scripture · Mon–Fri · 7:30 am; Prayer · Every day · 8 pm; Reflection · Not set), native edit sheet, “Save”, minimal contextual copy. No repeated separate save/toggle/snooze forms. Completion status reflects genuine practice, not an invented streak.
- Move account backup controls to Privacy and data → Private activity backup. Short “Back up your private activity across devices”; details under What's included? and explicit confirmation. Keep actual consent, account-protected (not E2E encrypted) disclosure, local focus/notification settings, conflict handling, export, revoke and erase.
- Focus: status, Open Do Not Disturb settings, per-context opt-ins, End focus; detailed explanation under How Focus works. Retain Android system-controlled native rule and iOS user-controlled Focus/Shortcuts rather than falsely claiming automatic silencing. Don't obscure permissions/safety.

**Acceptance:** existing reminders, widgets and tap behavior preserved; no duplicate prayer notifications on device, including migration and interrupted upgrade; real device local scheduler/Focus acceptance remains with user.

## 3. Give my life to Christ — distinct spiritual milestone

**Verified source:** mobile/App.js routes Give my life to Christ into care(source) and MemberCare.js, which lists Prayer partners, Your requests and available ministers. The passage and guided prayer already exist in care but the decision is not an independent, durable private milestone.

- Dedicated private route: What it means to follow Jesus → John 1:35–42 (full licensed passage; supporting references optional, e.g. Romans 10:9–13, Ephesians 2:8–9) → optional prayer of surrender or pray in your own words → “I've decided to follow Jesus” → optional private date (today or actual chosen past date), edit/delete.
- Save the decision securely on device, with optional explicit logged-in private backup. No forced account/connection/minister or automatic announcement. Native Share with a friend, with explicit preview of only selected date/message/reference. Never expose religious decision, prayer or belief in public Clerk metadata.
- Next steps: Explore Faith, Scripture, prayer and rhythm. Optional “Request a minister to follow up” or “Request a call back”. User chooses exact data, contact method and time window, explicit consent. If none available, genuinely persist a pending staffed queue request rather than block the decision; show real status, ability to withdraw and reassignment/escalation. Callback only if actual staffed channel exists; otherwise transparent in-app follow-up. Retain existing 18+ direct contact/safeguarding rules; under-18 users can privately decide, use appropriate trusted adult/safeguarding route.
- Reuse existing care case, approved minister directory, audit and safeguarding workflow with typed salvation follow-up purpose and assignment queue; no duplicate prayer request/partner feature.

**Acceptance:** decision can be made offline w/o minister; date survives restart and can be edited/deleted; share and follow-up are voluntary, accurately persisted and permission-tested to real authorized minister/Cockpit inbox, with no private content leakage.

## 4. Ministry application — actual end-to-end pathway

**Verified source:** MinisterConsole.js has application form, pending/correction/withdraw workflow; operations/service.mjs and repository.mjs store application and invitation; Cockpit lists ministry applications. The flow requires recent MFA/consent, eligibility and independent review; why it appeared non-functional on the user's phone is not yet proven. This feature is application to serve as verified minister, not a prayer/salvation form.

- Label “Apply to serve as a minister”; explain in one sentence, status badge, eligibility and form. If Clerk step-up/consent required, show an actual actionable step and return to application (reuse existing email step-up; no paid upgrade/bypass). Fields: name, church/ministry, affiliation proof method, safeguarding/conduct; sensitive evidence handled separately by authorized reviewer, not made public.
- Submission receipt, pending, correction/resubmission, invitation, accepted/expired states. Admin independent checks/approval and scoped term-limited invitation; verified minister inbox only after acceptance. Actual communication is in-app and audited; no instant staff or contributor rights.
- Test ordinary member on real hosted path → application created → Cockpit review/return or invitation → applicant accepts/verified inbox; deny unrelated member, duplicate submissions, expired MFA and inappropriate role grants. Establish exact Build22 failure before claiming fix.

## 5. Explore Faith — evergreen learning, supported by contributors

**Verified source:** Explore.js shows only Psalm 46, Pray in my own words (opens prefilled prayer), session-only note and Talk to someone. Existing promises_resources submission/review and published resources already exist; published content currently appears under Your requests in MemberCare.js. Today has a separate contributor directory/editorial mechanism.

- Distinct visual identity: recognisable, well-formed dove or approved simple artwork. Calm content dashboard: New to faith / Faith in Christ; guided Prayer of faith; Pray in your own words (blank editor, optional prompt, actual private Write a note and Finish prayer with explicit save/record practice once); Talk to someone remains.
- Evergreen browsable library: topic/category, book of month, message of week/month, faith studies/series, contributor teachings, search, save, follow and attribution. Today remains timed seven-day devotionals; no identical/duplicate feed. Connect the new-believer next steps to learning and practices.
- Extend existing reviewed resource and contributor workflows, not a parallel CMS. Give specifically approved Today contributors (such as Pastor Tosin Babalola) resource author permission without minister/care/staff access. Content type/title/summary/body, topic, references, author/avatar, media/source/rights, cover, publication dates, featured slots; editorial draft/submit/revise/admin approve/publish/pin/retire, audited and human moderated. Admin can curate Book/Message of the Month/Week. Book recommendations metadata/official link/original review, not protected book reproduction; sermon links/approved adaptations, no false attribution. Do not turn on AI filtering in this scope. Published only; no drafts or private member records exposed.
- Move reviewed resources out of care requests into Explore; maintain references from care where relevant. Browser/mobile contributor/administrator workflow and published reader verified.

**Acceptance:** approved contributor creates and submits content → admin previews/reviews/publishes/curates → actual member sees approved cards, reader/bookmarks/reference/source; unpublished/retired denied, permissions isolated. Own-words prayer is genuinely blank and private, save/finish and notes actually persist, older prayer and Today behavior retained.

## 6. Today: meaningful 150–250-word reflections and full Scripture

**Verified source:** server/modules/today/service.mjs validates excerpt to 250 **characters**, db/today.sql also constrains to 250 characters. Repository 12 series × 7 days = **84 source reflections**, 111–154 chars, 17–27 words, median 21. Production calendar documentation records 25 Dec 2026–18 Mar 2027 and explicitly warns not to re-import. DailyDevotional.js clips scripture to three lines/reflection four; full-reflection modal displays the same short excerpt. Hidden horizontal scroll and unlabeled bars, Read full scripture button placed below contributor actions. Both content and discoverability need fixing.

- Full reflection maximum **250 words**, aiming 150–250 meaningful words, not filling a quota: passage context, practical application, meaningful question, separate short prayer. All existing active/scheduled source cards across actual 84-day calendar inventoried; expand each short reflection and independently approve from original authorized teaching/notes. Preserve actual source speaker and distinction between contributor text and Promises Editorial adaptations. Check original 90-day target separately; don't claim 90 when repository contains 84.
- Add full reflection field/validated word count and practical character ceiling, retaining legacy short excerpt for older Build22 clients, dashboard preview and compatibility. Editorial word counter, textarea and exact preview; additive API/schema and reviewed revisions to current day IDs. Do not reimport or change seven-day unlock dates, subscriptions, contributor allocations or saved Journal snapshots. Preserve revision history and old saved snapshots; no silent rewrite of private saved records or source quotations.
- Prefer **single vertical devotional reader** with visible labelled tabs Reflection | Scripture | Prayer and direct Read full passage beside reference. Full Scripture wraps with verse numbers/actual translation attribution, full reflection scrolls without truncation, prayer and author/source, follow and save easily accessible. Dashboard preview intentionally short. If swiping retained, labelled step and visible Previous/Next, not mystery bars; keep separate swipe/date selector for seven days. Existing ASV passages correctly credited, selected licensed offline version usable when available, no unlicensed NKJV bundling. Large text/small screen no clipping.

**Acceptance:** 250 words accepted/251 rejected, content source review, old clients work, all relevant days revised, full Scriptures and maximum-length reflection readable at narrow/large text with labeled navigation. Friday week/unlock/follow and save snapshots preserved.

## Proposed sequencing & release gates

1. UX foundation: notifications, dashboard two-card elevation, icons, concise copy, one reminders/rhythms system, migration and Focus safeguards.
2. Today reader + actual reworked long-form content, additive revision/compatibility.
3. Dedicated decision + follow-up and Ministry Application end-to-end. Separate care/partner flows.
4. Explore Faith content library and editorial lifecycle, featured book/message and actual private prayer compositor.
5. Integration and release: extend 751 passing non-AI baseline with all targeted tests, native UI at narrow/large type, real hosted authorized test flows for new decision/ministry/curricular/editorial/content features, safe scheduling migration and account/consent/permission regression. Physical-device acceptance stays with user. Signed Build23 only after regression and actual hosted verification, keep Build22 and older APKs and live services. No AI expansion, paid resources, music hosting/relay changes or NKJV entitlement claim.

Implementation proposal only; wait for user's go-ahead. No production code or data modifications made.

## Additional physical-device feedback — check-in review copy

The Build 22 review screen in mobile/Feelings.js interpolates the selected mood into the literal sentence “{moodName(choices[0])} will guide your reading.” For Hopeful this renders as “Hopeful will guide your reading.” It is static UI copy, not AI. The first/primary selected feeling is passed to the existing recommendation flow on Open my Promise; preserve that behavior without telling users that their emotions dictate their spiritual experience.

- Remove the formulaic sentence. Keep the user’s selected feeling(s), date/time, Change feelings, and Open my Promise. If a supporting line is necessary, use “A Scripture and prayer for this moment.” Avoid a mandatory secondary statement, promised outcomes or personalized claims. Example: “I feel hopeful” → Open my Promise. Prefer a brief, respectful acknowledgment over template-generated advice.
- Audit the whole check-in journey (pick, review, reading, prayer, reflection, completion and empty/error states) for similarly robotic copy or over-explanation. Preserve up-to-four moods, explicit primary ordering, emotion safety safeguards, existing recommendations, entry/Journey save and all accessibility behaviors. For multiple feelings, show the selected labels plainly and only explain how to change selection when needed; do not force any feeling into unnatural grammar.
- Add tests for all existing emotions, custom emotion and multi-selection, confirmation routes, and check-in recommendations/previous history; review visually at narrow/large text sizes. Include in Phase 1.
