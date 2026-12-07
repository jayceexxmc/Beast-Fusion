-- Disposable native PostgreSQL only; actual migrations/functions, no mock reward engine.
begin;
do $$ declare a uuid:='00000000-0000-0000-0000-00000000000c'; b uuid:='00000000-0000-0000-0000-00000000000d';
  r jsonb; before bigint; req uuid:=gen_random_uuid(); counts integer; original jsonb; after jsonb;
  air uuid; water uuid; fusion public.cards; ids uuid[]; d public.decks; m public.matches;
  st jsonb; room uuid; mid uuid; reward jsonb; expected integer; lvl integer; i integer;
begin
  insert into auth.users(id,email,raw_user_meta_data) values
    (a,'coins-a@game.test','{"username":"CoinRangerA"}'),(b,'coins-b@game.test','{"username":"CoinRangerB"}');
  perform set_config('request.jwt.claim.sub',a::text,true);
  r:=public.bf_economy_state();
  if (r->>'balance')::integer<>0 or not (r->'hourly'->>'available')::boolean or not (r->'daily'->>'available')::boolean then raise exception 'Initial wallet/claims incorrect'; end if;
  r:=public.bf_economy_action('claim_hourly',jsonb_build_object('request_id',req,'user_id',b,'amount',999999));
  if (r->'state'->>'balance')::integer<>25 then raise exception 'Client identity/amount must be ignored'; end if;
  r:=public.bf_economy_action('claim_hourly',jsonb_build_object('request_id',req));
  if (r->'state'->>'balance')::integer<>25 or not (r->'change'->>'already_applied')::boolean then raise exception 'Duplicate hourly reward'; end if;
  begin
    perform public.bf_economy_action('claim_hourly',jsonb_build_object('request_id',gen_random_uuid()));
    raise exception 'Hourly cooldown bypassed';
  exception when others then if sqlerrm='Hourly cooldown bypassed' then raise; end if; end;
  r:=public.bf_economy_action('claim_daily',jsonb_build_object('request_id',gen_random_uuid()));
  if (r->'state'->>'balance')::integer<>100 then raise exception 'Daily bonus incorrect'; end if;
  begin
    perform public.bf_economy_action('claim_daily',jsonb_build_object('request_id',gen_random_uuid()));
    raise exception 'Daily cooldown bypassed';
  exception when others then if sqlerrm='Daily cooldown bypassed' then raise; end if; end;
  req:=gen_random_uuid();
  r:=public.bf_economy_action('buy_crate',jsonb_build_object('request_id',req,'crate','wild','rarity','mythical','power',10));
  if (r->'state'->>'balance')::integer<>0 or jsonb_array_length(r->'opening'->'cards')<>3 then raise exception 'Crate debit/contents incorrect'; end if;
  if (select count(*) from public.cards where owner_id=a and source_catalog_id is not null)<>3 then raise exception 'Crate did not persist ownership'; end if;
  if exists(select 1 from public.cards c join public.bf_animal_catalog t on t.id=c.source_catalog_id
    where c.owner_id=a and (c.power<>t.power or c.element<>t.element or c.rarity<>t.rarity)) then raise exception 'Client forged crate traits'; end if;
  after:=r->'opening';
  r:=public.bf_economy_action('buy_crate',jsonb_build_object('request_id',req,'crate','wild'));
  if r->'opening'<>after or not (r->'change'->>'already_applied')::boolean
    or (select count(*) from public.cards where owner_id=a and source_catalog_id is not null)<>3 then raise exception 'Crate retry double charged or generated twice'; end if;
  begin
    perform public.bf_economy_action('buy_crate',jsonb_build_object('request_id',gen_random_uuid(),'crate','wild'));
    raise exception 'Insufficient balance accepted';
  exception when others then if sqlerrm='Insufficient balance accepted' then raise; end if; end;
  select id into air from public.cards where owner_id=a and element='Air' limit 1;
  select id into water from public.cards where owner_id=a and element='Water' limit 1;
  update public.cards set rarity='epic' where id=water;
  insert into public.cards(owner_id,name,element,secondary_element,power,category,recipe)
    values(a,'Dual Zero','Air','Water',0,'Fusion',jsonb_build_object('parents',jsonb_build_array(air,water))) returning * into fusion;
  if fusion.rarity<>'epic' or fusion.power<>0 then raise exception 'Fusion rarity/Power zero incorrect'; end if;
  begin
    insert into public.cards(owner_id,name,element,secondary_element,power,category,recipe)
      values(a,'Invalid Dual','Air','Air',0,'Fusion',jsonb_build_object('parents',jsonb_build_array(air,water)));
    raise exception 'Same secondary element accepted';
  exception when check_violation then null; end;
  begin
    insert into public.cards(owner_id,name,element,power,category,recipe)
      values(b,'Stolen Recipe','Air',0,'Fusion',jsonb_build_object('parents',jsonb_build_array(air,water)));
    raise exception 'Unowned ingredients accepted';
  exception when others then if sqlerrm='Unowned ingredients accepted' then raise; end if; end;
  if public.bf_score('[{"seat":0,"element":"Air","secondary_element":"Water","power":0,"rarity":"common"},{"seat":1,"element":"Water","power":0,"rarity":"mythical"}]',
    '{"biome":"Water","rank":"Lowest"}')<>array[2,2] then raise exception 'Dual scoring/ties/cosmetic rarity incorrect'; end if;
  if public.bf_choose_hand('[{"slot":0,"element":"Air","secondary_element":"Water","power":0},{"slot":1,"element":"Earth","power":0}]',
    'normal','1v1',2,public.bf_check_schedule(null),array[0,0],1,5)<>0 then raise exception 'Bot ignored secondary element'; end if;
  select array_agg(id order by id) into ids from (select id from public.cards where owner_id=a and category='Animal' order by id limit 11) x;
  ids:=array_prepend(fusion.id,ids);
  d:=public.save_deck('Dual currency deck',ids,null);
  m:=public.start_match('1v1','normal',d.id);
  if not exists(select 1 from jsonb_array_elements(m.deck_snapshot->'participants'->0->'deck') c
    where c->>'id'=fusion.id::text and c->>'secondary_element'='Water' and c->>'rarity'='epic')
    then raise exception 'Solo snapshot lost traits'; end if;
  update public.cards set secondary_element='Earth' where id=fusion.id;
  update public.profiles set total_xp=90 where id=a;
  for i in 0..5 loop perform public.play_match_turn(m.id,(m.deck_snapshot->'participants'->0->'deck'->i->>'id')::uuid,'[]'); end loop;
  reward:=public.finish_match(m.id);
  expected:=100+case reward->>'outcome' when 'win' then 40 when 'draw' then 25 else 15 end;
  if (select balance from public.bf_wallets where user_id=a)<>expected then raise exception 'Solo match/level coins incorrect'; end if;
  if (select count(*) from public.bf_coin_events where user_id=a and kind='level' and details->>'match_id'=m.id::text)<>1 then raise exception 'Level coins missing match association'; end if;
  perform public.finish_match(m.id);
  if (select balance from public.bf_wallets where user_id=a)<>expected then raise exception 'Duplicate solo coins'; end if;
  st:=public.bf_online_action('create_room',jsonb_build_object('mode','2v2','deck_id',d.id,'auto_fill',false));
  room:=(st->'room'->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',b::text,true);
  select array_agg(id) into ids from public.cards where owner_id=b;
  d:=public.save_deck('Online currency deck',ids,null);
  perform public.bf_online_action('join',jsonb_build_object('code',st->'room'->>'code','deck_id',d.id));
  perform set_config('request.jwt.claim.sub',a::text,true);
  st:=public.bf_online_action('start_with_bots',jsonb_build_object('room_id',room));
  mid:=(st->'match'->>'id')::uuid;
  select level into lvl from public.profiles where id=a;
  update public.bf_matches set state='completed',scores=array[7,2,7,2] where id=mid;
  perform public.bf_reward(mid);
  if (select balance from public.bf_wallets where user_id=b)<>15 then raise exception 'Online loss coins incorrect'; end if;
  if (select balance from public.bf_wallets where user_id=a)<>expected+40+
    ((select level from public.profiles where id=a)-lvl)*100 then raise exception 'Online win/level coins incorrect'; end if;
  select balance into before from public.bf_wallets where user_id=a;
  perform public.bf_reward(mid);
  if (select balance from public.bf_wallets where user_id=a)<>before or (select count(*) from public.bf_wallets)<>2 then raise exception 'Duplicate online/bot coins'; end if;
  update public.bf_wallets set hourly_claimed_at=now()-interval '61 minutes',daily_claimed_on=(now() at time zone 'UTC')::date-1 where user_id=a;
  perform public.bf_economy_action('claim_hourly',jsonb_build_object('request_id',gen_random_uuid()));
  perform public.bf_economy_action('claim_daily',jsonb_build_object('request_id',gen_random_uuid()));
  if (select balance from public.bf_wallets where user_id=a)<>before+100 then raise exception 'Claim windows did not reset'; end if;
  select jsonb_agg(to_jsonb(c) order by id) into original from public.bf_animal_catalog c;
  perform public.bf_seed_animal_catalog('[{"name":"European Polecat","element":"Earth"}]');
  select jsonb_agg(to_jsonb(c) order by id) into after from public.bf_animal_catalog c where name<>'European Polecat';
  if original<>after then raise exception 'Expansion changed old IDs/Power/rarity/art'; end if;
  perform public.bf_seed_animal_catalog('[{"name":"European Polecat","element":"Earth"}]');
  if (select count(*) from public.bf_animal_catalog)<>1001 then raise exception 'Catalog reseed duplicated'; end if;
  raise notice 'PASS economy: claims, cooldowns, identity, transactional crates, retries, fusion ownership, dual snapshots/scoring/bots, match/level coins, duplicate prevention, append-only catalog.';
end $$;
set local role authenticated;
do $$ begin
  if (select count(*) from public.bf_wallets)<>1 then raise exception 'Wallet RLS leaked other account'; end if;
  if has_column_privilege('authenticated','public.cards','rarity','INSERT') or has_column_privilege('authenticated','public.cards','copies','UPDATE')
    or has_function_privilege('authenticated','public.bf_seed_animal_catalog(jsonb)','EXECUTE')
    or has_function_privilege('authenticated','public.bf_credit_coins(uuid,text,text,integer,jsonb)','EXECUTE') then
    raise exception 'Clients can mint cards/coins or forge rarity/copies';
  end if;
  begin
    update public.bf_wallets set balance=999999;
    raise exception 'Client could grant coins';
  exception when insufficient_privilege then null; end;
  raise notice 'PASS economy security: RLS, readonly balances, protected minting helpers and rarity/copies.';
end $$;
reset role;
rollback;
