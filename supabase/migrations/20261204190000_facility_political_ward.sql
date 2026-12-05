-- Existing facilities retain their identifiers and geographic assignments.
ALTER TABLE public.facilities ADD COLUMN IF NOT EXISTS ward text;
