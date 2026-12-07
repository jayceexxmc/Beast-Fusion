begin;
-- A selected trip tier belongs to the assigned pet, not the account level.
create function public.bf_exploration_trip_config(p_level integer,p_tier text) returns jsonb
language plpgsql immutable set search_path=public,pg_temp as $$
begin
 if p_tier is null or p_tier not in ('short','long','deep') then raise exception 'Choose a short, long or deep exploration';end if;
 if p_tier='long' and coalesce(p_level,1)<10 then raise exception 'Long explorations unlock at pet level 10';end if;
 if p_tier='deep' and coalesce(p_level,1)<30 then raise exception 'Deep explorations unlock at pet level 30';end if;
 return jsonb_build_object('tier',p_tier,
  'min',case p_tier when 'long' then 10 when 'deep' then 30 else 1 end,
  'max',case p_tier when 'long' then 30 when 'deep' then 60 else 10 end,
  'card_amount',case p_tier when 'long' then 2 when 'deep' then 3 else 1 end);
end $$;

create or replace function public.bf_exploration_rewards(p_minutes integer) returns jsonb
language plpgsql immutable set search_path=public,pg_temp as $$
declare extra integer;chance_extra integer;food_bonus integer;safe_trip numeric:=0.95;style_chance numeric;
begin
 if p_minutes is null or p_minutes not between 1 and 60 then raise exception 'Exploration duration must be 1 to 60 minutes';end if;
 extra:=p_minutes-1;chance_extra:=least(extra,29);food_bonus:=extra/3;
 style_chance:=least(95,(25+3*extra)::numeric/2);
 return jsonb_build_object('minutes',p_minutes,
  'coins',jsonb_build_object('chance',28*safe_trip,'min',10+2*extra,'max',40+4*extra),
  'food',jsonb_build_object('chance',24*safe_trip,'min',1+food_bonus,'max',4+2*food_bonus),
  'xp_gain',jsonb_build_object('chance',(34-chance_extra)*safe_trip,'min',20+2*extra,'max',50+4*extra),
  'xp_loss',jsonb_build_object('chance',0,'min',0,'max',0),
  'card',jsonb_build_object('chance',(14+chance_extra)*safe_trip,'amount',1),
  'injury',jsonb_build_object('chance',5,'recovery_hours',2,'heal_food',20),
  'cosmetic',jsonb_build_object('chance',style_chance,'marginal_chance',style_chance*safe_trip,'amount',1));
end $$;

create function public.bf_exploration_trip_rewards(p_minutes integer,p_tier text) returns jsonb
language plpgsql immutable set search_path=public,pg_temp as $$
declare r jsonb;config jsonb;
begin
 r:=public.bf_exploration_rewards(p_minutes);
 -- Already-started trips have no tier: keep their original single-card rewards.
 if p_tier is null then return r;end if;
 config:=public.bf_exploration_trip_config(100000,p_tier);
 if p_minutes not between (config->>'min')::int and (config->>'max')::int then raise exception 'Invalid duration for this exploration tier';end if;
 return jsonb_set(r,'{card,amount}',config->'card_amount')||jsonb_build_object('tier',p_tier);
end $$;

create function public.bf_exploration_reward_tiers(p_level integer) returns jsonb
language sql immutable set search_path=public,pg_temp as $$
 select jsonb_build_array(public.bf_exploration_trip_rewards(1,'short'),public.bf_exploration_trip_rewards(5,'short'),public.bf_exploration_trip_rewards(10,'short'))
 ||case when p_level>=10 then jsonb_build_array(public.bf_exploration_trip_rewards(10,'long'),public.bf_exploration_trip_rewards(20,'long'),public.bf_exploration_trip_rewards(30,'long')) else '[]'::jsonb end
 ||case when p_level>=30 then jsonb_build_array(public.bf_exploration_trip_rewards(30,'deep'),public.bf_exploration_trip_rewards(45,'deep'),public.bf_exploration_trip_rewards(60,'deep')) else '[]'::jsonb end;
$$;

