begin;
do $$ begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable database required';
  end if;
end $$;

select set_config('bf.golden_roll_suppressed','on',true);

do $test$
declare
  u uuid:=gen_random_uuid();
  golden_id uuid;
  monochrome_id uuid;
  plain_a uuid;
  plain_b uuid;
  blocked boolean;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(u,u::text||'@fusion-finish.test','{"username":"FusionFinishQA"}');
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.bf_care_tick();
  update public.bf_care_wallets set fusion_cells=20 where user_id=u;

  insert into public.cards(owner_id,name,element,power,category,copies,is_golden)
  values(u,'Golden ingredient','Air',3,'Animal',2,true)
  returning id into golden_id;
  insert into public.cards(owner_id,name,element,power,category,copies,is_monochrome)
  values(u,'Monochrome ingredient','Water',4,'Animal',2,true)
  returning id into monochrome_id;
  insert into public.cards(owner_id,name,element,power,category,copies)
  values(u,'Plain ingredient A','Air',2,'Animal',2)
  returning id into plain_a;
  insert into public.cards(owner_id,name,element,power,category,copies)
  values(u,'Plain ingredient B','Earth',5,'Animal',2)
  returning id into plain_b;

  blocked:=false;
  begin
    insert into public.cards(owner_id,name,element,power,category,recipe)
    values(u,'Golden ingredient fusion','Water',1,'Fusion',
      jsonb_build_object('parents',jsonb_build_array(golden_id,plain_a)));
  exception when check_violation then
    blocked:=true;
  end;
  assert blocked, 'Golden cards must be rejected as fusion ingredients';

  blocked:=false;
  begin
    insert into public.cards(owner_id,name,element,power,category,recipe)
    values(u,'Monochrome ingredient fusion','Earth',1,'Fusion',
      jsonb_build_object('parents',jsonb_build_array(monochrome_id,plain_a)));
  exception when check_violation then
    blocked:=true;
  end;
  assert blocked, 'Monochrome cards must be rejected as fusion ingredients';

  insert into public.cards(owner_id,name,element,secondary_element,power,category,recipe)
  values(u,'Plain fusion','Air','Earth',0,'Fusion',
    jsonb_build_object('parents',jsonb_build_array(plain_a,plain_b)));
  assert exists(select 1 from public.cards where owner_id=u and name='Plain fusion'),
    'Standard cards must remain eligible fusion ingredients';
  raise notice 'PASS Golden and Monochrome ingredients are blocked while standard cards remain eligible.';
end
$test$;

rollback;
