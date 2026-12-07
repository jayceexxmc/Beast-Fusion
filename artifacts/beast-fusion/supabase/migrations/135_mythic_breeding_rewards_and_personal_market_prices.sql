begin;

alter table public.bf_market_purchases
  alter column amount type bigint using amount::bigint;
do $coin_event_amount$
declare
  trigger_row record;
  trigger_def text;
  trigger_defs text[]:='{}';
begin
  -- Preserve row triggers whose WHEN clauses reference amount while widening
  -- this column; PostgreSQL will otherwise reject the ALTER TYPE.
  for trigger_row in
    select tgname,pg_get_triggerdef(oid) as definition
    from pg_trigger
    where tgrelid='public.bf_coin_events'::regclass
      and not tgisinternal
      and pg_get_triggerdef(oid) ilike '%amount%'
  loop
    trigger_defs:=array_append(trigger_defs,trigger_row.definition);
    execute format('drop trigger %I on public.bf_coin_events',trigger_row.tgname);
  end loop;
  alter table public.bf_coin_events
    alter column amount type bigint using amount::bigint;
  foreach trigger_def in array trigger_defs loop
    execute trigger_def;
  end loop;
end $coin_event_amount$;

create or replace function public.bf_care_mythic_reward_rarity_odds() returns jsonb
language sql immutable as $$
 select jsonb_build_array(
  jsonb_build_object('food_min',23,'food_max',25,'common',69,'uncommon',20,'rare',8,'epic',2,'legendary',1),
  jsonb_build_object('food_min',26,'food_max',28,'common',64,'uncommon',20,'rare',10,'epic',4,'legendary',2),
  jsonb_build_object('food_min',29,'food_max',31,'common',54,'uncommon',22,'rare',14,'epic',7,'legendary',3),
  jsonb_build_object('food_min',32,'food_max',34,'common',40,'uncommon',25,'rare',20,'epic',11,'legendary',4),
  jsonb_build_object('food_min',35,'food_max',35,'common',27,'uncommon',25,'rare',25,'epic',17,'legendary',6)
 );
$$;

create or replace function public.bf_care_activity_odds() returns jsonb
language sql immutable as $$
 select jsonb_build_object(
  'cleaning',jsonb_build_object('cooldown_seconds',3600,'account_xp',25,'animal_xp',10,
    'coins',jsonb_build_object('chance',90,'min',25,'max',100),
    'fusion_cell',jsonb_build_object('chance',5,'amount',1),
    'extra_xp',jsonb_build_object('chance',5,'account_xp',50,'animal_xp',50)),
  'breeding',jsonb_build_object('hours',6,'food_min',3,'food_max',15,'max_total_food',35,
    'rarity_food_bonus',jsonb_build_object('common',0,'uncommon',0,'rare',5,'epic',10,'legendary',15,'mythical',20),
    'food_cost_percentage',100.0/13,'guaranteed_duplicates',1,
    'duplicate_per_food_percentage',33,'variant_token_per_food_percentage',1,
    'independent_rolls',true,'animals_only',true,
    'mythic_reward_rarity_odds',public.bf_care_mythic_reward_rarity_odds())
 );
$$;

create or replace function public.bf_care_mythic_random_rarity(p_food integer) returns text
language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare odds jsonb;roll integer;threshold integer:=0;rarity text;weight integer;
begin
 select value into odds
 from jsonb_array_elements(public.bf_care_activity_odds()->'breeding'->'mythic_reward_rarity_odds') as rows(value)
 where p_food between (value->>'food_min')::integer and (value->>'food_max')::integer
 limit 1;
 if odds is null then raise exception 'No Mythic breeding odds are defined for % food',p_food;end if;
 roll:=public.bf_random_int(100);
 foreach rarity in array array['common','uncommon','rare','epic','legendary'] loop
  weight:=(odds->>rarity)::integer;threshold:=threshold+weight;
  if roll<threshold then return rarity;end if;
 end loop;
 raise exception 'Mythic breeding odds did not cover roll %',roll;
