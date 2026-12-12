-- Review-only candidate. Do not execute before release approval.
BEGIN;
SET LOCAL lock_timeout = '5s';
REVOKE TRUNCATE, TRIGGER ON TABLE
  public.audit_log,
  public.counter_referrals,
  public.diagnosis_categories,
  public.facilities,
  public.feedback,
  public.profiles,
  public.referral_drafts,
  public.referral_notifications,
  public.referral_print_events,
  public.referral_updates,
  public.referrals,
  public.users
FROM authenticated;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['public.audit_log','public.counter_referrals','public.diagnosis_categories','public.facilities','public.feedback','public.profiles','public.referral_drafts','public.referral_notifications','public.referral_print_events','public.referral_updates','public.referrals','public.users'] LOOP
    IF has_table_privilege('authenticated',t,'TRUNCATE') OR has_table_privilege('authenticated',t,'TRIGGER') THEN
      RAISE EXCEPTION 'Effective excessive privilege remains on %',t;
    END IF;
  END LOOP;
END $$;
COMMIT;
