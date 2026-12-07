begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create or replace function public.bf_trophy_memory_access()
returns jsonb
language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  spotlight_info jsonb;
  spotlight_machine_id uuid;
begin
  if uid is null then raise exception 'Sign in to view the Trophy Machine';end if;
  spotlight_info:=public.bf_trophy_ensure_daily_spotlight();
  if spotlight_info#>>'{trophy,id}' is not null then
    select machine_id into spotlight_machine_id
      from public.bf_trophy_catalog where id=(spotlight_info#>>'{trophy,id}')::uuid;
    if spotlight_machine_id is not null then
      spotlight_info:=jsonb_set(spotlight_info,'{trophy,machine_id}',to_jsonb(spotlight_machine_id),true);
    end if;
  end if;
  return jsonb_build_object(
    'revision',(select revision from public.bf_catalog_memory_revision where singleton and ready),
    'balance',coalesce((select balance from public.bf_wallets where user_id=uid),0),
    'medals_balance',coalesce((select balance from public.bf_care_decathlon_medals where user_id=uid),0),
    'gems_balance',coalesce((select balance from public.bf_trophy_wars_gems where user_id=uid),0),
    'owned',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',p.trophy_id,'quantity',p.quantity,'invaluable_quantity',p.invaluable_quantity,
      'monochrome_quantity',p.monochrome_quantity) order by p.trophy_id),'[]'::jsonb)
      from public.bf_player_trophies p where p.user_id=uid and p.quantity>0),
    'favorite_ids',(select coalesce(jsonb_agg(trophy_id order by slot),'[]'::jsonb)
      from public.bf_trophy_favorites where user_id=uid),
    'spotlight_enabled',coalesce((select p.spotlight_enabled from public.bf_trophy_preferences p where p.user_id=uid),true),
    'spotlight',spotlight_info,
    'free_spins',(select coalesce(jsonb_agg(jsonb_build_object(
       'machine_id',r.machine_id,'ready_at',r.claimed_at+interval '12 hours') order by r.machine_id),'[]'::jsonb)
      from(select machine_id,max(claimed_at) claimed_at from public.bf_trophy_free_rolls
        where user_id=uid group by machine_id)r)
  );
end $$;
revoke all on function public.bf_trophy_memory_access() from public,anon;
grant execute on function public.bf_trophy_memory_access() to authenticated,service_role;

commit;
