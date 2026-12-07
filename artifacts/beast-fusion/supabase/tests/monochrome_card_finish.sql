\set ON_ERROR_STOP on
begin;

-- Each simulated card pull is assigned a deterministic value in the
-- 10,000-point finish range.
create or replace function public.bf_random_int(p_limit integer)
returns integer language plpgsql volatile as $random$
begin
  if p_limit=10000 then return coalesce(nullif(current_setting('test.card_finish_roll',true),''),'9999')::integer; end if;
  return greatest(0,p_limit-1);
end
$random$;

do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_recipient uuid:=gen_random_uuid();
  v_listing_id uuid;
  v_regular public.cards;
  v_golden public.cards;
  v_monochrome public.cards;
  v_regular_copies integer;
  v_existing_monochrome_copies integer;
  v_breed_result jsonb;
  v_breed_task uuid;
  v_finish_roll integer;
  v_expect_golden boolean;
  v_stamp timestamptz;
begin
  perform set_config('test.card_finish_roll','9999',true);
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,v_user::text||'@monochrome.test','{"username":"MonochromeCardQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();

  select * into v_regular from public.cards
    where owner_id=v_user and category='Animal' and copies>0 and not is_golden and not is_monochrome
    order by id limit 1;
  assert v_regular.id is not null;
  update public.cards set rarity='common' where id=v_regular.id returning * into v_regular;
  v_regular_copies:=v_regular.copies;

  -- 99 is the last Golden outcome; 100 begins Monochrome.
  perform set_config('test.card_finish_roll','99',true);
  update public.cards set copies=copies+1 where id=v_regular.id;
  select * into v_golden from public.cards
    where owner_id=v_user and source_catalog_id is not distinct from v_regular.source_catalog_id
      and is_golden and not is_monochrome and name=v_regular.name and category=v_regular.category;
  assert v_golden.id is not null and v_golden.copies=1;
  assert (select copies=v_regular_copies from public.cards where id=v_regular.id);

  perform set_config('test.card_finish_roll','100',true);
  update public.cards set copies=copies+1 where id=v_regular.id;
  select * into v_monochrome from public.cards
    where owner_id=v_user and source_catalog_id is not distinct from v_regular.source_catalog_id
      and is_monochrome and not is_golden and name=v_regular.name and category=v_regular.category;
  assert v_monochrome.id is not null and v_monochrome.copies=1;
  assert (select copies=v_regular_copies from public.cards where id=v_regular.id);

  -- 199 is the last Monochrome outcome; 200 returns to the ordinary stack.
  perform set_config('test.card_finish_roll','199',true);
  update public.cards set copies=copies+1 where id=v_regular.id;
  assert (select copies=2 from public.cards where id=v_monochrome.id);
  perform set_config('test.card_finish_roll','200',true);
  update public.cards set copies=copies+1 where id=v_golden.id;
  assert (select copies=v_regular_copies+1 from public.cards where id=v_regular.id);
  assert (select copies=1 from public.cards where id=v_golden.id);
  assert (select copies=2 from public.cards where id=v_monochrome.id);

  assert position('is_monochrome' in pg_get_functiondef(
    'public.bf_trade_settle(uuid,uuid,boolean,uuid)'::regprocedure))>0;
  assert exists(select 1 from pg_indexes where schemaname='public'
    and indexname='bf_owned_catalog_animal' and indexdef ilike '%is_monochrome%');

  insert into auth.users(id,email,raw_user_meta_data)
  values(v_recipient,v_recipient::text||'@monochrome.test','{"username":"MonochromeTradeQA"}');
  select coalesce(sum(copies),0) into v_existing_monochrome_copies
    from public.cards where owner_id=v_recipient
      and source_catalog_id is not distinct from v_monochrome.source_catalog_id
      and is_monochrome and not is_golden;
  insert into public.bf_trade_listings(seller_id,title,buyer_id)
  values(v_user,'Monochrome finish test',v_recipient) returning id into v_listing_id;
  insert into public.bf_trade_escrow(listing_id,owner_id,asset_type,asset_id,quantity,snapshot)
  values(v_listing_id,v_user,'card',v_monochrome.id::text,1,to_jsonb(v_monochrome));
  perform public.bf_trade_settle(v_listing_id,null,true,null);
  assert (select coalesce(sum(copies),0)=v_existing_monochrome_copies+1
    from public.cards where owner_id=v_recipient
      and source_catalog_id is not distinct from v_monochrome.source_catalog_id
      and is_monochrome and not is_golden);

  -- Force both finish boundaries through actual standard breeding claims.
  -- Each awarded copy uses the same mutually exclusive 1% / 1% roll as crates.
  insert into public.bf_care_wallets(user_id,food,fusion_cells)
  values(v_user,1000,0)
  on conflict(user_id) do update set food=excluded.food;
  -- Trade settlement suppresses pulls for its remaining transaction, so reset
  -- that transaction-local flag before simulating an ordinary breeding claim.
  perform set_config('bf.golden_roll_suppressed','off',true);
  perform public.bf_care_action('select',jsonb_build_object(
    'request_id',gen_random_uuid(),'card_id',v_regular.id));
  for v_finish_roll,v_expect_golden in
    select * from (values (99,true),(100,false)) as outcomes(roll,is_golden)
  loop
    v_breed_result:=public.bf_care_action('prepare_breed',jsonb_build_object(
      'request_id',gen_random_uuid()));
    select id into v_breed_task from public.bf_care_breeding where user_id=v_user;
    assert v_breed_task is not null;
    v_breed_result:=public.bf_care_action('start_breed',jsonb_build_object(
      'request_id',gen_random_uuid(),'task_id',v_breed_task));
    v_stamp:=clock_timestamp()-interval '6 hours 1 second';
    update public.bf_care_breeding
      set started_at=v_stamp,ends_at=v_stamp+interval '6 hours'
      where user_id=v_user and id=v_breed_task;
    perform set_config('test.card_finish_roll',v_finish_roll::text,true);
    v_breed_result:=public.bf_care_action('claim_breed',jsonb_build_object(
      'request_id',gen_random_uuid(),'task_id',v_breed_task));
    assert v_breed_result#>>'{event,kind}'='breeding';
    assert (v_breed_result#>>'{event,duplicates}')::integer=1;
    if v_expect_golden then
      assert (select coalesce(sum(copies),0)=2 from public.cards
        where owner_id=v_user and source_catalog_id is not distinct from v_regular.source_catalog_id
          and name=v_regular.name and category=v_regular.category
          and is_golden and not is_monochrome);
    else
      assert (select coalesce(sum(copies),0)=3 from public.cards
        where owner_id=v_user and source_catalog_id is not distinct from v_regular.source_catalog_id
          and name=v_regular.name and category=v_regular.category
          and is_monochrome and not is_golden);
    end if;
  end loop;
  assert (select copies=v_regular_copies+1 from public.cards where id=v_regular.id),
    'Golden and Monochrome breeding rolls should split awarded copies from the ordinary stack.';
  raise notice 'PASS: Golden and Monochrome each have a 1%% non-overlapping pull chance; ordinary cards keep separate stacks and trades preserve finishes.';
end
$test$;

rollback;
