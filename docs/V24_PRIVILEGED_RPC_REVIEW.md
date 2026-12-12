# V2.4 privileged RPC review

Read-only production catalog audit: 26 SECURITY DEFINER routines in public/private; none executable by anon; 20 executable by authenticated. Eight use search_path=public; remaining routines use an empty search path. Execution grants alone do not establish authorization correctness.

Reviewed bodies: is_administrator and get_facility_user_counts consult profiles using auth.uid(). log_referral_read and log_referral_print check administrator, originating user or receiving facility membership, but do not explicitly check current clinical session or receiving staff role. Reconcile with actual restrictive SELECT policy before changing these routines. Print numbering uses MAX+1 without an explicit lock, so concurrent requests may race. Inspect unique constraints and all writers before choosing a per-referral serialization strategy. Do not test against live patient records.

Next review: all callable privileged routines, schema CREATE privileges, function ownership, current session checks, storage authorization and view security. Do not blanket revoke RPC execution; legitimate clinical operations depend on it. No production changes applied.
