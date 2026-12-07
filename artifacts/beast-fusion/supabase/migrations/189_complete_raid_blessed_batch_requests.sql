begin;
set local lock_timeout='5s';

-- The old storage-level ceiling also rejected large raid rewards. Activity
-- functions still enforce their own accrual limits; storage accepts banked XP.
alter table public.bf_companions drop constraint bf_companions_check;
alter table public.bf_companions add constraint bf_companions_check check(xp>=0);

do $carry$
declare definition text; old text;
begin
  definition:=pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);
  old:='set level=level+1,xp=0,last_tick=clock_timestamp() where card_id=p.card_id;';
  if (length(definition)-length(replace(definition,old,'')))/length(old)<>1 then
    raise exception 'Expected one manual pet level-up XP reset';
  end if;
  execute replace(definition,old,
    'set level=level+1,xp=xp-public.bf_care_xp_needed(level),last_tick=clock_timestamp() where card_id=p.card_id;');
end $carry$;

-- Keep the current entitlement, ownership and exactly-once claim implementation.
-- Only raid XP is uncapped; ordinary Care Den activities retain their own rules.
do $patch$
declare definition text; old text; replacement text; matches integer;
begin
  definition:=pg_get_functiondef('public.bf_room_raid_claim_reward(uuid,uuid)'::regprocedure);
  old:='xp=least(greatest(xp,public.bf_care_xp_needed(level)),xp+(reward->>''pet_xp'')::integer)';
  replacement:='xp=xp+(reward->>''pet_xp'')::integer';
  matches:=(length(definition)-length(replace(definition,old,'')))/length(old);
  if matches<>1 then raise exception 'Expected one raid Pet XP cap, found %',matches; end if;
  execute replace(definition,old,replacement);
end $patch$;

create or replace function public.bf_bible_open_crate(p_user uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.bf_bible_progress; r jsonb; c public.cards;
begin
  if p_user is null or p_request is null then raise exception 'Sign in to open your crate'; end if;
  perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
  select * into s from public.bf_bible_progress where user_id=p_user for update;
  select receipt into r from public.bf_blessed_openings where user_id=p_user and request_id=p_request;
  -- Historical single-reward receipts remain historical; retries never grant extras.
  if r is not null then return r; end if;
  if s.user_id is null or s.sealed_crates<1 then
    raise exception 'Earn a Blessed Crate by claiming six reading rewards';
  end if;

  c:=public.bf_blessed_fusion(p_user,p_request);
  if c.id is null then
    update public.bf_bible_progress set pending_outcome=0 where user_id=p_user;
    return jsonb_build_object(
      'request_id',p_request,'outcome','unavailable','sealed_crates',s.sealed_crates,
      'message','No undiscovered three-Mythic recipe is available right now. Your unopened crate and all three rewards are reserved; retry after more eligible Mythic animals or recipes are added.'
    );
  end if;
  perform public.bf_credit_coins(p_user,'blessed-crate:'||p_request,'bible',3000,'{"reward":"blessed_crate"}');
  insert into public.bf_ranked_inventory(user_id) values(p_user) on conflict do nothing;
  update public.bf_ranked_inventory set variant_tokens=variant_tokens+10 where user_id=p_user;
  update public.bf_bible_progress set sealed_crates=sealed_crates-1,pending_outcome=null
    where user_id=p_user returning * into s;
  r:=jsonb_build_object('request_id',p_request,'outcome','all_rewards',
    'card',to_jsonb(c),'coins',3000,'variant_tokens',10,'sealed_crates',s.sealed_crates);
  insert into public.bf_blessed_openings(user_id,request_id,receipt) values(p_user,p_request,r);
  return r;
end $$;
revoke all on function public.bf_bible_open_crate(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_bible_open_crate(uuid,uuid) to service_role;

-- One bounded query, only on an admin's explicit batch search. Sample the entire
-- matching catalog, not merely the alphabetical page already loaded in the UI.
create function public.bf_admin_commons_art_random_batch(
  p_search text default '', p_limit integer default 10, p_exclude text[] default '{}'
) returns jsonb language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare result jsonb; total bigint; pattern text;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  if p_limit is null or p_limit<1 or p_limit>20 or p_exclude is null
    or cardinality(p_exclude)>10000 or array_position(p_exclude,null) is not null
    or length(coalesce(p_search,''))>100 then
    raise exception 'Invalid art batch filter';
  end if;
  pattern:='%'||replace(replace(coalesce(p_search,''),'%',''),'_','')||'%';
  with all_entries as (
    select a.id::text id,'animal:'||a.id::text identity,
      coalesce(s.name,a.name) name,a.species,a.scientific_name,a.element,
      coalesce(s.rarity,a.rarity) rarity,coalesce(s.power,a.power) power,
      s.image_path shared_image_path,
      case when src.identity is null then null else jsonb_build_object(
        'source_provider',src.source_provider,'file_title',src.file_title,'artist',src.artist,
        'license_name',src.license_name,'license_url',src.license_url,
        'source_page_url',src.source_page_url,'source_image_url',src.source_image_url,
        'imported_at',src.imported_at
      ) end attribution
    from public.bf_animal_catalog a
    left join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
    left join public.bf_commons_art_attributions src on src.identity='animal:'||a.id::text
    where not coalesce(s.retired,false) and nullif(s.image_path,'') is null
      and not ('animal:'||a.id::text=any(p_exclude))
      and (p_search='animal:'||a.id::text or coalesce(s.name,a.name) ilike pattern
        or a.species ilike pattern or coalesce(a.scientific_name,'') ilike pattern)
  ), batch_entries as (
    select * from all_entries order by random() limit p_limit
  )
  select (select count(*) from all_entries),
    coalesce((select jsonb_agg(to_jsonb(batch_entries)) from batch_entries),'[]'::jsonb)
    into total,result;
  return jsonb_build_object('entries',result,'total',total);
end $$;
revoke all on function public.bf_admin_commons_art_random_batch(text,integer,text[]) from public,anon;
grant execute on function public.bf_admin_commons_art_random_batch(text,integer,text[]) to authenticated;
notify pgrst,'reload schema';
commit;
