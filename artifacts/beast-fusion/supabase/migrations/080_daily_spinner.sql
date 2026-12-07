begin;

-- The wheel's result and six-hour cooldown are both decided in one transaction.
-- A request ID makes retries return the original receipt rather than another prize.
create table public.bf_daily_spinner_claims (
 user_id uuid not null references public.profiles(id) on delete cascade,
 request_id uuid not null,
 claimed_at timestamptz not null,
 reward_category text not null check(reward_category in('common','rare','epic','legendary','mythic','variant')),
 receipt jsonb not null,
 primary key(user_id,request_id)
);
create index bf_daily_spinner_recent_claim
 on public.bf_daily_spinner_claims(user_id,claimed_at desc);
alter table public.bf_daily_spinner_claims enable row level security;
revoke all on public.bf_daily_spinner_claims from public,anon,authenticated;

create function public.bf_daily_spinner_state() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
 uid uuid:=auth.uid();
 server_now timestamptz:=clock_timestamp();
 last_at timestamptz;
 last_receipt jsonb;
 common_count integer:=0;
 rare_count integer:=0;
 epic_count integer:=0;
 legendary_count integer:=0;
 mythic_count integer:=0;
 missing text[];
 next_at timestamptz;
 can_claim boolean;
begin
 if uid is null then raise exception 'Sign in to view the daily spinner';end if;

 select count(*) filter(where a.rarity='common'),
  count(*) filter(where a.rarity='rare'),
  count(*) filter(where a.rarity='epic'),
  count(*) filter(where a.rarity='legendary'),
  count(*) filter(where a.rarity='mythical')
 into common_count,rare_count,epic_count,legendary_count,mythic_count
 from public.bf_completion_animal_pool(uid) a;

 select array_agg(pool.label order by pool.position) into missing
 from (values
  (1,'Common',common_count),(2,'Rare',rare_count),(3,'Epic',epic_count),
  (4,'Legendary',legendary_count),(5,'Mythic',mythic_count)
 ) pool(position,label,amount)
 where pool.amount=0;

 select claimed_at,receipt into last_at,last_receipt
 from public.bf_daily_spinner_claims
 where user_id=uid order by claimed_at desc limit 1;
 next_at:=case when last_at is null then null else last_at+interval '6 hours' end;
 can_claim:=coalesce(cardinality(missing),0)=0
  and (next_at is null or next_at<=server_now);

 return jsonb_build_object(
  'server_time',server_now,
  'available',can_claim,
  'eligible',coalesce(cardinality(missing),0)=0,
  'next_at',next_at,
  'last_claim',last_receipt,
  'card_pool_counts',jsonb_build_object(
   'common',common_count,'rare',rare_count,'epic',epic_count,
   'legendary',legendary_count,'mythic',mythic_count),
  'unavailable_reason',case when coalesce(cardinality(missing),0)>0 then
   'The spinner is paused because these card pools have no eligible rewards: '||array_to_string(missing,', ')||'.'
   else null end,
  'variant_fallback','If no eligible unowned variant remains, the Variant result grants one Variant Token.'
 );
end $$;

