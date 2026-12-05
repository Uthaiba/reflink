# REFLINK release evidence, 30 November 2026

Candidate `c722348b327f4253fa507cf9ae90f47f0ee798b7`. The [frontend workflow](https://github.com/Uthaiba/reflink/actions/runs/46483928019) and [synthetic PostgreSQL workflow](https://github.com/Uthaiba/reflink/actions/runs/46483928059) completed successfully.

| Area | Evidence on this candidate | Outstanding for clinical release |
| --- | --- | --- |
| Database and recovery | Disposable PostgreSQL transaction and authorization tests passed. Earlier isolated restore evidence is linked in REQUESTED_RELEASE_WORK_STATUS.md. | Approved synthetic hosted backup, isolated restore including Auth and file contents, recovery timing and release rollback rehearsal. |
| Staff access | Chromium exercised role-specific synthetic views and sign-out navigation. | Complete hosted administrator and unrelated-facility checks using authenticated staging accounts. |
| Referral workflow | Chromium asserted exactly one timeline in both PHC and receiving views. Independent addendum review passed. | Exercise hospital decline and referring-PHC reassignment, reconcile escalation and user-visible audit history, verify notification delivery. |
| Documents and offline | After an interrupted attachment operation the browser reopened the referral, retried, counted one registration and compared downloaded bytes. Offline PHC draft print checked a decoded official logo and an embedded image in the PDF. | Hosted storage and referral-creation retry reconciliation, approved retention period and handling rules. |
| Interface and reporting | Chromium exercised chart layouts at 320, 375 and 1280 pixels, keyboard report selection and export, and the follow-up form. Known synthetic fixtures reconciled continuity chart, table, CSV and review draft. PostgreSQL verified independent milestones and disclosure behavior. | Physical-device and assistive-technology acceptance across remaining main screens. Reconciliation of the full hosted report catalogue. |
| Release and sign-off | Preview available for synthetic testing. | Dated clinical acceptance, designated operational owners, verified alert route and release decision following recovery validation. |

[Download synthetic print evidence](https://github.com/Uthaiba/reflink/actions/runs/46483928019/artifacts/15407668901). GitHub lists expiry on 7 December 2026. Browser tests use synthetic fixtures. Hosted tests and operational approvals require separate evidence.

## Referral creation retry on hosted synthetic staging

On 30 November 2026, two insert attempts used distinct referral numbers and the same offline submission UUID on reflink-synthetic-staging. PostgreSQL accepted the first and rejected the second through referrals_offline_client_id_uidx. Exactly one row matched the key before rollback. A separate query confirmed zero remaining drill referrals after rollback. The first rehearsal used an invalid initial status and stopped at the status constraint. The successful run used the PHC form’s initial status, sent.

All ten encrypted draft and submission tests passed locally, including simulated loss of the insert response. The hosted exercise used SQL. A signed-in PHC browser test with a deliberately lost hosted response remains open.
