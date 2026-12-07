begin;
set local statement_timeout='45s';
-- Force ordinary pulls until a denominator of one, without probabilistic tests.
create or replace function public.bf_random_int(p_limit integer)
returns integer language plpgsql volatile set search_path=public,pg_temp as $$
declare v_bytes bytea; v_number bigint;
begin
  if p_limit=100 then return 0; end if; -- force the weighted Fakimal outcome
  if p_limit in (7777,7767,7757,7747,7647,7637,7537) then return p_limit-1; end if;
  if p_limit<=0 then raise exception 'Invalid random limit'; end if;
  v_bytes:=public.bf_random_bytes(4);
  v_number:=get_byte(v_bytes,0)::bigint*16777216+get_byte(v_bytes,1)::bigint*65536
    +get_byte(v_bytes,2)::bigint*256+get_byte(v_bytes,3);
  return mod(v_number,p_limit)::integer;
end $$;

do $test$
declare
  v_user uuid:='70400000-0000-0000-0000-000000000001';
  v_other uuid:='70400000-0000-0000-0000-000000000002';
  v_catalog uuid; v_unique uuid; v_unique2 uuid; v_run uuid; v_request uuid;
  v_result jsonb; v_retry jsonb; v_before bigint; v_count integer;
  v_error boolean; v_saved_card uuid;
