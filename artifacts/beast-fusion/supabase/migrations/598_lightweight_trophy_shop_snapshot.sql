begin;
set local lock_timeout = '5s';

create index if not exists bf_trophy_catalog_shop_machine_created_idx
  on public.bf_trophy_catalog(machine_id, created_at desc, id desc)
  where active and is_public;

create or replace function public.bf_trophy_shop_snapshot()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  spotlight_info jsonb;
  spotlight_machine_id uuid;
begin
  if uid is null then
    raise exception 'Sign in to view the Trophy Machine';
  end if;

  spotlight_info := public.bf_trophy_ensure_daily_spotlight();
  if spotlight_info#>>'{trophy,id}' is not null then
    select machine_id into spotlight_machine_id
    from public.bf_trophy_catalog
    where id = (spotlight_info#>>'{trophy,id}')::uuid;

    if spotlight_machine_id is not null then
      spotlight_info := jsonb_set(
        spotlight_info,
        '{trophy,machine_id}',
        to_jsonb(spotlight_machine_id),
        true
      );
    end if;
  end if;

  return jsonb_build_object(
    'balance', coalesce((select balance from public.bf_wallets where user_id=uid), 0),
    'machines', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id',m.id,'name',m.name,'roll_cost',m.roll_cost,'image_path',m.image_path,
        'active',m.active,'sort_order',m.sort_order,'created_at',m.created_at,
        'free_spin_ready_at',(
          select max(r.claimed_at) + interval '12 hours'
          from public.bf_trophy_free_rolls r
          where r.user_id=uid and r.machine_id=m.id
        )
      ) order by m.sort_order,m.created_at,m.id), '[]'::jsonb)
      from public.bf_trophy_machines m
    ),
    'catalog_counts', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'machine_id',m.id,
        'available_count',counts.available_count,
        'standard_collected_count',counts.standard_collected_count
      ) order by m.sort_order,m.created_at,m.id), '[]'::jsonb)
      from public.bf_trophy_machines m
      cross join lateral (
        select
          count(*)::integer as available_count,
          count(*) filter (
            where greatest(
              coalesce(p.quantity,0)
                - coalesce(p.invaluable_quantity,0)
                - coalesce(p.monochrome_quantity,0),
              0
            ) > 0
          )::integer as standard_collected_count
        from public.bf_trophy_catalog t
        left join public.bf_player_trophies p
          on p.user_id=uid and p.trophy_id=t.id
        where t.machine_id=m.id
          and t.active
          and (t.is_public or t.owner_id=uid)
          and t.is_public is distinct from false
      ) counts
    ),
    'spotlight_enabled', coalesce((
      select p.spotlight_enabled
      from public.bf_trophy_preferences p
      where p.user_id=uid
    ), true),
    'spotlight', spotlight_info
  );
end;
$function$;

create or replace function public.bf_trophy_machine_prize_page(
  p_machine_id uuid,
  p_page integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  page_index bigint := greatest(coalesce(p_page,0)::bigint,0);
  page_size constant integer := 9;
  total_count integer;
  page_items jsonb;
begin
  if uid is null then
    raise exception 'Sign in to view Trophy Machine prizes';
  end if;
  if p_machine_id is null or not exists (
    select 1 from public.bf_trophy_machines m
    where m.id=p_machine_id and m.active
  ) then
    raise exception 'This Trophy Machine is not available';
  end if;

  select count(*)::integer into total_count
  from public.bf_trophy_catalog t
  where t.machine_id=p_machine_id
    and t.active
    and (t.is_public or t.owner_id=uid)
    and t.is_public is distinct from false;

  select coalesce(jsonb_agg(
    page_rows.item order by page_rows.created_at desc,page_rows.id desc
  ), '[]'::jsonb)
  into page_items
  from (
    select
      t.id,
      t.created_at,
      jsonb_build_object(
        'id',t.id,
        'name',t.name,
        'image_path',t.image_path,
        'active',t.active,
        'created_at',t.created_at,
        'is_public',t.is_public,
        'owner_id',t.owner_id,
        'machine_id',t.machine_id,
        'quantity',coalesce(p.quantity,0),
        'invaluable_quantity',coalesce(p.invaluable_quantity,0),
        'monochrome_quantity',coalesce(p.monochrome_quantity,0)
      ) as item
    from public.bf_trophy_catalog t
    left join public.bf_player_trophies p
      on p.user_id=uid and p.trophy_id=t.id
    where t.machine_id=p_machine_id
      and t.active
      and (t.is_public or t.owner_id=uid)
      and t.is_public is distinct from false
    order by t.created_at desc,t.id desc
    limit page_size
    offset page_index * page_size
  ) page_rows;

  return jsonb_build_object(
    'machine_id',p_machine_id,
    'page',page_index,
    'page_size',page_size,
    'total_count',total_count,
    'page_count',greatest(1,ceil(total_count::numeric/page_size)::integer),
    'items',page_items
  );
end;
$function$;

revoke all on function public.bf_trophy_shop_snapshot() from public, anon;
revoke all on function public.bf_trophy_machine_prize_page(uuid,integer) from public, anon;
grant execute on function public.bf_trophy_shop_snapshot() to authenticated;
grant execute on function public.bf_trophy_machine_prize_page(uuid,integer) to authenticated;

notify pgrst, 'reload schema';
commit;
