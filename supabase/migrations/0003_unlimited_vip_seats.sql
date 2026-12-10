-- Allow unlimited VIP Lifetime seats by removing the 2-seat cap trigger
DROP TRIGGER IF EXISTS trg_enforce_max_two_vip_seats ON public.barbers;
DROP FUNCTION IF EXISTS public.enforce_max_two_vip_seats();
