begin;
set local lock_timeout='5s';

create or replace function public.bf_admin_community_goal_reward_options(
  p_kind text,
  p_search text default '',
  p_page integer default 0
) returns jsonb
language plpgsql
stable
security definer
set search_path=public,pg_temp
as $$
declare
  pattern text;
  result jsonb;
  total bigint;
begin
  if not public.bf_is_admin() then
    raise exception 'Administrator access required';
  end if;
  if p_kind is null or p_kind not in ('card','variant')
     or p_page is null or p_page < 0 or p_page > 100000
     or length(coalesce(p_search,'')) > 100 then
    raise exception 'Invalid community goal reward filter';
  end if;
  pattern := '%' || replace(replace(coalesce(p_search,''),'%',''),'_','') || '%';

  if p_kind='card' then
    with filtered as (
      select a.id::text id,
             coalesce(s.name,a.name) name,
             coalesce(s.rarity,a.rarity) rarity,
             coalesce(s.power,a.power) power
      from public.bf_animal_catalog a
      left join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
      where coalesce(s.exclusive,false)
        and not coalesce(s.retired,false)
        and coalesce(s.name,a.name) ilike pattern
    ), page as (
      select * from filtered
      order by name,id
      limit 40 offset p_page*40
    )
    select
      (select count(*) from filtered),
      coalesce(
        (select jsonb_agg(to_jsonb(page) order by page.name,page.id) from page),
        '[]'::jsonb
      )
    into total,result;
  else
    with filtered as (
      select v.id,v.label
      from public.bf_card_variants v
      where v.active
        and v.exclusive
        and not v.ranked_prize
        and v.raid_event_id is null
        and v.room_raid_template_id is null
        and (v.parent_identity is null or not public.bf_catalog_retired(v.parent_identity))
        and (
          v.label ilike pattern
          or coalesce(public.bf_variant_parent(v.parent_identity),'') ilike pattern
        )
    ), page as (
      select * from filtered
      order by label,id
      limit 40 offset p_page*40
    )
    select
      (select count(*) from filtered),
      coalesce(
        (select jsonb_agg(public.bf_variant_info(page.id) order by page.label,page.id) from page),
        '[]'::jsonb
      )
    into total,result;
  end if;

  return jsonb_build_object('entries',coalesce(result,'[]'::jsonb),'total',total);
end
$$;

revoke all on function public.bf_admin_community_goal_reward_options(text,text,integer) from public,anon,authenticated;
grant execute on function public.bf_admin_community_goal_reward_options(text,text,integer) to authenticated;

notify pgrst,'reload schema';
commit;
