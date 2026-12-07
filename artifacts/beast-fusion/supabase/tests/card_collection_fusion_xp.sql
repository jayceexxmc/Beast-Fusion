\set ON_ERROR_STOP on
\if :{?allow_rollback_test}
\else
\echo 'Refusing to run without -v allow_rollback_test=on; this test uses a transaction and rolls it back.'
\quit 3
\endif
begin;
do $$
declare
  u uuid:=gen_random_uuid();
  new_card uuid;
  first_fusion_id uuid;
  first_fusion_bonus integer;
  parent_a uuid;
  parent_b uuid;
  parent_c uuid;
  parent_d uuid;
  parent_e uuid;
  parent_f uuid;
  parent_g uuid;
  parent_h uuid;
  parent_i uuid;
  parent_j uuid;
  parent_k uuid;
  ids_two uuid[];
  ids_three uuid[];
  ids_mythic uuid[];
  ids_mythic_pair uuid[];
  ids_mythic_triple uuid[];
  xp_before integer;
  xp_after integer;
  cells_before integer;
  balance_before bigint;
  balance_after bigint;
  level_coins_before bigint;
  level_coins_after bigint;
  result jsonb;
  replay jsonb;
  request_id uuid;
  duplicate_rejected boolean:=false;
  insufficient_balance_rejected boolean:=false;
  insufficient_mythic_upgrade_rejected boolean:=false;
