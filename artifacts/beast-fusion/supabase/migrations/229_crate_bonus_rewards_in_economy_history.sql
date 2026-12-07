begin;

create or replace function public.bf_economy_state_before_trading()
returns jsonb
language plpgsql
security definer
set search_path to 'public','pg_temp'
as $function$
declare result jsonb;items jsonb;
begin
 result:=public.bf_economy_state_base();
 result:=result||jsonb_build_object('battle_streak',(select jsonb_build_object('current',coalesce(s.current_streak,0),'next_bonus',(coalesce(s.current_streak,0)+1)*5)
  from (select auth.uid() uid) u left join public.bf_arena_streaks s on s.user_id=u.uid));
 select coalesce(jsonb_agg(e||jsonb_build_object('fusion_cells',o.fusion_cells,'food',o.food,'crate_key',o.crate_key,
  'crate_name',o.crate_name,'crate_image_path',o.crate_image_path,'bonus_coins',o.bonus_coins,
  'bonus_copy_card_id',o.bonus_copy_card_id,'variant',o.variant,'reward_source',o.reward_source,
  'bonus_rewards',o.bonus_rewards)),'[]') into items
  from jsonb_array_elements(result->'openings') e join public.bf_crate_openings o on o.id=(e->>'id')::uuid;
 return result||jsonb_build_object(
  'crates',(select jsonb_agg(public.bf_crate_config(key) order by (key='mythic_plus'),name,key) from public.bf_crate_types),
  'openings',items,
  'fusion_cells',coalesce((select fusion_cells from public.bf_care_wallets where user_id=auth.uid()),0),
  'crate',public.bf_crate_config('wild'));
end
$function$;

select pg_notify('pgrst','reload schema');
commit;