create function public.bf_daily_spinner_claim(p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
 uid uuid:=auth.uid();
 prior jsonb;
 last_at timestamptz;
 server_now timestamptz;
 next_at timestamptz;
 roll integer;
 category text;
 selected_rarity text;
 common_count integer:=0;
 rare_count integer:=0;
 epic_count integer:=0;
 legendary_count integer:=0;
 mythic_count integer:=0;
 missing text[];
 animal record;
 owned public.cards;
 variant public.bf_card_variants;
 card_json jsonb;
 variant_json jsonb;
 reward jsonb;
 receipt jsonb;
begin
 if uid is null then raise exception 'Sign in to spin';end if;
 if p_request is null then raise exception 'A spin request ID is required';end if;

 -- Match the account economy lock used by other collection and reward grants.
 perform pg_advisory_xact_lock(hashtextextended('economy:'||uid,0));
 select claims.receipt into prior from public.bf_daily_spinner_claims claims
  where claims.user_id=uid and claims.request_id=p_request;
 if prior is not null then
  return prior||jsonb_build_object('already_applied',true);
 end if;

 select claimed_at into last_at from public.bf_daily_spinner_claims
  where user_id=uid order by claimed_at desc limit 1;
 server_now:=clock_timestamp();
 if last_at is not null and last_at+interval '6 hours'>server_now then
  raise exception 'Your next spinner claim is available at %',to_char(last_at+interval '6 hours','YYYY-MM-DD HH24:MI:SS "UTC"');
 end if;

 -- Never let a missing rarity become a reroll opportunity.
 select count(*) filter(where a.rarity='common'),
  count(*) filter(where a.rarity='rare'),
  count(*) filter(where a.rarity='epic'),
  count(*) filter(where a.rarity='legendary'),
  count(*) filter(where a.rarity='mythical')
 into common_count,rare_count,epic_count,legendary_count,mythic_count
 from public.bf_completion_animal_pool(uid) a;
 select array_agg(pool.label order by pool.position) into missing
 from (values
  (1,'Common',common_count),(2,'Rare',rare_count),(3,'Epic',epic_count),
  (4,'Legendary',legendary_count),(5,'Mythic',mythic_count)
 ) pool(position,label,amount)
 where pool.amount=0;
 if cardinality(missing)>0 then
  raise exception 'The spinner is paused because these card pools have no eligible rewards: %',array_to_string(missing,', ');
 end if;

 -- A uniform integer selects one of six equal-probability categories.
 roll:=public.bf_random_int(6);
 category:=case roll
  when 0 then 'common'
  when 1 then 'rare'
  when 2 then 'epic'
  when 3 then 'legendary'
  when 4 then 'mythic'
  else 'variant'
 end;

 if category<>'variant' then
  selected_rarity:=case category when 'mythic' then 'mythical' else category end;
  select * into animal from public.bf_completion_animal_pool(uid) a
   where a.rarity=selected_rarity order by random() limit 1;
  if not found then raise exception 'No eligible % cards remain; no spin was recorded',selected_rarity;end if;

  select * into owned from public.cards c
   where c.owner_id=uid and c.source_catalog_id=animal.id and c.rarity=selected_rarity and c.copies<99
   order by c.created_at limit 1 for update;
  if found then
   update public.cards set copies=copies+1 where id=owned.id returning * into owned;
  else
   insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
   values(uid,animal.name,animal.element,animal.power,'Animal',animal.rarity,animal.id,animal.species,animal.art_seed,
    'A card won from the six-hour Daily Spinner. Power and rarity are unchanged from the catalog.')
   returning * into owned;
  end if;

  select to_jsonb(owned)||jsonb_build_object(
    'shared_name',coalesce(shared.name,animal.name),'shared_image_path',shared.image_path)
   into card_json
   from (select 1) as one left join public.bf_shared_defaults shared
    on shared.identity='animal:'||animal.id;
  reward:=jsonb_build_object('kind','card','category',category,'rarity',selected_rarity,'card',card_json);
 else
  -- Use the same public, active, non-ranked, non-raid variant pool as other
  -- random variant rewards; each player receives an unowned variant if possible.
  select v.* into variant
  from public.bf_crate_variant_pool pool
  join public.bf_card_variants v on v.id=pool.id
  where not exists(select 1 from public.bf_variant_ownership o where o.user_id=uid and o.variant_id=v.id)
   and public.bf_variant_parent(v.parent_identity) is not null
   and (v.parent_identity like 'animal:%'
     or exists(select 1 from public.cards base where base.discovery_identity=v.parent_identity))
  order by random() limit 1 for update of v skip locked;

  if variant.id is null then
   insert into public.bf_ranked_inventory(user_id,variant_tokens)
   values(uid,1)
   on conflict(user_id) do update
    set variant_tokens=public.bf_ranked_inventory.variant_tokens+1;
   reward:=jsonb_build_object('kind','variant_token','category','variant','quantity',1);
  else
   perform public.bf_ranked_base_card(uid,variant.parent_identity);
   if variant.discovered_at is null then
    update public.bf_card_variants
     set founder_id=uid,
      founder_username=(select username from public.profiles where id=uid),
      discovered_at=clock_timestamp()
     where id=variant.id and discovered_at is null;
   end if;
   insert into public.bf_variant_ownership(user_id,variant_id)
    values(uid,variant.id) on conflict do nothing;
   variant_json:=public.bf_variant_info(variant.id);
   reward:=jsonb_build_object('kind','variant','category','variant','variant',variant_json);
  end if;
 end if;

 server_now:=clock_timestamp();
 next_at:=server_now+interval '6 hours';
 receipt:=jsonb_build_object(
  'request_id',p_request,'claimed_at',server_now,'next_at',next_at,'reward',reward);
 insert into public.bf_daily_spinner_claims(user_id,request_id,claimed_at,reward_category,receipt)
  values(uid,p_request,server_now,category,receipt);
 return receipt;
end $$;

revoke all on function public.bf_daily_spinner_state(),public.bf_daily_spinner_claim(uuid)
 from public,anon,authenticated;
grant execute on function public.bf_daily_spinner_state(),public.bf_daily_spinner_claim(uuid)
 to authenticated;

notify pgrst,'reload schema';
commit;
