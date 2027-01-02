# REFLINK v2.4 pilot review · 2 January 2027

**Decision** — Continue synthetic exercises. Hold the real-patient pilot pending the checks below.

## What the rehearsal showed

The synthetic staging database contained nine referrals from one sending facility to two receiving facilities. Eight records carried the test flag. Treat the whole environment as synthetic. Check the remaining flag before using it for report validation.

Five referrals had an acknowledgement. One acknowledgement preceded creation. Four valid intervals had a median of 43.6 minutes. Four referrals had no acknowledgement timestamp. Investigate the reversed timestamps and how offline entries acquire their creation time. Do not rank facilities or infer a clinical response time from this exercise.

Three completed referrals each had linked hospital feedback and a recorded PHC encounter. This establishes linkage only. Check the sequence and content during the field exercise. Compare a defined PHC–hospital pathway with its paper baseline using the same time window and milestones. Report missing, reversed and incomplete intervals separately. Preserve the existing disclosure controls when sharing aggregates.

## Recovery

The pre-cleanup PostgreSQL archive from 2 January matched its saved SHA-256 and decoded successfully. The archive contains facility, staff, referral and storage metadata rows. The dump predates test cleanup and must stay separate from live operations. Storage metadata cannot recover the attached files.

## Checks before live use

- Database lead — Restore to a fresh network-isolated Supabase-compatible recovery environment. Reconcile the archive counts, constraints, role permissions and audit history. Verify file recovery separately against an authorised object backup. Record elapsed time, errors and the latest recoverable point. Keep the test archive off production.
- Facility leads — Use synthetic identifiers on two physical devices. Print an offline draft, interrupt power, unlock the encrypted draft, review and requeue it. Verify a single saved ID at both ends after reconnecting. Check a changed staff account cannot send it. The active form must remain open for automatic sending. Drafts expire after 24 hours and allow 64 KiB of attachments in total.
- Receiving staff — Confirm the saved referral, result document, discharge, feedback and destination where relevant. Interrupt the feedback response. Reconcile before retrying and confirm only one outcome appears.
- PHC lead — Confirm the returned plan. Record an unsuccessful attempt and a later completed encounter. Check next action, timestamps, duplicate prevention and attribution. Match the paper ID with the digital record. Check a monochrome A4 photocopy for missing lines.
- Programme lead — Agree on the pilot facilities, paper fallback, who responds to delayed referrals and the review date. Track creation to acknowledgement, arrival to assessment and discharge to PHC contact. Count attempts separately. Pause rollout on misrouted records, duplicate referrals, inaccessible results or failed recovery.