begin
  insert into auth.users(id,email,raw_user_meta_data) values
    (v_user,'fakimal-packs@game.test','{"username":"Fakimal Packs"}'),
    (v_other,'fakimal-packs-other@game.test','{"username":"Fakimal Packs Other"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,100000)
    on conflict(user_id) do update set balance=100000;
  insert into public.bf_care_decathlon_medals(user_id,balance) values(v_user,2000);
  insert into public.bf_trophy_wars_gems(user_id,balance) values(v_user,400);

  -- Existing unique designs must not be downgraded to fill an empty normal pool.
  update public.bf_fakimal_catalog set image_path=null,still_image_path=null,animated_image_path=null;
  if (public.bf_fakimal_shop_state()->>'denominator')::integer<>7777 then
    raise exception 'Initial odds must be 1/7777'; end if;
  v_error:=false;
  begin perform public.bf_buy_fakimal_pack(gen_random_uuid(),'coins');
  exception when others then v_error:=position('not been added' in sqlerrm)>0; end;
  if not v_error or (select balance from public.bf_wallets where user_id=v_user)<>100000 then
    raise exception 'Empty ordinary pool must not debit currency'; end if;

  insert into public.bf_fakimal_catalog(name,element,power,rarity,complex_ability_id,image_path,created_by,create_request)
  values('Ordinary Pack Test','Air',4,'rare','agile','test/fakimal-ordinary.webp',v_user,gen_random_uuid())
  returning id into v_catalog;
  insert into public.bf_fakimal_catalog(name,element,power,rarity,complex_ability_id,image_path,created_by,create_request)
  values('Unique Pack Test','Earth',4,'one_of_one','predator','test/fakimal-unique.webp',v_user,gen_random_uuid())
  returning id into v_unique;
  insert into public.bf_fakimal_catalog(name,element,power,rarity,complex_ability_id,image_path,created_by,create_request)
  values('Other Unique Pack Test','Water',5,'one_of_one','shell','test/fakimal-unique-other.webp',v_user,gen_random_uuid())
  returning id into v_unique2;

  v_request:=gen_random_uuid();
  v_result:=public.bf_buy_fakimal_pack(v_request,'coins');
  if (v_result#>>'{purchase,denominator}')::integer<>7777
    or (v_result#>>'{state,denominator}')::integer<>7767
    or v_result#>>'{purchase,card,rarity}'<>'rare'
    or v_result#>>'{purchase,card,image_path}'<>'shared:test/fakimal-ordinary.webp'
    or v_result#>>'{purchase,card,shared_image_path}'<>'test/fakimal-ordinary.webp'
    or (v_result#>>'{state,balances,coins}')::bigint<>90000 then
    raise exception 'Coin pull must grant ordinary card, debit10000, and reduce next odds10: %',v_result; end if;
  v_retry:=public.bf_buy_fakimal_pack(v_request,'coins');
  if v_retry->'purchase'<>v_result->'purchase'
    or (v_retry#>>'{state,denominator}')::integer<>7767
    or (v_retry#>>'{state,balances,coins}')::bigint<>90000 then
    raise exception 'Retry must preserve the reward and avoid a second debit/reduction'; end if;
  v_error:=false;
  begin perform public.bf_buy_fakimal_pack(v_request,'gems');
  exception when others then v_error:=position('different currency' in sqlerrm)>0; end;
  if not v_error then raise exception 'A retry cannot switch currency'; end if;
  v_result:=public.bf_buy_fakimal_pack(gen_random_uuid(),'medals');
  if (v_result#>>'{state,balances,medals}')::bigint<>1500
    or (v_result#>>'{state,denominator}')::integer<>7757 then raise exception 'Medal cost/reduction incorrect'; end if;
  v_result:=public.bf_buy_fakimal_pack(gen_random_uuid(),'gems');
  if (v_result#>>'{state,balances,gems}')::bigint<>300
    or (v_result#>>'{state,denominator}')::integer<>7747 then raise exception 'Gem cost/reduction incorrect'; end if;

  -- Main Shop's real bulk purchase receipt: ten paid plus one free counts ten.
  v_request:=gen_random_uuid();
  perform public.bf_purchase_crate_inventory(v_request,10,'wild');
  if (public.bf_fakimal_shop_state()->>'denominator')::integer<>7647 then
    raise exception 'Ten paid packs must improve odds by100'; end if;
  perform public.bf_purchase_crate_inventory(v_request,10,'wild');
  if (public.bf_fakimal_shop_state()->>'denominator')::integer<>7647 then
    raise exception 'Main shop replay must not improve odds twice'; end if;
  if coalesce((select denominator from public.bf_fakimal_pack_odds where user_id=v_other),7777)<>7777 then
    raise exception 'Odds reductions must not affect other players'; end if;

  insert into public.bf_complex_roguelite_runs(user_id,rogue_points,shop)
  values(v_user,2200,'[{"id":"ability-test","name":"Agile Pack","cost":30,"kind":"ability_pack","purchased":false}]')
  returning id into v_run;
  v_request:=gen_random_uuid();
  perform public.bf_roguelite_action(v_request,'buy_shop_item','{"item_id":"ability-test"}');
  if (public.bf_fakimal_shop_state()->>'denominator')::integer<>7637 then
    raise exception 'An ordinary Rogue Run pack must reduce odds10'; end if;
  perform public.bf_roguelite_action(v_request,'buy_shop_item','{"item_id":"ability-test"}');
  if (public.bf_fakimal_shop_state()->>'denominator')::integer<>7637 then
    raise exception 'Replayed ordinary Rogue Run pack must not reduce odds twice'; end if;
  perform public.bf_roguelite_award_points(v_run,1000,'test-earned-fakimal-milestone');
  v_result:=public.bf_buy_fakimal_pack(gen_random_uuid(),'rp');
  if (v_result#>>'{purchase,cost}')::integer<>0
    or (v_result#>>'{state,balances,rp}')::integer<>3170
    or (v_result#>>'{state,roguelite_progress,packs_ready}')::integer<>0
    or (v_result#>>'{state,denominator}')::integer<>7537 then
    raise exception 'Earned RP milestone pack must be free, preserve run RP, and reduce next odds100'; end if;
  if not exists(select 1 from public.bf_complex_roguelite_runs
    where id=v_run and (v_result#>>'{purchase,card,id}')::uuid=any(obtained_card_ids)) then
    raise exception 'RP pack card must be part of run collection'; end if;
  if not exists(select 1 from public.bf_complex_roguelite_card_copies where run_id=v_run
    and source_card_id=(v_result#>>'{purchase,card,id}')::uuid) then
    raise exception 'RP card must be selectable as a run copy'; end if;

  v_before:=(public.bf_fakimal_shop_state()->>'denominator')::integer;
  update public.bf_trophy_wars_gems set balance=0 where user_id=v_user;
  v_error:=false;
  begin perform public.bf_buy_fakimal_pack(gen_random_uuid(),'gems');
  exception when others then v_error:=position('enough' in sqlerrm)>0; end;
  if not v_error or (public.bf_fakimal_shop_state()->>'denominator')::integer<>v_before then
    raise exception 'Insufficient funds must not change odds'; end if;

  update public.bf_fakimal_pack_odds set denominator=1 where user_id=v_user;
  perform public.bf_roguelite_award_points(v_run,1000,'test-earned-fakimal-jackpot-milestone');
  v_request:=gen_random_uuid();
  v_result:=public.bf_buy_fakimal_pack(v_request,'rp');
  if not (v_result#>>'{purchase,jackpot}')::boolean
    or (v_result#>>'{purchase,denominator}')::integer<>1
    or (v_result#>>'{state,denominator}')::integer<>7777
    or (v_result#>>'{state,unique_available}')::integer<>1 then
    raise exception 'Guaranteed unique must be claimed globally and reset the winner'; end if;
  v_saved_card:=(v_result#>>'{purchase,card,id}')::uuid;
  v_unique:=(v_result#>>'{purchase,card,fakimal_catalog_id}')::uuid;
  if not exists(select 1 from public.bf_fakimal_unique_claims where catalog_id=v_unique) then
    raise exception 'Unique claim was not recorded'; end if;
  v_retry:=public.bf_buy_fakimal_pack(v_request,'rp');
  if v_retry->'purchase'<>v_result->'purchase'
    or (v_retry#>>'{state,denominator}')::integer<>7777 then
    raise exception 'Unique replay must not reroll or reset odds again'; end if;

  -- Trading the unique must not allow the design to be awarded again.
  update public.cards set owner_id=v_other where id=v_saved_card;
  perform set_config('request.jwt.claim.sub',v_other::text,true);
  perform public.initialize_profile();
  if (public.bf_fakimal_shop_state()->>'unique_available')::integer<>1 then
    raise exception 'Claimed unique still appears eligible to another player'; end if;
  v_error:=false;
  begin
    insert into public.cards(owner_id,name,element,power,category,rarity,fakimal_catalog_id)
    select v_other,name,element,power,'Fakimal',rarity,id
    from public.bf_fakimal_catalog where id=v_unique;
  exception when unique_violation then v_error:=true;
    when others then v_error:=position('already been awarded' in sqlerrm)>0;
  end;
  if not v_error then raise exception 'Duplicate 1/1 award was allowed'; end if;
  perform public.bf_fakimal_reduce_odds(v_other,'floor-limit-test',100000);
  if (public.bf_fakimal_shop_state()->>'denominator')::integer<>1 then
    raise exception 'Odds must cap at1'; end if;
  if (select denominator from public.bf_fakimal_pack_odds where user_id=v_user)<>7777 then
    raise exception 'Other player progress changed the winner odds'; end if;

  if has_function_privilege('authenticated','public.bf_fakimal_reduce_odds(uuid,text,integer)','execute')
    or has_table_privilege('authenticated','public.bf_fakimal_pack_odds','update')
    or has_table_privilege('authenticated','public.bf_fakimal_unique_claims','delete') then
    raise exception 'Players can tamper with rewards or odds'; end if;
  perform set_config('request.jwt.claim.sub','',true);
  v_error:=false;
  begin perform public.bf_buy_fakimal_pack(gen_random_uuid(),'coins');
  exception when others then v_error:=position('Sign in' in sqlerrm)>0; end;
  if not v_error then raise exception 'Anonymous purchase allowed'; end if;
end $test$;
rollback;
