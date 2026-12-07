\set ON_ERROR_STOP on
begin;

do $$ begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable database required';
  end if;
end $$;

do $test$
declare
  owner_id uuid:=gen_random_uuid();
  purchase_request uuid:=gen_random_uuid();
  open_request uuid:=gen_random_uuid();
  cfg jsonb;
  purchase jsonb;
  repeated_purchase jsonb;
  opened jsonb;
  repeated_open jsonb;
  opening jsonb;
  cosmetic_kind text;
  cosmetic_key text;
  balance_before bigint;
  balance_after bigint;
  food_before integer;
  food_after integer;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(owner_id,'cosmetic-crate-test@game.test','{"username":"CosmeticCrateTester"}');
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform public.bf_credit_coins(owner_id,'fixture:cosmetic-crate','care',5000,'{}'::jsonb);

  cfg:=public.bf_crate_config('cosmetic');
  if (cfg->>'cost')::integer<>2000
    or (cfg->>'card_count')::integer<>0
    or (cfg->>'food_min')::integer<>10
    or (cfg->>'food_max')::integer<>25
    or not coalesce((cfg->>'available')::boolean,false)
    or (cfg->>'catalog_size')::integer<1 then
    raise exception 'Cosmetic crate configuration is incorrect: %',cfg;
  end if;
  if not exists(
    select 1
    from jsonb_array_elements(public.bf_crate_reward_options()) options(value)
    where value->>'kind'='cosmetic' and value->>'key'='random_nonexclusive'
  ) then
    raise exception 'The random non-exclusive cosmetic option is missing from the crate catalog';
  end if;

  select balance into balance_before from public.bf_wallets where user_id=owner_id;
  purchase:=public.bf_purchase_crate_inventory(purchase_request,1,'cosmetic');
  if (purchase#>>'{purchase,paid_quantity}')::integer<>1
    or (purchase#>>'{purchase,received_quantity}')::integer<>1
    or coalesce((purchase#>>'{change,already_applied}')::boolean,true) then
    raise exception 'Cosmetic crate purchase did not return one newly purchased crate: %',purchase;
  end if;
  if (select balance from public.bf_wallets where user_id=owner_id)<>balance_before-2000
    or (select quantity from public.bf_crate_inventory where user_id=owner_id and crate_key='cosmetic')<>1 then
    raise exception 'Cosmetic crate purchase did not charge exactly 2,000 coins and add one sealed crate';
  end if;

  repeated_purchase:=public.bf_purchase_crate_inventory(purchase_request,1,'cosmetic');
  if not coalesce((repeated_purchase#>>'{change,already_applied}')::boolean,false)
    or (select balance from public.bf_wallets where user_id=owner_id)<>balance_before-2000
    or (select quantity from public.bf_crate_inventory where user_id=owner_id and crate_key='cosmetic')<>1 then
    raise exception 'Retrying the same cosmetic crate purchase charged or stocked it twice';
  end if;

  select coalesce(food,0) into food_before from public.bf_care_wallets where user_id=owner_id;
  opened:=public.bf_open_crate_inventory_item(open_request,'cosmetic',false);
  opening:=opened->'opening';
  if opening is null
    or jsonb_array_length(opening->'cards')<>0
    or (opening->>'food')::integer not between 10 and 25
    or jsonb_array_length(opening->'bonus_rewards')<>1
    or opening#>>'{bonus_rewards,0,kind}'<>'cosmetic'
    or (opening#>>'{bonus_rewards,0,quantity}')::integer<>1
    or opening#>>'{bonus_rewards,0,status}'<>'granted' then
    raise exception 'Opening did not deliver exactly one cosmetic and 10–25 food: %',opening;
  end if;

  cosmetic_kind:=split_part(opening#>>'{bonus_rewards,0,key}',':',1);
  cosmetic_key:=split_part(opening#>>'{bonus_rewards,0,key}',':',2);
  if not exists(
    select 1 from public.bf_cosmetic_catalog c
    where c.kind=cosmetic_kind and c.key=cosmetic_key
      and not c.exclusive and c.key not in('outline-black','outline-white')
  ) then
    raise exception 'Cosmetic crate awarded an ineligible cosmetic: %',opening#>>'{bonus_rewards,0}';
  end if;
  if not exists(
    select 1 from public.bf_cosmetic_items i
    where i.user_id=owner_id
      and i.source_crate_opening=(opening->>'id')::uuid
      and i.kind=cosmetic_kind and i.key=cosmetic_key
  ) then
    raise exception 'Cosmetic reward was not saved in the player inventory';
  end if;

  select balance into balance_after from public.bf_wallets where user_id=owner_id;
  select food into food_after from public.bf_care_wallets where user_id=owner_id;
  if balance_after<>balance_before-2000
    or food_after-food_before<>(opening->>'food')::integer
    or (select quantity from public.bf_crate_inventory where user_id=owner_id and crate_key='cosmetic')<>0 then
    raise exception 'Opening did not persist its food reward and consume the sealed crate';
  end if;

  repeated_open:=public.bf_open_crate_inventory_item(open_request,'cosmetic',false);
  if not coalesce((repeated_open#>>'{change,already_applied}')::boolean,false)
    or repeated_open#>>'{opening,id}'<>opening->>'id'
    or (select balance from public.bf_wallets where user_id=owner_id)<>balance_after
    or (select food from public.bf_care_wallets where user_id=owner_id)<>food_after
    or (select count(*) from public.bf_cosmetic_items
        where user_id=owner_id and source_crate_opening=(opening->>'id')::uuid)<>1 then
    raise exception 'Retrying the same cosmetic crate opening duplicated a reward';
  end if;

  raise notice 'PASS: Cosmetic Crate costs 2,000 coins, stores a cardless sealed crate, and grants one eligible cosmetic plus 10–25 food exactly once.';
end
$test$;

rollback;
