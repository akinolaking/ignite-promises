# Isolated recovery rehearsal

Run the rehearsal from the repository root with Node.js 24, Git and tar. Install the locked root and native-validation dependencies first.

```sh
npm ci
npm ci --prefix validation/native
node validation/recovery/rehearse.mjs <previous-sha> <candidate-sha>
```

The previous commit must be an ancestor of the candidate. The script defaults to the first parent of HEAD and HEAD when no commits are supplied. Use explicit SHAs when recording acceptance evidence. It exports both Git trees to a temporary directory and uses their actual API and migration code. Uncommitted application changes stay out of the rehearsal.

The local API listens on loopback. It uses two synthetic member identities, a synthetic super-admin identity and a fake identity verifier. The real Neon HTTP driver serializes scoped transactions. Its HTTP requests run on one reused, unprivileged PGlite PostgreSQL connection per database. No Neon credentials, remote endpoints or real accounts are used.

1. Initialise the prior schema and create two profiles and two journal entries through the prior API. Check member isolation, staff authorization, MFA enforcement and pooled request context cleanup.
2. Take a compressed PostgreSQL data-directory snapshot. Add one journal entry on the original database after the checkpoint. Restore the snapshot to another PGlite database. Verify both pre-checkpoint entries and both profiles, and confirm that the later write is absent from the restored copy.
3. Apply the candidate’s guarded production SQL to the restored database. Verify the prior API still reads it. Switch the same local API URL to the candidate, verify both accounts and save an entry.
4. Inject a candidate outage, switch the API back to the previous release and keep the migrated database. Confirm the candidate’s entry survived. Verify the previous API can still save a new journal entry and that protected reads stayed isolated.

The JSON result records both commits, backup size and digest, local timings, and the observed record counts. The script discards its synthetic database and temporary release copies. The restore timing covers archive loading and first successful reads by both members. The rollback timing covers switching the application handler and verifying both accounts.

## Acceptance limits

The rehearsal covers application compatibility and PostgreSQL authorization after an isolated local restore. It uses a data-directory snapshot and an embedded PostgreSQL runtime. It does not exercise Neon point-in-time restore, the hosted pooler, real Clerk sessions or Vercel deployment routing. The local timings and deliberately missing post-checkpoint entry do not establish a hosted recovery time or data-loss objective.

For a hosted rehearsal, use an isolated Neon branch holding synthetic QA records and separate Vercel previews for the same previous and candidate revisions. Record the backup timestamp and restored database identity. Verify restricted access and both member journals on the restored database before switching the test URL. Write after the cutover and confirm that an application-only rollback retains that write. Keep the database schema in place for that rollback and record the measured hosted recovery and any missing records separately.
