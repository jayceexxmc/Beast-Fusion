BEGIN;

ALTER TABLE public.bf_care_active
  ADD CONSTRAINT bf_care_active_pet_slot_count_max
  CHECK (pet_slot_count <= 6) NOT VALID;

ALTER TABLE public.bf_care_active
  VALIDATE CONSTRAINT bf_care_active_pet_slot_count_max;

COMMENT ON CONSTRAINT bf_care_active_pet_slot_count_max
  ON public.bf_care_active
  IS 'Care Den accounts can unlock at most six pet slots.';

COMMIT;
