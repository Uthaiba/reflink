-- Review-only candidate; preserve existing RPC signatures and grants.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE OR REPLACE FUNCTION public.log_referral_read(p_referral_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT private.has_current_clinical_session() OR NOT EXISTS (
    SELECT 1 FROM public.referrals r WHERE r.id=p_referral_id AND (
      public.is_administrator() OR r.referring_user_id=auth.uid() OR
      r.receiving_facility_id=(SELECT p.facility_id FROM public.profiles p WHERE p.id=auth.uid())
    )
  ) THEN RAISE EXCEPTION 'Not authorized to audit this referral read.'; END IF;
  INSERT INTO public.audit_log(actor_user_id,action,table_name,record_id,client_ip)
  VALUES(auth.uid(),'READ','referrals',p_referral_id,NULL);
END;
$$;
CREATE OR REPLACE FUNCTION public.log_referral_print(p_referral_id uuid,p_copy_label text DEFAULT 'REFERRAL COPY')
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE next_number integer;
BEGIN
  IF NOT private.has_current_clinical_session() THEN RAISE EXCEPTION 'Not authorized to print this referral.'; END IF;
  PERFORM 1 FROM public.referrals r WHERE r.id=p_referral_id AND (
    public.is_administrator() OR r.referring_user_id=auth.uid() OR
    r.receiving_facility_id=(SELECT p.facility_id FROM public.profiles p WHERE p.id=auth.uid())
  ) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not authorized to print this referral.'; END IF;
  SELECT coalesce(max(print_number),0)+1 INTO next_number FROM public.referral_print_events WHERE referral_id=p_referral_id;
  INSERT INTO public.referral_print_events(referral_id,printed_by,copy_label,print_number)
  VALUES(p_referral_id,auth.uid(),coalesce(nullif(trim(p_copy_label),''),'REFERRAL COPY'),next_number);
  RETURN next_number;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.log_referral_read(uuid), public.log_referral_print(uuid,text) FROM PUBLIC, anon;
COMMIT;
-- Before release: verify all print writers serialize, existing grants, session
-- behavior for administrators, transaction isolation and duplicate history.
-- Existing participant semantics intentionally retained pending clinical approval.
