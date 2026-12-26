# Today publication calendar

The 84 readings run from Friday 25 December 2026 through Thursday 18 March 2027. Each day unlocks at midnight in London. The production calendar is already populated. Do not re-import the JSON files.

The first six weeks adapt Pastor Tosin Babalola’s teaching on forgiveness. Promises Editorial prepared the reflections and prayers. The following six weeks are credited to Promises Editorial because the speaker in the second recording is unconfirmed. The source notes in the daily records identify the relevant sermon segments. Contributor publication and private login ownership are separate.

The 78 unique references use the [1901 American Standard Version](https://github.com/openbibleinfo/American-Standard-Version-Bible/tree/master/usx-english-only). The reference list contains verse text without footnotes or editorial headings. The calendar test checks all 84 records against this list.

## Build 23 full reflections

The original 84 excerpts, dates, authors, Scripture texts and source references are unchanged. Each card has a second, full reflection (150–181 words) written as an original editorial application of the existing theme and passage, not as a sermon transcript or attributed quotation. The reader shows this field when present. Older clients still see the short excerpt, and already saved snapshots keep their original content.

Apply the Build 23 Today schema and its account erasure protection before enabling the feature flag. The schema/revision DDL is in `db/today.sql`; the account deletion changes are in `db/privacy.sql`. Review the new reflections and confirm rights before applying the owner-only calendar revision. Run `node scripts/today-reflection-revisions.mjs` to print the reviewable data transaction. Independently verify the production database/owner binding first, then apply only to the exact populated 84-card calendar. It refuses any missing, duplicated, mismatched or independently revised original card and is idempotent. Never use the original JSON import to create replacements. Run the production-shaped fixture test before applying to the real calendar.
