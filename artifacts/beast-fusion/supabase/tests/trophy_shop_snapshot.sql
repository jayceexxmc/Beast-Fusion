\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_machine uuid:=gen_random_uuid();
  v_trophy uuid;
  v_last_trophy uuid;
  v_private_trophy uuid:=gen_random_uuid();
  v_inactive_trophy uuid:=gen_random_uuid();
  v_state jsonb;
  v_summary jsonb;
  v_first_page jsonb;
  v_second_page jsonb;
  v_standard_owned integer;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,v_user::text||'@trophy-shop-snapshot.test',
    jsonb_build_object('username','TrophySnapshot'||left(v_user::text,8)));
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();

  insert into public.bf_trophy_machines(id,name,roll_cost,image_path,active,sort_order)
  values(v_machine,'Trophy Snapshot '||left(v_machine::text,8),2000,null,true,990);

  for i in 1..10 loop
    v_trophy:=gen_random_uuid();
    insert into public.bf_trophy_catalog(
      id,name,image_path,active,is_public,machine_id,created_at
    )
    values(
      v_trophy,
      'Snapshot trophy '||i||' '||left(v_trophy::text,8),
      'catalog/'||replace(v_trophy::text,'-','')||'.png',
      true,true,v_machine,clock_timestamp()+i*interval '1 second'
    );
    if i=1 then
      insert into public.bf_player_trophies(
        user_id,trophy_id,quantity,invaluable_quantity,monochrome_quantity
      ) values(v_user,v_trophy,3,1,1);
    elsif i=2 then
      insert into public.bf_player_trophies(
        user_id,trophy_id,quantity,invaluable_quantity,monochrome_quantity
      ) values(v_user,v_trophy,1,0,1);
    end if;
    if i=10 then v_last_trophy:=v_trophy; end if;
  end loop;

  insert into public.bf_trophy_catalog(
    id,name,image_path,active,is_public,owner_id,machine_id
  ) values(
    v_private_trophy,
    'Private snapshot trophy '||left(v_private_trophy::text,8),
    'catalog/'||replace(v_private_trophy::text,'-','')||'.png',
    true,false,v_user,v_machine
  );
  insert into public.bf_trophy_catalog(
    id,name,image_path,active,is_public,machine_id
  ) values(
    v_inactive_trophy,
    'Inactive snapshot trophy '||left(v_inactive_trophy::text,8),
    'catalog/'||replace(v_inactive_trophy::text,'-','')||'.png',
    false,true,v_machine
  );

  v_state:=public.bf_trophy_shop_snapshot();
  assert not (v_state ? 'catalog'),'The lightweight shop snapshot must not return the full trophy catalog';
  assert not (v_state ? 'owned'),'The lightweight shop snapshot must not return the full owned-trophy list';
  assert not (v_state ? 'favorite_ids'),'The shop snapshot must omit collection-only favorites';

  select item into v_summary
  from jsonb_array_elements(v_state->'catalog_counts') item
  where item->>'machine_id'=v_machine::text;
  assert (v_summary->>'available_count')::integer=10,
    'The snapshot count must exclude private and inactive trophies';
  assert (v_summary->>'standard_collected_count')::integer=1,
    'The snapshot progress must count Standard copies, not only special finishes';

  v_first_page:=public.bf_trophy_machine_prize_page(v_machine,0);
  v_second_page:=public.bf_trophy_machine_prize_page(v_machine,1);
  assert (v_first_page->>'total_count')::integer=10,'Each page must report the selected machine’s total prize count';
  assert jsonb_array_length(v_first_page->'items')=9,'The first page must be bounded to nine prizes';
  assert jsonb_array_length(v_second_page->'items')=1,'The second page must contain only the remaining prize';
  assert v_first_page#>>'{items,0,id}'=v_last_trophy::text,'Prizes must be ordered newest first';
  assert (v_first_page#>>'{items,0,quantity}')::integer=0,'Page items must include lightweight ownership counts';

  select count(*)::integer into v_standard_owned
  from jsonb_array_elements(v_first_page->'items') item
  where (item->>'quantity')::integer
      - (item->>'invaluable_quantity')::integer
      - (item->>'monochrome_quantity')::integer > 0;
  assert v_standard_owned=0,'The first page must not report ownership for prizes on later pages';
  select count(*)::integer into v_standard_owned
  from jsonb_array_elements(v_second_page->'items') item
  where (item->>'quantity')::integer
      - (item->>'invaluable_quantity')::integer
      - (item->>'monochrome_quantity')::integer > 0;
  assert v_standard_owned=1,'The prize page must report the player’s Standard trophy progress';
end
$test$;

rollback;
