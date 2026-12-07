\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_start jsonb;
  v_run uuid;
  v_deck uuid[];
  v_bad_deck uuid[];
  v_card_modifiers jsonb;
  v_error text;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable test DB required';
  end if;
  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'roguelite-deck-rules-'||v_user||'@test.invalid','{"username":"RogueDeckRulesQA"}');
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
  if cardinality(v_deck)<>16 then raise exception 'The starting deck must contain sixteen cards'; end if;
  if (select deck_rules_version from public.bf_complex_roguelite_runs where id=v_run)<>1 then
    raise exception 'New runs must use server-enforced deck rules';
  end if;
  perform public.bf_roguelite_validate_deck(v_run,v_deck);

  v_bad_deck:=v_deck;
  v_bad_deck[16]:=v_bad_deck[1];
  begin
    perform public.bf_roguelite_validate_deck(v_run,v_bad_deck);
    raise exception 'Expected a duplicate-card rejection.';
  exception when others then
    get stacked diagnostics v_error=message_text;
    if v_error not like '%cannot contain duplicate cards%' then raise; end if;
  end;

  select jsonb_object_agg(card_id::text,jsonb_build_object(
    'rarity',case
      when position<=5 then 'common'
      when position<=10 then 'rare'
      when position<=13 then 'uncommon'
      else 'epic'
    end
  ))
  into v_card_modifiers
  from unnest(v_deck) with ordinality deck(card_id,position);
  update public.bf_complex_roguelite_runs
  set card_modifiers=v_card_modifiers,battles_won=0
  where id=v_run;
  perform public.bf_roguelite_validate_deck(v_run,v_deck);

  update public.bf_complex_roguelite_runs set battles_won=10 where id=v_run;
  begin
    perform public.bf_roguelite_validate_deck(v_run,v_deck);
    raise exception 'Expected a rejection for two rarity bonus tiers.';
  exception when others then
    get stacked diagnostics v_error=message_text;
    if v_error not like '%Only one rarity may use the extra deck slot%' then raise; end if;
  end;
  update public.bf_complex_roguelite_runs
  set card_modifiers=jsonb_set(
    card_modifiers,
    array[(deck_card_ids[10])::text],
    '{"rarity":"epic"}'::jsonb,
    true
  )
  where id=v_run;
  perform public.bf_roguelite_validate_deck(v_run,v_deck);

  select jsonb_object_agg(card_id::text,jsonb_build_object(
    'rarity',case
      when position<=4 then 'common'
      when position<=7 then 'uncommon'
      when position<=10 then 'rare'
      when position<=13 then 'epic'
      else 'legendary'
    end
  ))
  into v_card_modifiers
  from unnest(v_deck) with ordinality deck(card_id,position);
  update public.bf_complex_roguelite_runs
  set card_modifiers=v_card_modifiers,battles_won=20
  where id=v_run;
  perform public.bf_roguelite_validate_deck(v_run,v_deck);

  select jsonb_object_agg(card_id::text,jsonb_build_object(
    'rarity',case
      when position<=4 then 'common'
      when position<=8 then 'uncommon'
      when position<=10 then 'rare'
      when position<=13 then 'epic'
      else 'legendary'
    end
  ))
  into v_card_modifiers
  from unnest(v_deck) with ordinality deck(card_id,position);
  update public.bf_complex_roguelite_runs
  set card_modifiers=v_card_modifiers
  where id=v_run;
  begin
    perform public.bf_roguelite_validate_deck(v_run,v_deck);
    raise exception 'Expected a rejection for two late-run rarity bonus tiers.';
  exception when others then
    get stacked diagnostics v_error=message_text;
    if v_error not like '%Only one rarity may use the extra deck slot%' then raise; end if;
  end;

  select jsonb_object_agg(card_id::text,jsonb_build_object(
    'rarity',case when position<=3 then 'mythical'
      when position<=7 then 'common'
      when position<=10 then 'uncommon'
      when position<=13 then 'rare'
      else 'epic'
    end
  ))
  into v_card_modifiers
  from unnest(v_deck) with ordinality deck(card_id,position);
  update public.bf_complex_roguelite_runs
  set card_modifiers=v_card_modifiers,battles_won=0
  where id=v_run;
  begin
    perform public.bf_roguelite_validate_deck(v_run,v_deck);
    raise exception 'Expected the standard two-Mythical deck limit.';
  exception when others then
    get stacked diagnostics v_error=message_text;
    if v_error not like '%at most 2 Mythical cards%' then raise; end if;
  end;

  -- A player can still use an unedited, pre-migration run while legacy cards
  -- are grandfathered. Once they save an edited deck, validation is enabled.
  update public.bf_complex_roguelite_runs
  set deck_rules_version=0,card_modifiers='{}'::jsonb,battles_won=0
  where id=v_run;
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.bf_roguelite_action(gen_random_uuid(),'edit_deck',jsonb_build_object('card_ids',to_jsonb(v_deck)));
  if (select deck_rules_version from public.bf_complex_roguelite_runs where id=v_run)<>1 then
    raise exception 'Saving a valid edited deck must turn on server deck validation';
  end if;
end
$test$;
rollback;