-- Guarded edits preserve all current feeding, injury, passive-XP and receipt fixes.
do $patch$
declare body text;old_text text;new_text text;
begin
 body:=pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);
 old_text:='injury_deadline timestamptz;';
 new_text:='injury_deadline timestamptz;trip_config jsonb;trip_tier text;found_cards jsonb;card_snapshot jsonb;card_index integer;';
 if position(old_text in body)=0 then raise exception 'Unexpected exploration declaration';end if;
 body:=replace(body,old_text,new_text);
 old_text:='minutes:=public.bf_random_int(case when p.level>=10 then 30 else 10 end)+1;';
 new_text:=$new$trip_tier:=coalesce(p_payload->>'tier','short');
   trip_config:=public.bf_exploration_trip_config(p.level,trip_tier);
   minutes:=public.bf_random_int((trip_config->>'max')::int-(trip_config->>'min')::int+1)+(trip_config->>'min')::int;$new$;
 if position(old_text in body)=0 then raise exception 'Unexpected exploration duration roll';end if;
 body:=replace(body,old_text,new_text);
 old_text:='exploration=jsonb_build_object(''id'',gen_random_uuid(),''minutes'',minutes,';
 new_text:='exploration=jsonb_build_object(''id'',gen_random_uuid(),''tier'',trip_tier,''minutes'',minutes,';
 if position(old_text in body)=0 then raise exception 'Unexpected exploration snapshot';end if;
 body:=replace(body,old_text,new_text);
 old_text:='odds:=public.bf_exploration_rewards(minutes);';
 if position(old_text in body)=0 then raise exception 'Unexpected exploration reward lookup';end if;
 body:=replace(body,old_text,'odds:=public.bf_exploration_trip_rewards(minutes,a.exploration->>''tier'');');
 old_text:=$old$select * into t from public.bf_active_animal_catalog order by gen_random_uuid() limit 1;
      if t.id is null then raise exception 'Animal catalog unavailable'; end if;
      select * into c from public.cards where owner_id=uid and source_catalog_id=t.id for update;
      if c.id is null then
       insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
        values(uid,t.name,t.element,t.power,'Animal',t.rarity,t.id,t.species,t.art_seed,'Found while your companion was exploring.') returning * into c;
      else update public.cards set copies=copies+1 where id=c.id returning * into c; end if;
      event:=jsonb_build_object('kind','card','message','Your companion befriended a new animal!','new_card',to_jsonb(c));$old$;
 new_text:=$new$found_cards:='[]'::jsonb;
      for card_index in 1..(odds#>>'{card,amount}')::integer loop
       select * into t from public.bf_active_animal_catalog catalog
        where not exists(select 1 from public.cards owned where owned.owner_id=uid and owned.source_catalog_id=catalog.id and owned.copies>=99)
        order by gen_random_uuid() limit 1;
       if t.id is null then raise exception 'No exploration animal cards are available below the copy limit';end if;
       select * into c from public.cards where owner_id=uid and source_catalog_id=t.id for update;
       if c.id is null then
        insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
         values(uid,t.name,t.element,t.power,'Animal',t.rarity,t.id,t.species,t.art_seed,'Found while your companion was exploring.') returning * into c;
       else update public.cards set copies=copies+1 where id=c.id returning * into c;end if;
       select to_jsonb(c)||jsonb_build_object('shared_name',coalesce(nullif(shared.name,''),t.name),'shared_image_path',shared.image_path)
        into card_snapshot from (select 1) singleton left join public.bf_shared_defaults shared on shared.identity='animal:'||t.id::text;
       found_cards:=found_cards||jsonb_build_array(card_snapshot);
      end loop;
      event:=jsonb_build_object('kind','card','message','Your companion befriended '||jsonb_array_length(found_cards)||' animal(s)!',
       'new_card',found_cards->0,'new_cards',found_cards);$new$;
 if position(old_text in body)=0 then raise exception 'Unexpected exploration card grant';end if;
 body:=replace(body,old_text,new_text);
 execute body;

 body:=pg_get_functiondef('public.bf_care_state()'::regprocedure);
 old_text:='''exploration_duration_max'',case when coalesce(pet_level,1)>=10 then 30 else 10 end,';
 if position(old_text in body)=0 then raise exception 'Unexpected exploration maximum state';end if;
 body:=replace(body,old_text,$new$'exploration_duration_max',case when coalesce(pet_level,1)>=30 then 60 when coalesce(pet_level,1)>=10 then 30 else 10 end,
  'exploration_rewards',(select case when slots.exploration is null then null else
    public.bf_exploration_trip_rewards((slots.exploration->>'minutes')::int,slots.exploration->>'tier') end
    from public.bf_care_pet_slots slots where slots.user_id=uid and slots.card_id=a.card_id),$new$);
 old_text:=$old$'exploration_reward_tiers',case when coalesce(pet_level,1)>=10 then jsonb_build_array(
    public.bf_exploration_rewards(1),public.bf_exploration_rewards(5),
    public.bf_exploration_rewards(10),public.bf_exploration_rewards(20),
    public.bf_exploration_rewards(30))
   else jsonb_build_array(public.bf_exploration_rewards(1),public.bf_exploration_rewards(5),
    public.bf_exploration_rewards(10)) end,$old$;
 if position(old_text in body)=0 then raise exception 'Unexpected exploration tiers state';end if;
 body:=replace(body,old_text,'''exploration_reward_tiers'',public.bf_exploration_reward_tiers(coalesce(pet_level,1)),');
 execute body;
end $patch$;

-- The public odds page may show quantitative disclosures; Care Den previews do not.
do $patch$
declare body text;
begin
 body:=pg_get_functiondef('public.bf_reward_odds()'::regprocedure);
 if position('return r;' in body)=0 then raise exception 'Unexpected public reward disclosure';end if;
 body:=replace(body,'return r;',$new$return r||jsonb_build_object(
  'exploration',public.bf_exploration_reward_tiers(30),
  'exploration_duration',jsonb_build_object('min',1,'max',10,'each_duration_percentage',10,
   'level_10_unlock',10,'level_10_max',30,'level_10_each_duration_percentage',round(100::numeric/21,2),
   'level_30_unlock',30,'level_30_max',60,'level_30_each_duration_percentage',round(100::numeric/31,2)));$new$);
 execute body;
end $patch$;

revoke all on function public.bf_exploration_trip_config(integer,text),public.bf_exploration_trip_rewards(integer,text),public.bf_exploration_reward_tiers(integer) from public,anon;
grant execute on function public.bf_exploration_trip_config(integer,text),public.bf_exploration_trip_rewards(integer,text),public.bf_exploration_reward_tiers(integer) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
