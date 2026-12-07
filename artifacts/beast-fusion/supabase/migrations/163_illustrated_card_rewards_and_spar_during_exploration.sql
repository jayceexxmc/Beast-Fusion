begin;

-- Catalog-card rewards must always have published, shared artwork. This is
-- deliberately independent of the optional art-only Bestiary/catalog setting.
create function public.bf_illustrated_reward_pool(p_user uuid)
returns setof public.bf_animal_catalog
language sql stable security definer set search_path=public,pg_temp as $$
 select a.*
 from public.bf_animal_catalog a
 join public.bf_shared_defaults art
  on art.identity='animal:'||a.id::text and nullif(trim(art.image_path),'') is not null
 where p_user is not null
  and (
   not exists(select 1 from public.cards owned where owned.owner_id=p_user and owned.source_catalog_id=a.id)
   or exists(select 1 from public.cards owned
     where owned.owner_id=p_user and owned.source_catalog_id=a.id and owned.copies<99)
  )
$$;
revoke all on function public.bf_illustrated_reward_pool(uuid) from public,anon,authenticated;

-- The 5% completion card pool now enforces the artwork rule even when the
-- admin has disabled the catalog's general art-only presentation setting.
create or replace function public.bf_completion_animal_pool(p_user uuid)
returns setof public.bf_crate_animal_pool
language sql stable security definer set search_path=public,pg_temp as $$
 select illustrated.*
 from public.bf_illustrated_reward_pool(p_user) illustrated
$$;
revoke all on function public.bf_completion_animal_pool(uuid) from public,anon,authenticated;

-- Care level card outcomes use the same illustrated, available pool. If every
-- eligible illustrated card is exhausted, convert the outcome to 250 coins
-- instead of blocking the level claim or granting artless content.
create or replace function public.bf_care_level_odds() returns jsonb
language sql immutable set search_path=public,pg_temp as $$
 select jsonb_build_array(
  jsonb_build_object('kind','fusion_cell','chance',25,'amount',1),
  jsonb_build_object('kind','crate','chance',18.75,'amount',1),
  jsonb_build_object('kind','account_xp','chance',18.75,'amount',250),
  jsonb_build_object('kind','coins','chance',18.75,'amount',250),
  jsonb_build_object('kind','card','chance',18.75,'amount',1,
   'fallback','If no illustrated card is eligible, this outcome becomes 250 coins.'));
$$;

