\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_start jsonb;
  v_run uuid;
  v_deck uuid[];
  v_modifiers jsonb;
  v_error text;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable test DB required';
  end if;
  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'roguelite-myth-limit-'||v_user||'@test.invalid','{"username":"RogueMythLimitQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,3000)
    on conflict(user_id) do update set balance=3000;

  v_start:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_start->'run'->>'id')::uuid;
  select array_agg((card->>'id')::uuid order by position)
  into v_deck
  from jsonb_array_elements(v_start->'draft_pack') with ordinality draft(card,position);

  -- Three Mythicals are valid without using the rarity bonus.
  select jsonb_object_agg(card_id::text,jsonb_build_object(
    'rarity',case
      when position<=3 then 'mythical'
      when position<=7 then 'common'
      when position<=10 then 'uncommon'
      when position<=13 then 'rare'
      else 'epic'
    end
  ))
  into v_modifiers
  from unnest(v_deck) with ordinality deck(card_id,position);
  update public.bf_complex_roguelite_runs
  set card_modifiers=v_modifiers,battles_won=0
  where id=v_run;
  perform public.bf_roguelite_validate_deck(v_run,v_deck);

  -- Four Mythicals use the bonus even while the general rarity cap is higher.
  select jsonb_object_agg(card_id::text,jsonb_build_object(
    'rarity',case
      when position<=4 then 'mythical'
      when position<=7 then 'common'
      when position<=10 then 'uncommon'
      when position<=13 then 'rare'
      else 'epic'
    end
  ))
  into v_modifiers
  from unnest(v_deck) with ordinality deck(card_id,position);
  update public.bf_complex_roguelite_runs
  set card_modifiers=v_modifiers,battles_won=20
  where id=v_run;
  perform public.bf_roguelite_validate_deck(v_run,v_deck);

  -- Mythical's bonus cannot be combined with another rarity's bonus.
  select jsonb_object_agg(card_id::text,jsonb_build_object(
    'rarity',case
      when position<=4 then 'mythical'
      when position<=10 then 'common'
      when position<=13 then 'rare'
      else 'epic'
    end
  ))
  into v_modifiers
  from unnest(v_deck) with ordinality deck(card_id,position);
  update public.bf_complex_roguelite_runs
  set card_modifiers=v_modifiers,battles_won=0
  where id=v_run;
  begin
    perform public.bf_roguelite_validate_deck(v_run,v_deck);
    raise exception 'Expected the Mythical and Common bonus tiers to conflict.';
  exception when others then
    get stacked diagnostics v_error=message_text;
    if v_error not like '%Only one rarity may use the extra deck slot%' then raise; end if;
  end;

  -- A fifth Mythical is never allowed, even when the general rarity limit is five.
  select jsonb_object_agg(card_id::text,jsonb_build_object(
    'rarity',case
      when position<=5 then 'mythical'
      when position<=9 then 'common'
      when position<=13 then 'rare'
      else 'epic'
    end
  ))
  into v_modifiers
  from unnest(v_deck) with ordinality deck(card_id,position);
  update public.bf_complex_roguelite_runs
  set card_modifiers=v_modifiers,battles_won=0
  where id=v_run;
  begin
    perform public.bf_roguelite_validate_deck(v_run,v_deck);
    raise exception 'Expected a fifth Mythical to be rejected.';
  exception when others then
    get stacked diagnostics v_error=message_text;
    if v_error not like '%at most 4 Mythical cards%' then raise; end if;
  end;
end
$test$;
rollback;
