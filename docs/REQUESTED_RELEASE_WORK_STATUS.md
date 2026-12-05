# Requested release work — current evidence

Updated 30 November 2026. REFLINK remains in controlled synthetic staging.

## Staging verification on 29 November

| Check | Evidence and scope |
| --- | --- |
| PHC submission and receipt | Staging stored one record for RF-2026-216538. The assigned receiving facility saw the referral in its active queue and acknowledged it while signed in. |
| Arrival | A database transaction accepted arrival after acknowledgement and was rolled back. The browser arrival action remains unverified for this case. |
| Offline recovery | The hosted form displayed a successful encrypted draft restore. The saved record had an online submission source. A hosted submission linked to the restored draft identifier and recorded with an offline source remains open. |
| Synthetic reporting | The test record initially had is_test=false. Its staging flag was corrected. On 30 November the synthetic staging database default for new referrals changed to is_test=true. A transaction inserted a valid referral without specifying is_test, verified true, and rolled back. This staging-only setting must stay out of the production migration chain. Explicit reporting fixtures can specify false. One pre-existing unflagged row requires classification before interpreting staging totals. |
| Release candidate | Commit e9037ff passed the [frontend workflow](https://github.com/Uthaiba/reflink/actions/runs/46180569703) and the [database workflow](https://github.com/Uthaiba/reflink/actions/runs/46180569611). Vercel built a ready preview containing the referral validation fix. |

The hosted continuity report function body matches the repository migration after whitespace normalization. It excludes flagged records and identifiers beginning with SYNTHETIC-, counts distinct referral milestones through existence checks, and uses discharge month in Africa/Lagos. The disposable database fixture expects seven hospital feedback referrals and five performed PHC follow-ups among twenty eligible episodes, with repeated encounters, contact attempts, synthetic controls and an out-of-month control. Ten additional scenarios cover suppression boundaries. This comparison verifies the hosted calculation definition; signed-in reconciliation of chart, CSV and monthly draft on a known eligible dataset remains open.

The following baseline records the broader release requirements reviewed on 21 November.

| Requested area | Actual status | Remaining requirement |
| --- | --- | --- |
| Hosted migration reconciliation | Two atomic migrations installed in synthetic staging; repository names match actual ledger; prior history retained; six structural checks pass | Full grant/index/default-privilege and managed-service reconciliation; production baseline remains separate |
| Authenticated clinical testing | Signed-in synthetic receiving and PHC handoff verified. Database role checks covered an unrelated facility, a banned account and a removed session. | Complete the remaining role matrix across protected operations, including attachments and privileged actions |
| Controlled corrections | Completed referrals support facility-authored addenda with the reason, proposed text, requester, independent reviewer and decision recorded separately from the original. Staging database checks passed for duplicate requests, self-review denial, unrelated facility denial, independent approval, decision replay and conflicting decisions. | Designate authorized reviewers, verify the signed-in review screens and approve the facility policy. Structured amendments to specific fields and downstream reporting require separate review. |
| Attachment reconciliation | Uncertain documents preserved; new atomic descriptors and legacy writer retirement installed in staging | Server-owned upload intents, authorized case-management/reconciliation UI and controlled resolution remain unimplemented |
| Workflow/design | Existing role screens, safer clinical saves, aggregate charts, connection notices, code splitting and limited Chromium/mobile checks | Explicit acceptance/rejection/escalation contracts, design-system consolidation, full accessibility and clinical workflow review |
| AI/interoperability | Traceable deterministic aggregate report drafts exist | They are not AI. Approved provider/configuration, institutional destinations, data contracts and validated FHIR/DHIS2 integration remain missing |
| Restore verification | Disposable pg_dump/pg_restore rehearsal passed with synthetic clinical row, audit, ledgers, selected grants and stub bucket metadata | Actual production backup, real Auth/files/encryption-key recovery, RPO/RTO and authorized operational restore rehearsal remain unverified |

The discharge-month report counts hospital feedback and PHC encounters independently. Synthetic PostgreSQL tests cover repeat contacts, month boundaries and disclosure thresholds. Chromium covers export suppression, interrupted report refresh, keyboard entry and sign-out navigation. Spoken screen-reader confirmation remains pending. See [clinical acceptance evidence](CLINICAL_PRODUCTION_ACCEPTANCE_GATE.md).

Production release requires the outstanding clinical and operational approvals, verified recovery and an authorized rollout.

## REFLINK v2.0 release responsibilities

The Project Lead proposed these assignments on 21 November 2026. Formal designation and approval are pending. REFLINK remains in controlled testing.

| Responsibility | Proposed owner | Evidence required for production |
| --- | --- | --- |
| Clinical sign-off | Clinical Lead or designated Medical Officer, supported by a Senior Nursing Officer from the pilot facilities | Dated clinical acceptance for the release candidate |
| Attachment retention | Data Protection Officer or Health Information Management Lead, in consultation with the Clinical Lead | Approved retention period and handling rules for linked and unlinked files |
| Production monitoring | Technical Lead or System Administrator | Accepted monitoring responsibilities and verified alert route |
| Backup and disaster recovery | Database Administrator or Supabase Technical Lead | Recovery rehearsal with a representative backup, including Auth, private files and keys, with recorded recovery time and recovery point |
| Production rollback | Technical Lead or Release Manager, authorized by the Project Lead | Tested rollback procedure and recorded authorization |
| Overall accountability | REFLINK Founder or Project Lead | Written release decision after evidence review |

The attachment retention period is undecided. The isolated PostgreSQL restore verified facility assignments and ordered referral history in [database run 44891542365](https://github.com/Uthaiba/reflink/actions/runs/44891542365). Hosted recovery and production deployment remain pending.