create or replace function public.bf_care_level_loot(p_user uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare roll integer:=public.bf_random_int(400);key text;cfg jsonb;result jsonb;
 t public.bf_animal_catalog;c public.cards;before_level integer;after_level integer;
begin
 if p_user is distinct from auth.uid() or p_request is null then raise exception 'Invalid level reward';end if;
 if roll<100 then
  update public.bf_care_wallets set fusion_cells=fusion_cells+1 where user_id=p_user;
  return jsonb_build_object('kind','fusion_cell','cells',1,'message','Level up! You earned 1 Fusion Cell.');
 elsif roll<175 then
  select x.key into key from public.bf_crate_types x
   where (public.bf_crate_config(x.key)->>'available')::boolean order by gen_random_uuid() limit 1;
  if key is null then raise exception 'No crate types are available';end if;
  cfg:=public.bf_crate_config(key);
  perform public.bf_credit_coins(p_user,'care:crate:'||p_request,'care',(cfg->>'cost')::integer,
   jsonb_build_object('free_crate',key,'request_id',p_request));
  result:=public.bf_buy_crates(md5('care:level:crate:'||p_user||':'||p_request)::uuid,1,key);
  update public.bf_crate_openings set reward_source='care_level' where id=(result->'opening'->>'id')::uuid;
  select to_jsonb(o) into cfg from public.bf_crate_openings o where id=(result->'opening'->>'id')::uuid;
  update public.bf_crate_batches set openings=jsonb_build_array(cfg)
   where user_id=p_user and request_id=md5('care:level:crate:'||p_user||':'||p_request)::uuid;
  return jsonb_build_object('kind','crate','crate_key',key,'opening',result->'opening',
   'message','Level up! You earned a free '||(public.bf_crate_config(key)->>'name')||'.')||jsonb_build_object('opening',cfg);
 elsif roll<250 then
  select level into before_level from public.profiles where id=p_user for update;
  perform set_config('bf.reward_match_id','',true);perform set_config('bf.reward_room_id','',true);
  update public.profiles set total_xp=total_xp+250,level=public.level_for_xp(total_xp+250)
   where id=p_user returning level into after_level;
  return jsonb_build_object('kind','account_xp','account_xp',250,'level_before',before_level,
   'level_after',after_level,'message','Level up! You earned 250 account XP.');
 elsif roll<325 then
  perform public.bf_credit_coins(p_user,'care:level:'||p_request,'care',250,jsonb_build_object('request_id',p_request));
  return jsonb_build_object('kind','coins','coins',250,'message','Level up! You earned 250 coins.');
 else
  select * into t from public.bf_illustrated_reward_pool(p_user) order by gen_random_uuid() limit 1;
  if t.id is null then
   perform public.bf_credit_coins(p_user,'care:level:'||p_request,'care',250,
    jsonb_build_object('request_id',p_request,'fallback','no_illustrated_card_available'));
   return jsonb_build_object('kind','coins','coins',250,
    'message','No illustrated card was available, so you earned 250 coins instead.');
  end if;
  select * into c from public.cards where owner_id=p_user and source_catalog_id=t.id for update;
  if c.id is null then
   insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
    values(p_user,t.name,t.element,t.power,'Animal',t.rarity,t.id,t.species,t.art_seed,'Earned through a Care Den level-up.')
    returning * into c;
  else update public.cards set copies=copies+1 where id=c.id returning * into c;
  end if;
  return jsonb_build_object('kind','card','card',to_jsonb(c)||jsonb_build_object(
   'shared_name',t.name,
   'shared_image_path',(select art.image_path from public.bf_shared_defaults art
     where art.identity='animal:'||t.id::text)),
   'message','Level up! You found '||t.name||'.');
 end if;
end $$;
revoke all on function public.bf_care_level_loot(uuid,uuid) from public,anon,authenticated;

-- The existing completion roll remains exactly 5%; only its eligible pool
-- changes. Keep the existing odds response and append the artwork condition.
alter function public.bf_reward_odds() rename to bf_reward_odds_before_illustrated_rewards;
create function public.bf_reward_odds() returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare r jsonb;n integer;rarities jsonb;
begin
 r:=public.bf_reward_odds_before_illustrated_rewards();
 select count(*) into n from public.bf_completion_animal_pool(auth.uid());
 select coalesce(jsonb_agg(jsonb_build_object(
   'rarity',q.rarity,'count',q.amount,
   'conditional_percentage',100.0*q.amount/nullif(n,0),
   'marginal_percentage',5.0*q.amount/nullif(n,0)) order by q.rarity),'[]'::jsonb)
 into rarities
 from(select rarity,count(*) amount from public.bf_completion_animal_pool(auth.uid()) group by rarity) q;
 r:=jsonb_set(r,'{completion_card,eligible_cards}',to_jsonb(n),true);
 r:=jsonb_set(r,'{completion_card,per_card_conditional_percentage}',to_jsonb(coalesce(100.0/nullif(n,0),0)),true);
 r:=jsonb_set(r,'{completion_card,per_card_marginal_percentage}',to_jsonb(coalesce(5.0/nullif(n,0),0)),true);
 r:=jsonb_set(r,'{completion_card,rarities}',rarities,true);
 r:=jsonb_set(r,'{completion_card,note}',to_jsonb(
   coalesce(r#>>'{completion_card,note}','')||
   ' Card rewards only use animals with published shared artwork, regardless of the catalog display setting.'),true);
 return r;
end $$;
revoke all on function public.bf_reward_odds() from public,anon;
grant execute on function public.bf_reward_odds() to authenticated;

-- Exploring does not prevent the active companion from sparring. Preserve the
-- existing server-side one-minute cooldown and serialized XP updates.
do $patch$
declare body text;pattern text;occurrences integer;
begin
 body:=pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);
 pattern:=$regex$if\s+a\.exploration\s+is\s+not\s+null\s+then\s+raise\s+exception\s+'Your companion is exploring';\s*end\s+if;$regex$;
 select count(*) into occurrences from regexp_matches(body,pattern,'gi');
 if occurrences>1 then raise exception 'Multiple Care Den spar exploration guards found';end if;
 if occurrences=1 then body:=regexp_replace(body,pattern,'','gi');end if;
 execute body;
end $patch$;

revoke all on function public.bf_care_level_odds() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
