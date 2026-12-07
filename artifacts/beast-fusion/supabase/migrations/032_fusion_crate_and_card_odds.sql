begin;
alter table public.bf_crate_types add column fixed_cost integer check(fixed_cost>0);
update public.bf_crate_types set fixed_cost=100 where key in('water','air','earth');
update public.bf_crate_types set name='Epic Crate' where key='enchanted';
update public.bf_crate_types set name='Mythical Crate' where key='mythic';
insert into public.bf_crate_types(key,name,element,cost_multiplier,rarity_weights,fixed_cost)
values('fusion','Fusion Crate',null,1,null,100);

-- Only owned animals can provide fusion ingredients. Private art cannot satisfy
-- the administrator's published-art-only crate filter.
create function public.bf_crate_candidates(p_user uuid,p_key text,p_duplicate boolean)
returns table(catalog_id uuid,card_id uuid,rarity text,weight integer)
language sql stable security definer set search_path=public,pg_temp as $$
 with kind as(select * from public.bf_crate_types where key=p_key),
 candidates as(
  select a.id catalog_id,null::uuid card_id,a.rarity,
   coalesce(k.rarity_weights[array_position(array['common','uncommon','rare','epic','mythical'],a.rarity)],1) weight
  from public.bf_crate_animal_pool a cross join kind k
  where not p_duplicate and p_key<>'fusion' and (k.element is null or a.element=k.element)
   and not exists(select 1 from public.cards c where c.owner_id=p_user and c.source_catalog_id=a.id)
  union all
  select c.source_catalog_id,c.id,c.rarity,
   coalesce(k.rarity_weights[array_position(array['common','uncommon','rare','epic','mythical'],c.rarity)],1)
  from public.cards c cross join kind k
  where p_duplicate and c.owner_id=p_user and c.category='Animal' and c.copies<99
   and (k.element is null or c.element=k.element)
   and (
    (p_key<>'fusion' and exists(select 1 from public.bf_crate_animal_pool a where a.id=c.source_catalog_id))
    or (p_key='fusion' and (
     exists(select 1 from public.bf_crate_animal_pool a where a.id=c.source_catalog_id)
     or (c.source_catalog_id is null and (
      not (select art_only from public.bf_catalog_presentation)
      or exists(select 1 from public.bf_shared_defaults d where d.identity=c.discovery_identity and d.image_path is not null)
     ))
    ))
   )
 ) select * from candidates where weight>0
$$;