begin
  insert into auth.users(id,email,raw_user_meta_data)
    values(u,'cardxp-'||u||'@game.test',jsonb_build_object('username','CardXpTest'));
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  perform public.initialize_profile();
  assert (select total_xp=0 and level=1 from public.profiles where id=u),
    'starter loadout must not count as card collection XP';

  insert into public.cards(owner_id,name,element,power,category,copies,description,discovery_identity)
    values(u,'XP Collection Test','Air',0,'Animal',1,'','xp-test:'||gen_random_uuid())
    returning id into new_card;
  assert (select total_xp=25 from public.profiles where id=u),'first card should give 25 XP total';
  update public.cards set copies=copies+1 where id=new_card;
  assert (select total_xp=30 from public.profiles where id=u),'each duplicate copy should give 5 XP';
  perform public.bf_ranked_special_fusion(u,'Rewarded Fusion Test','A system-awarded Fusion, not created in the Fusion Lab.');
  assert (select total_xp=55 from public.profiles where id=u),
    'a Fusion received as a reward should get collection XP, not a Fusion Lab bonus';

  insert into public.cards(owner_id,name,element,power,category,rarity,copies,discovery_identity)
    values(u,'Pair Parent A','Air',2,'Animal','common',5,'cardxp-parent:'||gen_random_uuid()) returning id into parent_a;
  insert into public.cards(owner_id,name,element,power,category,rarity,copies,discovery_identity)
    values(u,'Pair Parent B','Water',3,'Animal','common',5,'cardxp-parent:'||gen_random_uuid()) returning id into parent_b;
  ids_two:=array[parent_a,parent_b];

  insert into public.cards(owner_id,name,element,power,category,rarity,copies,discovery_identity)
    values(u,'Triple Parent A','Air',1,'Animal','common',2,'cardxp-parent:'||gen_random_uuid()) returning id into parent_c;
  insert into public.cards(owner_id,name,element,power,category,rarity,copies,discovery_identity)
    values(u,'Triple Parent B','Earth',1,'Animal','common',2,'cardxp-parent:'||gen_random_uuid()) returning id into parent_d;
  insert into public.cards(owner_id,name,element,power,category,rarity,copies,discovery_identity)
    values(u,'Triple Parent C','Water',1,'Animal','common',2,'cardxp-parent:'||gen_random_uuid()) returning id into parent_e;
  ids_three:=array[parent_c,parent_d,parent_e];

  insert into public.cards(owner_id,name,element,power,category,rarity,copies,discovery_identity)
    values(u,'Mythic Air Parent','Air',1,'Animal','mythical',2,'cardxp-parent:'||gen_random_uuid()) returning id into parent_d;
  insert into public.cards(owner_id,name,element,power,category,rarity,copies,discovery_identity)
    values(u,'Mythic Earth Parent','Earth',1,'Animal','mythical',2,'cardxp-parent:'||gen_random_uuid()) returning id into parent_e;
  insert into public.cards(owner_id,name,element,power,category,rarity,copies,discovery_identity)
    values(u,'Mythic Water Parent','Water',1,'Animal','mythical',2,'cardxp-parent:'||gen_random_uuid()) returning id into parent_f;
  ids_mythic:=array[parent_d,parent_e,parent_f];
  select total_xp into xp_before from public.profiles where id=u;
  insert into public.bf_care_wallets(user_id,fusion_cells) values(u,10)
    on conflict(user_id) do update set fusion_cells=10;
  insert into public.bf_wallets(user_id,balance) values(u,50000)
    on conflict(user_id) do update set balance=50000;

  select balance into balance_before from public.bf_wallets where user_id=u;
  select coalesce(sum(amount),0) into level_coins_before from public.bf_coin_events where user_id=u and kind='level';
  result:=public.bf_fusion_create('First Recipe XP Test','Air',null,0,ids_two,null,false);
  first_fusion_id:=(result->'card'->>'id')::uuid;
  first_fusion_bonus:=(result->'card'->>'fusion_bonus')::integer;
  assert first_fusion_bonus between 1 and 6,'a newly crafted Fusion must receive a stored D6 bonus';
  assert result->>'account_xp'='80','first undiscovered two-parent Fusion should award 80 total XP';
  assert result->>'coins_spent'='2000','two-parent Fusion should cost 2,000 coins';
  select coalesce(sum(amount),0) into level_coins_after from public.bf_coin_events where user_id=u and kind='level';
  assert (select balance=balance_before-(result->>'coins_spent')::bigint+(level_coins_after-level_coins_before) from public.bf_wallets where user_id=u),
    'two-parent Fusion must debit its full fee, excluding any account-level coin reward';
  assert (select total_xp=xp_before+80 from public.profiles where id=u);

  select fusion_cells into cells_before from public.bf_care_wallets where user_id=u;
  begin
    perform public.bf_fusion_create('Unconfirmed Duplicate XP Test','Air',null,0,ids_two,null,false);
  exception when raise_exception then
    if position('FUSION_ALREADY_CREATED' in sqlerrm)>0 then duplicate_rejected:=true;else raise;end if;
  end;
  assert duplicate_rejected,'duplicate recipe must be rejected until confirmed';
  assert (select fusion_cells=cells_before from public.bf_care_wallets where user_id=u),
    'rejected duplicate must not spend a Fusion Cell';
  assert (select balance=48000 from public.bf_wallets where user_id=u),
    'rejected duplicate must not spend coins';

  select balance into balance_before from public.bf_wallets where user_id=u;
  select coalesce(sum(amount),0) into level_coins_before from public.bf_coin_events where user_id=u and kind='level';
  result:=public.bf_fusion_create('Confirmed Duplicate XP Test','Air',null,0,ids_two,null,true);
  assert (result->'card'->>'fusion_bonus')::integer between 1 and 6,
    'a confirmed duplicate recipe must receive its own valid stored bonus';
  assert (result->'card'->>'id')::uuid<>first_fusion_id,
    'confirmed duplicate fusions must remain separate card records';
  assert (select fusion_bonus=first_fusion_bonus from public.cards where id=first_fusion_id),
    'creating a duplicate recipe must not change the earlier Fusion Bonus';
  assert result->>'account_xp'='25','already-discovered Fusion Lab recipe should award 25 total XP';
  assert result->>'coins_spent'='2000','confirmed duplicate Fusion should still cost 2,000 coins';
  select coalesce(sum(amount),0) into level_coins_after from public.bf_coin_events where user_id=u and kind='level';
  assert (select balance=balance_before-(result->>'coins_spent')::bigint+(level_coins_after-level_coins_before) from public.bf_wallets where user_id=u),
    'confirmed duplicate must debit its full fee, excluding any account-level coin reward';
  assert (select total_xp=xp_before+105 from public.profiles where id=u);

  select balance into balance_before from public.bf_wallets where user_id=u;
  select coalesce(sum(amount),0) into level_coins_before from public.bf_coin_events where user_id=u and kind='level';
  result:=public.bf_fusion_create('Three Parent XP Test','Earth',null,0,ids_three,null,false);
  assert result->>'account_xp'='200','first undiscovered three-parent recipe should award 200 total XP';
  assert result->>'coins_spent'='3000','three-parent Fusion should cost 3,000 coins';
  select coalesce(sum(amount),0) into level_coins_after from public.bf_coin_events where user_id=u and kind='level';
  assert (select balance=balance_before-(result->>'coins_spent')::bigint+(level_coins_after-level_coins_before) from public.bf_wallets where user_id=u),
    'three-parent Fusion must debit its full fee, excluding any account-level coin reward';
  assert (select total_xp=xp_before+305 from public.profiles where id=u);

  select balance into balance_before from public.bf_wallets where user_id=u;
  select coalesce(sum(amount),0) into level_coins_before from public.bf_coin_events where user_id=u and kind='level';
  result:=public.bf_fusion_create('Triple Element Mythic XP Test','Air',null,0,ids_mythic,null,false);
  assert result->>'account_xp'='500','triple-element Mythic Fusion should award 500 total XP';
  assert result->>'coins_spent'='3000','three-parent Mythic Fusion should cost 3,000 coins';
  assert result->'card'->>'category'='Fusion',
    'a triple-element all-Mythic recipe should still create a Fusion card';
  assert result->'card'->>'tertiary_element' is not null;
  select coalesce(sum(amount),0) into level_coins_after from public.bf_coin_events where user_id=u and kind='level';
  assert (select balance=balance_before-(result->>'coins_spent')::bigint+(level_coins_after-level_coins_before) from public.bf_wallets where user_id=u),
    'triple-element Mythic Fusion must debit its full fee, excluding any account-level coin reward';
  assert (select total_xp=xp_before+805 from public.profiles where id=u);
  assert (select level=public.level_for_xp(total_xp) from public.profiles where id=u),
    'card XP must keep the account level in sync';

  insert into public.cards(owner_id,name,element,power,category,rarity,copies,discovery_identity)
    values(u,'Mythic Upgrade Parent A','Air',1,'Animal','mythical',2,'cardxp-parent:'||gen_random_uuid()) returning id into parent_g;
  insert into public.cards(owner_id,name,element,power,category,rarity,copies,discovery_identity)
    values(u,'Mythic Upgrade Parent B','Earth',1,'Animal','mythical',2,'cardxp-parent:'||gen_random_uuid()) returning id into parent_h;
  ids_mythic_pair:=array[parent_g,parent_h];
  request_id:=gen_random_uuid();
  select balance into balance_before from public.bf_wallets where user_id=u;
  select coalesce(sum(amount),0) into level_coins_before from public.bf_coin_events where user_id=u and kind='level';
  result:=public.bf_fusion_create_once_mythic(request_id,'Guaranteed Mythic Fee Test','Air',null,0,ids_mythic_pair,null,false);
  assert (result->'card'->>'fusion_bonus')::integer between 1 and 6,
    'an idempotent Fusion request must return the stored D6 bonus';
  assert result->>'coins_spent'='7000','a Mythic pair should charge 2,000 base coins plus the 5,000-coin upgrade';
  assert result->'card'->>'rarity'='mythical';
  select coalesce(sum(amount),0) into level_coins_after from public.bf_coin_events where user_id=u and kind='level';
  assert (select balance=balance_before-(result->>'coins_spent')::bigint+(level_coins_after-level_coins_before) from public.bf_wallets where user_id=u),
    'Mythic pair must debit its complete 7,000-coin fee, excluding any account-level coin reward';
  select balance into balance_after from public.bf_wallets where user_id=u;
  replay:=public.bf_fusion_create_once_mythic(request_id,'Guaranteed Mythic Fee Test','Air',null,0,ids_mythic_pair,null,false);
  assert replay=result,'retry should return the original Mythic fusion receipt';
  assert (select balance=balance_after from public.bf_wallets where user_id=u),
    'retrying the same Mythic request must not charge coins again';

  insert into public.cards(owner_id,name,element,power,category,rarity,copies,discovery_identity)
    values(u,'Mythic Triple Upgrade Parent A','Air',1,'Animal','mythical',3,'cardxp-parent:'||gen_random_uuid()) returning id into parent_i;
  insert into public.cards(owner_id,name,element,power,category,rarity,copies,discovery_identity)
    values(u,'Mythic Triple Upgrade Parent B','Earth',1,'Animal','mythical',3,'cardxp-parent:'||gen_random_uuid()) returning id into parent_j;
  insert into public.cards(owner_id,name,element,power,category,rarity,copies,discovery_identity)
    values(u,'Mythic Triple Upgrade Parent C','Water',1,'Animal','mythical',3,'cardxp-parent:'||gen_random_uuid()) returning id into parent_k;
  ids_mythic_triple:=array[parent_i,parent_j,parent_k];
  request_id:=gen_random_uuid();
  select balance into balance_before from public.bf_wallets where user_id=u;
  select coalesce(sum(amount),0) into level_coins_before from public.bf_coin_events where user_id=u and kind='level';
  result:=public.bf_fusion_create_once_mythic(request_id,'Guaranteed Mythic Triple Fee Test','Air','Water',0,ids_mythic_triple,null,false,'Earth');
  assert result->>'coins_spent'='13000','a Mythic triple should charge 3,000 base coins plus the 10,000-coin upgrade';
  assert result->'card'->>'rarity'='mythical';
  select coalesce(sum(amount),0) into level_coins_after from public.bf_coin_events where user_id=u and kind='level';
  assert (select balance=balance_before-(result->>'coins_spent')::bigint+(level_coins_after-level_coins_before) from public.bf_wallets where user_id=u),
    'Mythic triple must debit its complete 13,000-coin fee, excluding any account-level coin reward';
  select balance into balance_after from public.bf_wallets where user_id=u;
  replay:=public.bf_fusion_create_once_mythic(request_id,'Guaranteed Mythic Triple Fee Test','Air','Water',0,ids_mythic_triple,null,false,'Earth');
  assert replay=result,'retry should return the original Mythic triple receipt';
  assert (select balance=balance_after from public.bf_wallets where user_id=u),
    'retrying the same Mythic triple request must not charge coins again';

  update public.bf_wallets set balance=12999 where user_id=u;
  select fusion_cells into cells_before from public.bf_care_wallets where user_id=u;
  begin
    perform public.bf_fusion_create_once_mythic(gen_random_uuid(),'Insufficient Mythic Triple Balance','Air','Water',0,ids_mythic_triple,null,true,'Earth');
  exception when raise_exception then
    if position('Mythic fusion requires 13000 coins total' in sqlerrm)>0 then
      insufficient_mythic_upgrade_rejected:=true;
    else
      raise;
    end if;
  end;
  assert insufficient_mythic_upgrade_rejected,'the server must reject a Mythic triple when the wallet cannot cover the full 13,000 coins';
  assert (select balance=12999 from public.bf_wallets where user_id=u),
    'a rejected Mythic triple must not partially charge the 10,000-coin upgrade';
  assert (select fusion_cells=cells_before from public.bf_care_wallets where user_id=u),
    'a rejected Mythic triple must not spend a Fusion Cell';
  assert not exists(select 1 from public.cards where owner_id=u and name='Insufficient Mythic Triple Balance'),
    'a rejected Mythic triple must not create a card';

  update public.bf_wallets set balance=1000 where user_id=u;
  select fusion_cells into cells_before from public.bf_care_wallets where user_id=u;
  begin
    perform public.bf_fusion_create('Insufficient Balance Fusion','Air',null,0,ids_two,null,true);
  exception when raise_exception then
    if position('Fusion creation costs 2000 coins' in sqlerrm)>0 then
      insufficient_balance_rejected:=true;
    else
      raise;
    end if;
  end;
  assert insufficient_balance_rejected,'the server must reject a fusion when the wallet cannot cover its fee';
  assert (select balance=1000 from public.bf_wallets where user_id=u),
    'a rejected fusion must preserve the insufficient coin balance';
  assert (select fusion_cells=cells_before from public.bf_care_wallets where user_id=u),
    'a rejected fusion must not spend a Fusion Cell';
  assert not exists(select 1 from public.cards where owner_id=u and name='Insufficient Balance Fusion'),
    'a rejected fusion must not create a card';

  assert not has_column_privilege('authenticated','public.cards','name','INSERT');
  assert not has_column_privilege('authenticated','public.cards','copies','UPDATE');
  assert not has_column_privilege('authenticated','public.cards','owner_id','UPDATE');
  assert has_column_privilege('authenticated','public.cards','image_path','UPDATE');
  assert has_function_privilege('authenticated','public.bf_fusion_create(text,text,text,integer,uuid[],text,boolean)','EXECUTE');
  assert not has_table_privilege('authenticated','public.bf_card_xp_events','SELECT');
  raise notice 'PASS: card XP awards, Fusion Lab 2,000/3,000-coin costs, retry-safe 7,000/13,000-coin Mythic guarantees, duplicate rejection without charge, starter loadout exclusion, and restricted card writes.';
end $$;
rollback;
