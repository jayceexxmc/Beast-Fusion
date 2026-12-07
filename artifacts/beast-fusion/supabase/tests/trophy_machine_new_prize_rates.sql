\set ON_ERROR_STOP on
begin;

do $distribution$
declare
  v_guarantee_count integer;
  v_monochrome_form_count integer;
  v_invaluable_form_count integer;
begin
  perform setseed(0.417);
  select count(*) into v_guarantee_count
  from generate_series(1,1000)
  where public.bf_trophy_new_rate_roll();
  assert v_guarantee_count between 650 and 750,
    'The separate new-trophy roll should occur about 70% of the time';

  perform setseed(0.719);
  select count(*) filter (where form_roll>=0.05 and form_roll<0.10),
         count(*) filter (where form_roll<0.05)
    into v_monochrome_form_count,v_invaluable_form_count
  from (
    select public.bf_trophy_form_random() as form_roll
    from generate_series(1,2000)
  ) rolls;
  assert v_monochrome_form_count between 60 and 140,
    'The new form odds should reserve about 5% for Monochrome';
  assert v_invaluable_form_count between 60 and 140,
    'The Invaluable form should remain at 5%';
end
$distribution$;

create or replace function public.bf_trophy_new_rate_roll()
returns boolean
language sql
volatile
security definer
set search_path=public,pg_temp
as $$ select coalesce(nullif(current_setting('test.trophy_new_rate',true),''),'false')::boolean $$;

create or replace function public.bf_trophy_form_random()
returns double precision
language sql
volatile
security definer
set search_path=public,pg_temp
as $$ select coalesce(nullif(current_setting('test.trophy_form_roll',true),''),'0.5')::double precision $$;

do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_active_machine uuid:=gen_random_uuid();
  v_retired_machine uuid:=gen_random_uuid();
  v_owned_trophy uuid:=gen_random_uuid();
  v_new_trophy uuid:=gen_random_uuid();
  v_retired_trophy uuid:=gen_random_uuid();
  v_paid_new jsonb;
  v_paid_fallback jsonb;
  v_free_monochrome jsonb;
  v_retired_new jsonb;
  v_retired_fallback jsonb;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,v_user::text||'@trophy-new-rate.test','{"username":"TrophyNewRateQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  perform public.bf_trophy_set_spotlight_enabled(false);

  insert into public.bf_wallets(user_id,balance,updated_at)
  values(v_user,100,clock_timestamp())
  on conflict(user_id) do update set balance=excluded.balance,updated_at=clock_timestamp();
  insert into public.bf_trophy_wars_gems(user_id,balance)
  values(v_user,100) on conflict(user_id) do update set balance=excluded.balance;

  insert into public.bf_trophy_machines(id,name,roll_cost,active,sort_order)
  values
    (v_active_machine,'New Rate Active '||left(v_active_machine::text,8),1,true,990),
    (v_retired_machine,'New Rate Retired '||left(v_retired_machine::text,8),1,false,991);
  insert into public.bf_trophy_catalog(id,name,image_path,active,is_public,machine_id)
  values
    (v_owned_trophy,'Owned Rate Trophy','catalog/owned-rate-trophy.png',true,true,v_active_machine),
    (v_new_trophy,'Unowned Rate Trophy','catalog/unowned-rate-trophy.png',true,true,v_active_machine),
    (v_retired_trophy,'Retired New Rate Trophy','catalog/retired-new-rate-trophy.png',true,true,v_retired_machine);
  insert into public.bf_player_trophies(
    user_id,trophy_id,quantity,invaluable_quantity,monochrome_quantity
  )
  values(v_user,v_owned_trophy,1,0,0);

  perform set_config('test.trophy_new_rate','true',true);
  perform set_config('test.trophy_form_roll','0.5',true);
  v_paid_new:=public.bf_trophy_buy(gen_random_uuid(),v_active_machine);
  assert v_paid_new #>> '{trophy,id}'=v_new_trophy::text
    and v_paid_new->>'duplicate'='false'
    and v_paid_new->>'invaluable'='false'
    and v_paid_new->>'monochrome'='false',
    'A guaranteed-new paid roll should choose a never-owned trophy with the Standard form';

  v_paid_fallback:=public.bf_trophy_buy(gen_random_uuid(),v_active_machine);
  assert v_paid_fallback->>'duplicate'='true',
    'When the machine has no unowned trophy IDs, a paid roll should fall back to a duplicate';

  perform set_config('test.trophy_form_roll','0.07',true);
  v_free_monochrome:=public.bf_trophy_free_roll(gen_random_uuid(),v_active_machine);
  assert v_free_monochrome->>'monochrome'='true'
    and v_free_monochrome->>'invaluable'='false',
    'Free rolls should use the updated 5% Monochrome form range';

  perform set_config('test.trophy_form_roll','0.02',true);
  v_retired_new:=public.bf_trophy_buy_retired(gen_random_uuid(),v_retired_machine,'gems');
  assert v_retired_new #>> '{trophy,id}'=v_retired_trophy::text
    and v_retired_new->>'duplicate'='false'
    and v_retired_new->>'invaluable'='true',
    'A guaranteed-new retired roll should preserve the Invaluable form odds';
  v_retired_fallback:=public.bf_trophy_buy_retired(gen_random_uuid(),v_retired_machine,'gems');
  assert v_retired_fallback->>'duplicate'='true',
    'Retired rolls should fall back to duplicates after all trophy IDs are owned';

  assert not has_function_privilege('authenticated','public.bf_trophy_new_rate_roll()','EXECUTE')
    and not has_function_privilege('authenticated','public.bf_trophy_pick_unowned(uuid,uuid,uuid)','EXECUTE'),
    'Internal selection helpers must not be callable directly by players';
end
$test$;

rollback;