end $$;
revoke all on function public.bf_care_mythic_random_rarity(integer) from public,anon,authenticated;

do $patch$
declare definition text;old_declaration text;new_declaration text;old_rewards text;new_rewards text;old_event text;new_event text;
begin
 definition:=pg_get_functiondef('public.bf_care_action_before_pet_slots(text,jsonb)'::regprocedure);
 old_declaration:='old_level integer;new_level integer;next_xp integer;duplicates integer:=1;tokens integer:=0;stamp timestamptz;';
 new_declaration:='old_level integer;new_level integer;next_xp integer;duplicates integer:=1;tokens integer:=0;stamp timestamptz;'||chr(10)||
  'random_rarity text;random_template public.bf_animal_catalog;random_owned public.cards;random_cards jsonb:=''[]''::jsonb;'||chr(10)||
  'random_card_snapshot jsonb;candidate_count integer;random_index integer;collection_xp integer:=0;';
 if position(old_declaration in definition)=0 then raise exception 'Unexpected Care Den breeding declaration';end if;
 definition:=replace(definition,old_declaration,new_declaration);

 old_rewards:='   update public.cards set copies=copies+duplicates where id=c.id returning * into c;'||chr(10)||'   if tokens>0 then';
 new_rewards:=$breeding_rewards$
   if lower(coalesce(c.rarity,''))='mythical' then
    for i in 1..duplicates loop
     random_rarity:=public.bf_care_mythic_random_rarity(b.food_required);
     select count(*) into candidate_count from public.bf_crate_animal_pool pool
      where pool.rarity=random_rarity
       and coalesce((select sum(owned.copies) from public.cards owned
        where owned.owner_id=uid and owned.source_catalog_id=pool.id),0)<99;
     if candidate_count=0 then raise exception 'No eligible % cards are available for this Mythic breeding reward',random_rarity;end if;
     random_index:=public.bf_random_int(candidate_count);
     select * into random_template from public.bf_crate_animal_pool pool
      where pool.rarity=random_rarity
       and coalesce((select sum(owned.copies) from public.cards owned
        where owned.owner_id=uid and owned.source_catalog_id=pool.id),0)<99
      order by pool.id limit 1 offset random_index;
     if random_template.id is null then raise exception 'Could not select an eligible Mythic breeding reward';end if;
     select * into random_owned from public.cards
      where owner_id=uid and source_catalog_id=random_template.id for update;
     if random_owned.id is null then
      insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
       values(uid,random_template.name,random_template.element,random_template.power,'Animal',random_template.rarity,
        random_template.id,random_template.species,random_template.art_seed,
        'A random card awarded by Mythic Care Den breeding. Rarity is cosmetic; Power never scales with rarity or level.')
       returning * into random_owned;
      collection_xp:=collection_xp+25;
     else
      if random_owned.copies>=99 then raise exception 'This card is at its 99-copy limit';end if;
      collection_xp:=collection_xp+case
       when random_owned.copies>0 then 5
       when exists(select 1 from public.cards other where other.owner_id=uid and other.source_catalog_id=random_template.id
        and other.id<>random_owned.id and other.copies>0) then 5
       else 25 end;
      update public.cards set copies=copies+1 where id=random_owned.id returning * into random_owned;
     end if;
     select to_jsonb(random_owned)||jsonb_build_object(
       'shared_name',coalesce(nullif(shared.name,''),random_template.name),
       'shared_image_path',shared.image_path)
      into random_card_snapshot
      from (select 1) as singleton
      left join public.bf_shared_defaults shared on shared.identity='animal:'||random_template.id::text;
     random_cards:=random_cards||jsonb_build_array(random_card_snapshot);
    end loop;
   else
    update public.cards set copies=copies+duplicates where id=c.id returning * into c;
   end if;
   if tokens>0 then$breeding_rewards$;
 if position(old_rewards in definition)=0 then raise exception 'Unexpected Care Den breeding reward update';end if;
 definition:=replace(definition,old_rewards,new_rewards);

 old_event:='   event:=jsonb_build_object(''kind'',''breeding'',''card'',to_jsonb(c),''duplicates'',duplicates,''variant_tokens'',tokens,'||chr(10)||
  '    ''task_id'',b.id,''food_rolls'',b.food_required,''message'',''Breeding complete: ''||duplicates||'' duplicate(s) of ''||b.card_name||'' and ''||tokens||'' variant token(s).'');';
 new_event:=$breeding_event$
   if lower(coalesce(c.rarity,''))='mythical' then
    event:=jsonb_build_object('kind','breeding','random_cards',random_cards,'account_xp',collection_xp,
     'variant_tokens',tokens,'task_id',b.id,'food_rolls',b.food_required,
     'message','Mythic breeding complete: '||duplicates||' random non-Mythic card(s) and '||tokens||' variant token(s).');
   else
    event:=jsonb_build_object('kind','breeding','card',to_jsonb(c),'duplicates',duplicates,'variant_tokens',tokens,
     'task_id',b.id,'food_rolls',b.food_required,'message','Breeding complete: '||duplicates||' duplicate(s) of '||b.card_name||' and '||tokens||' variant token(s).');
   end if;$breeding_event$;
 if position(old_event in definition)=0 then raise exception 'Unexpected Care Den breeding event';end if;
 definition:=replace(definition,old_event,new_event);
 execute definition;
