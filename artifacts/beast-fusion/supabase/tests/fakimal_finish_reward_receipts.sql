begin;
set local statement_timeout='45s';

-- Force the Fakimal-pack roll to miss while controlling the existing
-- per-card 1%/1% Golden and Monochrome finish roll.
create or replace function public.bf_random_int(p_limit integer)
returns integer language plpgsql volatile set search_path=public,pg_temp as $$
declare v_bytes bytea; v_number bigint; v_finish_roll text;
begin
  if p_limit=100 then return 0; end if; -- force the weighted Fakimal outcome
  if p_limit=10000 then
    v_finish_roll:=current_setting('test.fakimal_finish_roll',true);
    if v_finish_roll is not null then return v_finish_roll::integer; end if;
  end if;
  if p_limit in (7777,7767,7757) then return p_limit-1; end if;
  if p_limit<=0 then raise exception 'Invalid random limit'; end if;
  v_bytes:=public.bf_random_bytes(4);
  v_number:=get_byte(v_bytes,0)::bigint*16777216+get_byte(v_bytes,1)::bigint*65536
    +get_byte(v_bytes,2)::bigint*256+get_byte(v_bytes,3);
  return mod(v_number,p_limit)::integer;
end $$;

do $test$
declare
  v_user uuid:='81700000-0000-0000-0000-000000000001';
  v_catalog uuid;
  v_request uuid;
  v_result jsonb;
  v_retry jsonb;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,'fakimal-finish-receipts@game.test','{"username":"Fakimal Finish Receipts"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,10000)
  on conflict(user_id) do update set balance=excluded.balance;

  update public.bf_fakimal_catalog
  set image_path=null,still_image_path=null,animated_image_path=null;
  insert into public.bf_fakimal_catalog(name,element,power,rarity,complex_ability_id,image_path,created_by,create_request)
  values('Golden Receipt Fakimal','Earth',5,'rare','agile','test/fakimal-golden.webp',v_user,gen_random_uuid())
  returning id into v_catalog;
  perform set_config('test.fakimal_finish_roll','0',true);
  v_request:=gen_random_uuid();
  v_result:=public.bf_buy_fakimal_pack(v_request,'coins',7);
  assert (v_result#>>'{purchase,card,fakimal_catalog_id}')::uuid=v_catalog;
  assert v_result#>>'{purchase,card,rarity}'='rare';
  assert coalesce((v_result#>>'{purchase,card,is_golden}')::boolean,false);
  assert not coalesce((v_result#>>'{purchase,card,is_monochrome}')::boolean,false);
  assert exists(select 1 from public.cards c
    where c.id=(v_result#>>'{purchase,card,id}')::uuid
      and c.fakimal_catalog_id=v_catalog and c.is_golden and not c.is_monochrome);
  v_retry:=public.bf_buy_fakimal_pack(v_request,'coins',7);
  assert v_retry->'purchase'=v_result->'purchase', 'Golden finish must survive purchase replay';

  update public.bf_fakimal_catalog
  set image_path=null,still_image_path=null,animated_image_path=null;
  insert into public.bf_fakimal_catalog(name,element,power,rarity,complex_ability_id,image_path,created_by,create_request)
  values('Monochrome Receipt Fakimal','Water',6,'legendary','predator','test/fakimal-monochrome.webp',v_user,gen_random_uuid())
  returning id into v_catalog;
  perform set_config('test.fakimal_finish_roll','100',true);
  v_result:=public.bf_buy_fakimal_pack(gen_random_uuid(),'coins',7);
  assert (v_result#>>'{purchase,card,fakimal_catalog_id}')::uuid=v_catalog;
  assert v_result#>>'{purchase,card,rarity}'='legendary';
  assert not coalesce((v_result#>>'{purchase,card,is_golden}')::boolean,false);
  assert coalesce((v_result#>>'{purchase,card,is_monochrome}')::boolean,false);
  assert exists(select 1 from public.cards c
    where c.id=(v_result#>>'{purchase,card,id}')::uuid
      and c.fakimal_catalog_id=v_catalog and not c.is_golden and c.is_monochrome);

  update public.bf_fakimal_catalog
  set image_path=null,still_image_path=null,animated_image_path=null;
  insert into public.bf_fakimal_catalog(name,element,power,rarity,complex_ability_id,image_path,created_by,create_request)
  values('Normal Receipt Fakimal','Air',3,'common','shell','test/fakimal-normal.webp',v_user,gen_random_uuid())
  returning id into v_catalog;
  perform set_config('test.fakimal_finish_roll','200',true);
  v_result:=public.bf_buy_fakimal_pack(gen_random_uuid(),'coins',7);
  assert (v_result#>>'{purchase,card,fakimal_catalog_id}')::uuid=v_catalog;
  assert v_result#>>'{purchase,card,rarity}'='common';
  assert not coalesce((v_result#>>'{purchase,card,is_golden}')::boolean,false);
  assert not coalesce((v_result#>>'{purchase,card,is_monochrome}')::boolean,false);
  assert exists(select 1 from public.cards c
    where c.id=(v_result#>>'{purchase,card,id}')::uuid
      and c.fakimal_catalog_id=v_catalog and not c.is_golden and not c.is_monochrome);
end
$test$;

rollback;
