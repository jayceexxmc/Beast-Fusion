begin;
-- Do NOT delete preloaded openings, cards, inventory, or level entitlements.
-- The original consumers still drain those saved results exactly once.
create or replace function public.bf_preload_next_purchased_crate(p_preferred_crate text default null)
returns jsonb language sql security definer set search_path=public,pg_temp as $$
 select '{"prepared":false,"disabled":true,"has_more":false}'::jsonb
$$;
create or replace function public.bf_preload_next_unpurchased_crate()
returns jsonb language sql security definer set search_path=public,pg_temp as $$
 select '{"prepared":false,"disabled":true,"granted":false,"has_more":false}'::jsonb
$$;
create or replace function public.bf_preload_recent_purchased_crates(p_max_items integer default 1)
returns jsonb language sql security definer set search_path=public,pg_temp as $$
 select '{"attempted":0,"prepared":0,"escrowed":0,"disabled":true,"has_more":false}'::jsonb
$$;
create or replace function public.bf_preload_recent_care_level_rewards(p_max_users integer default 5)
returns jsonb language sql security definer set search_path=public,pg_temp as $$
 select '{"attempted":0,"preloaded":0,"disabled":true,"has_more":false}'::jsonb
$$;
create or replace function public.bf_record_crate_preload_activity()
returns jsonb language sql security definer set search_path=public,pg_temp as $$
 select '{"recorded":false,"disabled":true}'::jsonb
$$;
create or replace function public.bf_record_care_level_preload_activity()
returns jsonb language sql security definer set search_path=public,pg_temp as $$
 select '{"recorded":false,"disabled":true}'::jsonb
$$;
notify pgrst,'reload schema';
commit;
