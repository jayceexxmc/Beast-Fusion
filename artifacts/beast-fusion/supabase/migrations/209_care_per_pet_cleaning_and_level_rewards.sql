begin;

-- Migrate the legacy shared timer once, onto the currently selected companion.
-- Timers then belong to companion identities, never replaceable slot numbers.
do $column$
begin
 if not exists(select 1 from pg_attribute where attrelid='public.bf_companions'::regclass
  and attname='last_clean_at' and not attisdropped) then
  alter table public.bf_companions add column last_clean_at timestamptz;
  update public.bf_companions cp set last_clean_at=a.last_clean_at
   from public.bf_care_active a
   where cp.user_id=a.user_id and cp.card_id=a.card_id and a.last_clean_at is not null;
 end if;
end $column$;

create or replace function public.bf_care_level_reward(p_base integer,p_level integer)
returns integer language sql immutable strict set search_path=pg_catalog,pg_temp as $$
 select case when p_base<=0 then p_base
  else floor(p_base::numeric*(1+greatest(p_level,1)::numeric/100))::integer end;
$$;
revoke all on function public.bf_care_level_reward(integer,integer) from public,anon,authenticated;

-- Preserve current rewards, profile locks, receipts and breeding implementation.
do $clean$
declare definition text:=pg_get_functiondef('public.bf_care_action_before_pet_slots(text,jsonb)'::regprocedure);
 patch record;
begin
 if strpos(definition,'if a.last_clean_at>')>0 then
  for patch in select * from (values
   ($old$if a.last_clean_at>clock_timestamp()-interval '1 hour' then raise exception 'Cleaning is available once per hour';end if;$old$,
    $new$if exists(select 1 from public.bf_companions cp where cp.user_id=uid and cp.card_id=a.card_id
     and cp.last_clean_at>clock_timestamp()-interval '1 hour') then
    raise exception 'This pet can be cleaned once per hour';end if;$new$),
   ($old$select * into p from public.bf_companions where card_id=a.card_id and user_id=uid for update;$old$,
    $new$select * into p from public.bf_companions where card_id=a.card_id and user_id=uid for update;
  if p.card_id is null then raise exception 'Choose an assigned companion first';end if;$new$),
   ($old$coins:=public.bf_random_int(76)+25;$old$,
    $new$coins:=public.bf_care_level_reward(public.bf_random_int(76)+25,p.level);$new$),
   ($old$cells:=1;update public.bf_care_wallets set fusion_cells=fusion_cells+1 where user_id=uid;$old$,
    $new$cells:=public.bf_care_level_reward(1,p.level);
   update public.bf_care_wallets set fusion_cells=fusion_cells+cells where user_id=uid;$new$),
   ($old$end if;
  select level into old_level from public.profiles where id=uid;$old$,
    $new$end if;
  axp:=public.bf_care_level_reward(axp,p.level);
  cxp:=public.bf_care_level_reward(cxp,p.level);
  select level into old_level from public.profiles where id=uid;$new$),
   ($old$update public.bf_care_active set last_clean_at=clock_timestamp() where user_id=uid;$old$,
    $new$update public.bf_companions set last_clean_at=clock_timestamp() where user_id=uid and card_id=p.card_id;$new$),
   ($old$event:=jsonb_build_object('kind','cleaning','message',$old$,
    $new$event:=jsonb_build_object('kind','cleaning','card_id',p.card_id,'pet_level',p.level,'reward_bonus_percent',p.level,'message',$new$)
  ) as replacements(old_text,new_text) loop
   if strpos(definition,patch.old_text)=0 then raise exception 'Unexpected cleaning implementation; missing patch anchor: %',patch.old_text;end if;
   definition:=replace(definition,patch.old_text,patch.new_text);
  end loop;
  execute definition;
 elsif strpos(definition,'This pet can be cleaned once per hour')=0
    or strpos(definition,'cxp:=public.bf_care_level_reward(cxp,p.level)')=0 then
  raise exception 'Unexpected per-pet cleaning implementation';
 end if;
end $clean$;

-- Sparring already allows exploration. Keep that permission, hunger/injury
-- gates, the one-minute cooldown and losses unchanged; boost winning XP only.
do $spar$
declare definition text:=pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);
 old_roll text:='delta:=case when roll>=4 then 50 else -10 end;';
 new_roll text:='delta:=case when roll>=4 then public.bf_care_level_reward(50,p.level) else -10 end;';
begin
 if strpos(definition,old_roll)>0 then
  definition:=replace(definition,old_roll,new_roll);
  execute definition;
 elsif strpos(definition,new_roll)=0 then raise exception 'Unexpected sparring implementation';end if;
end $spar$;

-- Override the old shared next_clean_at in the final response. Older interfaces
-- keep working, while newer clients also get a timer for every occupied slot.
do $state$
declare definition text:=pg_get_functiondef('public.bf_care_state()'::regprocedure);
 old_head text:=$old$return s||jsonb_build_object(
  'exploration',$old$;
 new_head text:=$new$return s||jsonb_build_object(
  'cleaning_cooldown_scope','pet',
  'activity_reward_bonus_percent',coalesce(pet_level,0),
  'next_clean_at',(select cp.last_clean_at+interval '1 hour' from public.bf_companions cp
    where cp.user_id=uid and cp.card_id=a.card_id),
  'exploration',$new$;
 old_slot text:=$old$'hunger',cp.hunger,$old$;
 new_slot text:=$new$'hunger',cp.hunger,
      'next_clean_at',cp.last_clean_at+interval '1 hour',$new$;
begin
 if strpos(definition,'''cleaning_cooldown_scope''')=0 then
  if strpos(definition,old_head)=0 or strpos(definition,old_slot)=0 then
   raise exception 'Unexpected Care Den state implementation';
  end if;
  execute replace(replace(definition,old_head,new_head),old_slot,new_slot);
 elsif strpos(definition,'cp.last_clean_at')=0 or strpos(definition,'''activity_reward_bonus_percent''')=0 then
  raise exception 'Unexpected per-pet cleaning state';
 end if;
end $state$;
notify pgrst,'reload schema';
commit;