end $patch$;

create index if not exists bf_market_mythic_daily_price_idx
 on public.bf_market_purchases(user_id,period_start) where rarity='mythical';

create or replace function public.bf_market_mythic_daily_price(p_user uuid,p_at timestamptz) returns bigint
language sql stable security definer set search_path=public,pg_temp as $$
 select (2000::numeric*power(2::numeric,count(*)::numeric))::bigint
 from public.bf_market_purchases
 where user_id=p_user and rarity='mythical'
  and period_start>=((date_trunc('day',p_at at time zone 'UTC')) at time zone 'UTC')
  and period_start<(((date_trunc('day',p_at at time zone 'UTC')+interval '1 day')) at time zone 'UTC');
$$;
revoke all on function public.bf_market_mythic_daily_price(uuid,timestamptz) from public,anon,authenticated;

do $market_state$
declare definition text;pattern text;new_row text;matches integer;
begin
 -- Migration 133 wraps the state endpoint, so patch the retained implementation
 -- that supplies the six animal slots rather than the outer response wrapper.
 definition:=pg_get_functiondef('public.bf_market_state_before_variant_slot()'::regprocedure);
 pattern:=$pattern$(6\s*,\s*'mythical'::text\s*,\s*2000)$pattern$;
 new_row:='    (6,''mythical''::text,public.bf_market_mythic_daily_price(uid,t))';
 select count(*) into matches from regexp_matches(definition,pattern,'g');
 if matches=1 then
  execute regexp_replace(definition,pattern,new_row,'');
 elsif matches<>0 or position('public.bf_market_mythic_daily_price(uid,t)' in definition)=0 then
  raise exception 'Unexpected Market Hub price list';
 end if;
end $market_state$;

do $market_purchase$
declare definition text;old_price text;new_price text;
begin
 definition:=pg_get_functiondef('public.bf_market_purchase(uuid,text)'::regprocedure);
 if position('price integer;' in definition)=0 then raise exception 'Unexpected Market Hub purchase price type';end if;
 definition:=replace(definition,'price integer;','price bigint;');
 old_price:='    when ''mythical'' then 2000';
 new_price:='    when ''mythical'' then public.bf_market_mythic_daily_price(uid,t)';
 if position(old_price in definition)=0 then raise exception 'Unexpected Mythic Market Hub price';end if;
 execute replace(definition,old_price,new_price);
end $market_purchase$;

notify pgrst,'reload schema';
commit;
