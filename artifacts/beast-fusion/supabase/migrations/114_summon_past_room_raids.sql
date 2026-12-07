begin;

alter table public.bf_room_raids
  add column if not exists summoned boolean not null default false;

do $$
declare
  definition text;
  anchor text;
begin
  definition := pg_get_functiondef('public.bf_room_raid_info(uuid,uuid)'::regprocedure);
  anchor := $anchor$'host_id',r.host_id,'status',r.status,'base_hp'$anchor$;
  if definition is null or position(anchor in definition)=0 then
    raise exception 'Could not find the expected Room Raid info fields';
  end if;
  definition := replace(definition, anchor,
    $patch$'host_id',r.host_id,'status',r.status,'summoned',r.summoned,'base_hp'$patch$);
  execute definition;

  definition := pg_get_functiondef('public.bf_room_raid_board()'::regprocedure);
  anchor := $anchor$'templates',coalesce((select jsonb_agg(public.bf_room_raid_template(id) order by created_at desc) from public.bf_room_raid_catalog where available),'[]'),
 'public_rooms'$anchor$;
  if definition is null or position(anchor in definition)=0 then
    raise exception 'Could not find the expected Room Raid board template list';
  end if;
  definition := replace(definition, anchor, $patch$
'templates',coalesce((select jsonb_agg(public.bf_room_raid_template(id) order by created_at desc) from public.bf_room_raid_catalog where available),'[]'),
 'summon_templates',coalesce((select jsonb_agg(public.bf_room_raid_template(c.id) order by c.created_at desc)
  from public.bf_room_raid_catalog c join public.bf_card_variants v on v.id=c.variant_id
  where not c.available
   and exists(select 1 from public.bf_room_raids past where past.template_id=c.id and past.status='defeated')
   and not exists(select 1 from public.bf_variant_ownership owned where owned.user_id=uid and owned.variant_id=v.id)
 ),'[]'),
 'public_rooms'$patch$);
  execute definition;

  definition := pg_get_functiondef('public.bf_room_raid_action(text,jsonb)'::regprocedure);
  anchor := $anchor$
 if p_action='create' then
  select * into c from public.bf_room_raid_catalog where id=(p_payload->>'template_id')::uuid and available for share;
  if c.id is null then raise exception 'This raid is not available to start';end if;
  if p_payload->>'visibility' not in('public','private') or p_payload->>'visibility' is null then raise exception 'Choose public or private';end if;
  code_value:=upper(encode(gen_random_bytes(8),'hex'));stamp:=clock_timestamp();
  insert into public.bf_room_raids(template_id,title,raid,visibility,code,host_id,base_hp,max_hp,last_tick_at)
   values(c.id,coalesce(nullif(trim(p_payload->>'title'),''),c.name),public.bf_room_raid_template(c.id),p_payload->>'visibility',code_value,uid,c.base_hp,c.base_hp,date_trunc('hour',stamp)) returning * into r;
 elsif p_action='join' then$anchor$;
  if definition is null or position(anchor in definition)=0 then
    raise exception 'Could not find the expected Room Raid create action';
  end if;
  definition := replace(definition, anchor, $patch$
 if p_action='create' then
  if coalesce(p_payload->>'summon','false') not in('true','false') then raise exception 'Invalid summon setting';end if;
  select * into c from public.bf_room_raid_catalog where id=(p_payload->>'template_id')::uuid for share;
  if c.id is null then raise exception 'This past raid is unavailable';end if;
  if coalesce((p_payload->>'summon')::boolean,false) then
   if c.available or not exists(select 1 from public.bf_room_raids past where past.template_id=c.id and past.status='defeated') then
    raise exception 'Only completed past raids can be summoned';
   end if;
   if exists(select 1 from public.bf_variant_ownership where user_id=uid and variant_id=c.variant_id) then
    raise exception 'You already own this raid variant';
   end if;
   if p_payload->>'visibility' is distinct from 'private' then raise exception 'Summoned raids must be private';end if;
   insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
   update public.bf_wallets set balance=balance-10000,updated_at=clock_timestamp()
    where user_id=uid and balance>=10000;
   if not found then raise exception 'Summoning a past raid costs 10,000 coins';end if;
   code_value:=upper(encode(gen_random_bytes(8),'hex'));stamp:=clock_timestamp();
   insert into public.bf_room_raids(template_id,title,raid,visibility,code,host_id,base_hp,max_hp,last_tick_at,summoned)
    values(c.id,c.name,public.bf_room_raid_template(c.id),'private',code_value,uid,1000000,1000000,date_trunc('hour',stamp),true)
    returning * into r;
   insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(uid,'room-raid-summon:'||r.id||':'||req,'care',-10000,
     jsonb_build_object('room_id',r.id,'template_id',c.id,'fee','summon'));
  else
   if not c.available then raise exception 'This raid is not available to start';end if;
   if p_payload->>'visibility' not in('public','private') or p_payload->>'visibility' is null then raise exception 'Choose public or private';end if;
   code_value:=upper(encode(gen_random_bytes(8),'hex'));stamp:=clock_timestamp();
   insert into public.bf_room_raids(template_id,title,raid,visibility,code,host_id,base_hp,max_hp,last_tick_at)
    values(c.id,coalesce(nullif(trim(p_payload->>'title'),''),c.name),public.bf_room_raid_template(c.id),p_payload->>'visibility',code_value,uid,c.base_hp,c.base_hp,date_trunc('hour',stamp)) returning * into r;
  end if;
 elsif p_action='join' then$patch$);

  anchor := '  if m.status=''active'' then raise exception ''You are already in this raid'';end if;';
  if position(anchor in definition)=0 then
    raise exception 'Could not find the expected Room Raid member check';
  end if;
  definition := replace(definition, anchor, $patch$
  if m.status='active' then raise exception 'You are already in this raid';end if;
  if p_action='join' and r.summoned and (m.user_id is null or m.status='resigned') then
   insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
   update public.bf_wallets set balance=balance-2000,updated_at=clock_timestamp()
    where user_id=uid and balance>=2000;
   if not found then raise exception 'Joining a summoned raid costs 2,000 coins';end if;
   insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(uid,'room-raid-entry:'||r.id||':'||req,'care',-2000,
     jsonb_build_object('room_id',r.id,'template_id',r.template_id,'fee','entry'));
  end if;$patch$);

  anchor := '  if m.user_id is null and p_action=''join'' then';
  if position(anchor in definition)=0 then
    raise exception 'Could not find the expected Room Raid HP-scaling check';
  end if;
  definition := replace(definition, anchor,
    '  if m.user_id is null and p_action=''join'' and not r.summoned then');
  execute definition;
end;
$$;

notify pgrst,'reload schema';
commit;
