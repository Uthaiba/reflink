# V2.4 security and offline audit — 2026-12-12

Production read-only baseline: 67 active facilities, 8 profiles, 18 referrals (3 marked test), 6 offline identifiers, zero duplicate identifier groups. RLS enabled on 14 inspected tables. Existing UUID keys and clinical transitions are retained.

Effective authenticated TRUNCATE and TRIGGER privileges were confirmed on 12 tables. RLS does not govern TRUNCATE. This is not evidence of an exposed arbitrary SQL endpoint. The review-only candidate removes only these two privileges, preserves DML grants, and aborts if inherited privileges remain. Before applying, review dependent privileged routines and role inheritance, verify backup/recovery, and obtain release approval. Capture original grants and use a reviewed rollback if necessary. No production migration applied.

Existing service worker caches allowlisted static assets, excludes authorization headers and cross-origin requests, and avoids forced activation. Existing submission engine checks a stable client UUID before and after uncertain insert responses. Encrypted drafts are enabled unless explicitly false in current App.jsx; older runbook describes opt-in defaults. Verify deployed flags without disclosing secrets. No claim of full offline synchronization or device security.

Prefer existing native architecture until evidence establishes need for external replication. Preserve user-specific PHC authorization, current-session checks, counter-referral guards, and server-authoritative clinical transitions. Never cache clinical API responses in the service worker. No automatic replay of stale clinical updates.

Owner restriction: no new demo/synthetic records or accounts, no billable branches. Do not use live patients for destructive testing. Read-only checks and source review do not establish end-to-end clinical acceptance. Existing CI may use fixtures; review workflows before running any new clinical test. No production data changes or new clinical records authorized by this document.

Release gates: effective grants verification, backup and recovery evidence, device/privacy approval, authenticated non-mutating access verification, clinical acceptance and explicit production release decision. FHIR/HFR/DHIS2 alignment remains pending official specification and onboarding verification.