create or replace function public.bf_crate_config(p_key text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare k public.bf_crate_types;r public.bf_economy_rules;n integer;unowned integer;owned integer;capacity integer;
 odds jsonb;new_odds jsonb;duplicate_odds jsonb;ready boolean;dup integer;
begin
 perform pg_advisory_xact_lock_shared(hashtextextended('bf-catalog-presentation',0));
 select * into k from public.bf_crate_types where key=p_key;
 if not found then raise exception 'Unknown crate';end if;
 select * into r from public.bf_economy_rules;
 select count(*) into n from public.bf_crate_animal_pool where k.element is null or element=k.element;
 select count(*) into unowned from public.bf_crate_candidates(auth.uid(),p_key,false);
 select count(*),coalesce(sum(99-c.copies),0) into owned,capacity
 from public.bf_crate_candidates(auth.uid(),p_key,true) a join public.cards c on c.id=a.card_id;
 ready:=case when p_key='fusion' then capacity>=5 else unowned>0 end;
 dup:=case p_key when 'enchanted' then 20 when 'mythic' then 10 when 'fusion' then 100 else 30 end;
 select jsonb_agg(jsonb_build_object('rarity',t,'percentage',case when k.rarity_weights is null then
  100.0*(select count(*) from public.bf_crate_animal_pool a where a.rarity=t and (k.element is null or a.element=k.element))/greatest(n,1)
  else k.rarity_weights[i]/100.0 end) order by i) into odds
 from unnest(array['common','uncommon','rare','epic','mythical']) with ordinality x(t,i);
 select coalesce(jsonb_agg(jsonb_build_object('rarity',rarity,'percentage',100.0*w/nullif(total,0))),'[]') into new_odds
 from(select rarity,sum(weight) w,sum(sum(weight)) over() total from public.bf_crate_candidates(auth.uid(),p_key,false) group by rarity)x;
 select coalesce(jsonb_agg(jsonb_build_object('rarity',rarity,'percentage',100.0*w/nullif(total,0))),'[]') into duplicate_odds
 from(select rarity,sum(weight) w,sum(sum(weight)) over() total from public.bf_crate_candidates(auth.uid(),p_key,true) group by rarity)x;
 if p_key='fusion' then odds:=duplicate_odds;end if;
 return jsonb_build_object('key',k.key,'name',k.name,'element',k.element,
  'cost',coalesce(k.fixed_cost,ceil(r.crate_cost*k.cost_multiplier)::integer),
  'card_count',case when p_key='fusion' then 5 else 3 end,
  'catalog_size',case when p_key='fusion' then owned else n end,'odds',odds,
  'new_rarity_odds',new_odds,'duplicate_rarity_odds',duplicate_odds,
  'unowned_count',unowned,'owned_duplicate_count',owned,'available',ready,
  'unavailable_reason',case when ready then null when p_key='fusion' then
   'You need eligible owned animals with room for five additional copies (99-copy limit).'
   else 'No unowned eligible animals remain for this crate. Try a Fusion Crate or another element.' end,
  'guaranteed_new_cards',case when p_key='fusion' then 0 else 1 end,
  'guaranteed_duplicate_cards',case when p_key='fusion' then 5 else 0 end,
  'duplicate_chance',dup,'new_card_chance',100-dup,
  'draw_rule',case when p_key='fusion' then
   'Five extra copies of owned animals; no new species. Repeat selections are allowed. Each eligible owned card is equally likely.'
   else 'Card 1 is guaranteed new. Cards 2 and 3 each roll the displayed duplicate/new chance independently. A new card becomes eligible for subsequent duplicate draws. If the unowned pool is exhausted, new rolls become duplicates. Rarity weights are normalized over the eligible pool at each draw; zero-weight rarities are excluded.' end,
  'bonus_copy_chance',case when p_key='fusion' then 0 else 5 end,'fusion_cell_chance',5);
end $$;

-- Grant each slot immediately, so later draws see earlier awards and copy caps.
create function public.bf_grant_crate_cards(p_user uuid,p_key text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare cfg jsonb;i integer;is_duplicate boolean;total integer;roll integer;
 pick record;template public.bf_animal_catalog;owned public.cards;result jsonb:='[]';
begin
 if p_user is distinct from auth.uid() then raise exception 'Not your collection';end if;
 cfg:=public.bf_crate_config(p_key);
 if not (cfg->>'available')::boolean then raise exception '%',cfg->>'unavailable_reason';end if;
 for i in 1..(cfg->>'card_count')::integer loop
  is_duplicate:=p_key='fusion' or (i>1 and public.bf_random_int(100)<(cfg->>'duplicate_chance')::integer);
  select sum(weight)::integer into total from public.bf_crate_candidates(p_user,p_key,is_duplicate);
  if coalesce(total,0)=0 then
   is_duplicate:=not is_duplicate;
   select sum(weight)::integer into total from public.bf_crate_candidates(p_user,p_key,is_duplicate);
  end if;
  if coalesce(total,0)=0 then raise exception 'No eligible cards remain; no coins were spent';end if;
  roll:=public.bf_random_int(total);
  select * into pick from(
   select a.*,sum(weight) over(order by coalesce(card_id,catalog_id)) threshold
   from public.bf_crate_candidates(p_user,p_key,is_duplicate) a
  )x where threshold>roll order by threshold limit 1;
  if is_duplicate then
   select * into owned from public.cards where id=pick.card_id and owner_id=p_user for update;
   if owned.copies>=99 then raise exception 'Copy limit changed; retry with a new request';end if;
   update public.cards set copies=copies+1 where id=owned.id returning * into owned;
  else
   select * into template from public.bf_animal_catalog where id=pick.catalog_id;
   insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
   values(p_user,template.name,template.element,template.power,'Animal',template.rarity,template.id,template.species,template.art_seed,
    'An animal found in a crate. Rarity is cosmetic; Power never scales with rarity or level.') returning * into owned;
  end if;
  result:=result||jsonb_build_array(to_jsonb(owned));
 end loop;
 return result;
end $$;

-- Preserve all existing wallet, idempotency, care food/cell and variant wrappers.
do $$
declare d text;start_at integer;end_at integer;
begin
 d:=pg_get_functiondef('public.bf_economy_action_base(text,jsonb)'::regprocedure);
 start_at:=position('    for template in select * from public.bf_crate_draw' in d);
 end_at:=position('    insert into public.bf_crate_openings' in d);
 if start_at=0 or end_at<=start_at then raise exception 'Unexpected crate grant implementation';end if;
 d:=substring(d,1,start_at-1)||'    cards:=public.bf_grant_crate_cards(uid,p_payload->>''crate'');'||chr(10)||substring(d,end_at);
 d:=replace(d,'    if (select count(*) from public.bf_animal_catalog)<r.crate_cards then raise exception ''The animal catalog is not installed; contact the game administrator''; end if;', '');
 execute d;
 d:=pg_get_functiondef('public.bf_crate_bonus_copy()'::regprocedure);
 d:=replace(d,'if public.bf_random_int(20)=0 then','if new.crate_key<>''fusion'' and public.bf_random_int(20)=0 then');
 execute d;
end $$;

-- Remove obsolete without-replacement claims; report ownership-sensitive pools.
do $$
declare d text;
begin
 d:=pg_get_functiondef('public.bf_reward_odds_pre_variants()'::regprocedure);
 d:=replace(d,'Normal and elemental crate base cards are drawn without replacement within that crate. Displayed rarity chances are per-card marginal chances.',
  'Normal crates guarantee one new animal, then roll two independent duplicate/new selections. Pools change after every award. Displayed rarity weights are conditioned on eligible new/duplicate pools; repeat duplicate draws are allowed.');
 d:=replace(d,'Premium crates use their displayed per-card rarity weights with replacement. A bonus copy repeats one of the awarded cards, not a new rarity roll.',
  'Epic crates use 20% duplicate/80% new for slots 2 and 3; Mythical crates use 10%/90%. Fusion Crates provide exactly five owned-animal copies. New rolls fall back to duplicates only when the unowned pool is exhausted.');
 d:=replace(d,'''Crate costs use earned game coins; this odds page describes the current server configuration.''',
  '''Regular crates retain a separate 5% bonus-copy chance. Fusion Crates do not have that bonus. Food, Fusion Cells and cosmetic variant bonus rolls remain unchanged.''');
 execute d;
end $$;
revoke all on function public.bf_crate_candidates(uuid,text,boolean),public.bf_grant_crate_cards(uuid,text) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
