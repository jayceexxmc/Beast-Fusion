\set ON_ERROR_STOP on
begin;
set local statement_timeout='60s';

do $guard$
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable database required';
  end if;
end
$guard$;

-- Make the 1-in-50 trigger roll deterministic only for this rollback-only test.
create or replace function public.bf_random_int(p_limit integer)
returns integer
language plpgsql
volatile
set search_path=public,pg_temp
as $$
begin
  if p_limit<=0 then
    raise exception 'Random limit must be positive';
  end if;
  return 0;
end
$$;

do $test$
declare
  owner_id uuid:=gen_random_uuid();
  pack_key text;
  purchase_request uuid;
  open_request uuid;
  purchase_result jsonb;
  opened jsonb;
  repeated_open jsonb;
  opening jsonb;
  owned_variant_id uuid;
  owned_variants_before bigint;
  eligible_variants integer;
  cfg jsonb;
  variant_trigger text;
  parent_identity text;
  fixture_variant uuid;
begin
  variant_trigger:=pg_get_functiondef('public.bf_crate_variant_drop()'::regprocedure);
  if position('new.crate_key<>''variant_pack'' and public.bf_random_int(50)<>0' in variant_trigger)=0 then
    raise exception 'Ordinary packs must retain the independent 2%% variant roll';
  end if;
  if position('update public.bf_crate_openings' in variant_trigger)=0 then
    raise exception 'The variant award must be saved with its crate opening';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
  values(owner_id,'shop-pack-variant-'||owner_id::text||'@game.test',
    jsonb_build_object('username','ShopVariant'||substr(replace(owner_id::text,'-',''),1,8)));
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform public.initialize_profile();
  perform public.bf_credit_coins(owner_id,'fixture:shop-pack-variant','care',1000000,'{}'::jsonb);

  select 'animal:'||catalog.id::text into parent_identity
  from public.bf_animal_catalog catalog
  order by catalog.id
  limit 1;
  if parent_identity is null then
    raise exception 'The test requires one animal catalog parent';
  end if;
  insert into public.bf_card_variants(
    parent_identity,label,image_path,created_by,create_request
  ) values(
    parent_identity,'Shop variant test '||substr(replace(owner_id::text,'-',''),1,8),
    'test/shop-pack-variant.png',owner_id,gen_random_uuid()
  ) returning id into fixture_variant;

  select count(*)::integer into eligible_variants
  from public.bf_crate_variant_pool pool
  join public.bf_card_variants variant on variant.id=pool.id
  where not variant.exclusive
    and variant.raid_event_id is null
    and variant.room_raid_template_id is null
    and not variant.ranked_prize;
  if eligible_variants=0 or not exists(
    select 1 from public.bf_crate_variant_pool where id=fixture_variant
  ) then
    raise exception 'The fixture variant did not enter the eligible random pool';
  end if;

  -- These cover the regular animal pack, cardless cosmetic pack, graded pack's
  -- special opener, and the guaranteed-variant pack. All receipts must replay
  -- the same variant without granting it again.
  foreach pack_key in array array['wild','cosmetic','graded_card','variant_pack'] loop
    cfg:=public.bf_crate_config(pack_key);
    if not coalesce((cfg->>'available')::boolean,false) then
      raise exception 'Expected Shop pack % to be available: %',pack_key,cfg;
    end if;

    purchase_request:=gen_random_uuid();
    open_request:=gen_random_uuid();
    if pack_key='graded_card' then
      purchase_result:=public.bf_purchase_graded_card_inventory(
        purchase_request,1,10::smallint
      );
    else
      purchase_result:=public.bf_purchase_crate_inventory(
        purchase_request,1,pack_key
      );
    end if;
    if purchase_result is null then
      raise exception 'Shop purchase did not return a receipt for %',pack_key;
    end if;

    opened:=public.bf_open_crate_inventory_item(open_request,pack_key,false);
    opening:=opened->'opening';
    if opening is null or opening#>>'{variant,id}' is null then
      raise exception 'Opening % did not save its variant reward: %',pack_key,opening;
    end if;
    owned_variant_id:=(opening#>>'{variant,id}')::uuid;
    if not exists(
      select 1 from public.bf_variant_ownership ownership
      where ownership.user_id=owner_id and ownership.variant_id=owned_variant_id
    ) then
      raise exception 'Opening % did not grant variant ownership',pack_key;
    end if;
    if (select openings->0 from public.bf_crate_inventory_opens
        where user_id=owner_id and request_id=open_request) is distinct from opening then
      raise exception 'Opening % was not included in the saved inventory receipt',pack_key;
    end if;

    select count(*) into owned_variants_before
    from public.bf_variant_ownership where user_id=owner_id;
    repeated_open:=public.bf_open_crate_inventory_item(open_request,pack_key,false);
    if not coalesce((repeated_open#>>'{change,already_applied}')::boolean,false)
      or repeated_open->'opening' is distinct from opening
      or (select count(*) from public.bf_variant_ownership where user_id=owner_id)
        <>owned_variants_before then
      raise exception 'Retrying % changed or duplicated its saved variant reward',pack_key;
    end if;
  end loop;

  raise notice 'PASS: Shop pack openings save the 2%% variant reward and replay it once across regular, cosmetic, graded, and guaranteed-variant packs.';
end
$test$;

rollback;
