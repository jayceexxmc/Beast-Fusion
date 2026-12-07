begin;
select set_config('bf.golden_roll_suppressed','on',true);

do $test$
declare
  uid uuid:=gen_random_uuid();
  preexisting_uid uuid:='10e10000-0000-0000-0000-000000000001';
  result jsonb;
  baseline_common bigint;
  baseline_cards bigint;
  baseline_rarity_cards bigint;
begin
  if exists(select 1 from public.profiles p where p.id=preexisting_uid)
    and exists(select 1 from public.cards c where c.owner_id=preexisting_uid) then
    assert (
      select count(*)=(
        select count(*) from public.cards c
        where c.owner_id=preexisting_uid
          and lower(c.rarity)=any(array['common','uncommon','rare','epic','legendary','mythical']::text[])
      )
      from public.bf_quest_events e
      where e.user_id=preexisting_uid
        and e.event_kind='card_rarity_collected'
        and e.event_key like 'card-rarity-baseline:%'
    ),'Existing owned cards receive exactly one rarity baseline record each';
    assert (
      (select coalesce(sum(c.copies),0) from public.cards c
       where c.owner_id=preexisting_uid
         and lower(c.rarity)=any(array['common','uncommon','rare','epic','legendary','mythical']::text[]))
      =
      (select coalesce(sum(e.amount),0) from public.bf_quest_events e
       where e.user_id=preexisting_uid and e.event_kind='card_rarity_collected')
    ),'The rarity baseline equals the current owned card copies';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
  values(uid,'quest-rarity-bible-'||uid||'@test.invalid',jsonb_build_object('username','QuestRarityBibleQA'));
  perform set_config('request.jwt.claim.sub',uid::text,true);
  perform public.initialize_profile();
  baseline_common:=public.bf_quest_progress(uid,'card_rarity_gain','common',null,null);
  baseline_cards:=public.bf_quest_progress(uid,'card_gain',null,null,null);
  select coalesce(sum(e.amount),0) into baseline_rarity_cards
  from public.bf_quest_events e
  where e.user_id=uid and e.event_kind='card_rarity_collected';

  -- The first target is rarity-scaled. Updating copies must count only the new copies.
  insert into public.cards(owner_id,name,element,power,category,rarity,copies)
  values(uid,'Quest Common Fixture','Earth',1,'Animal','common',48);
  update public.cards set copies=50 where owner_id=uid and name='Quest Common Fixture';
  insert into public.cards(owner_id,name,element,power,category,rarity,copies)
  values
    (uid,'Quest Uncommon Fixture','Air',1,'Animal','uncommon',25),
    (uid,'Quest Rare Fixture','Water',1,'Animal','rare',10),
    (uid,'Quest Epic Fixture','Earth',1,'Animal','epic',5),
    (uid,'Quest Legendary Fixture','Air',1,'Animal','legendary',3),
    (uid,'Quest Mythical Fixture','Water',1,'Animal','mythical',1);

  assert (
    select count(*)=6
      and bool_and((q->>'completed')::boolean)
    from jsonb_array_elements(public.bf_quest_state()) as quests(q)
    where q->>'id' like 'cards_rarity:%'
  ),'All six rarity milestones appear and accept newly collected copies';
  assert (
    select (q->>'target')::integer=50 and (q->>'progress')::bigint>=baseline_common+50
    from jsonb_array_elements(public.bf_quest_state()) as quests(q)
    where q->>'id'='cards_rarity:common'
  ),'The common rarity milestone counts collected copies, including copy increases';
  assert public.bf_quest_progress(uid,'card_gain',null,null,null)-baseline_cards=
    (select coalesce(sum(e.amount),0)-baseline_rarity_cards
     from public.bf_quest_events e
     where e.user_id=uid and e.event_kind='card_rarity_collected'),
    'Rarity-specific events mirror captured card gains without double-counting generic card progress';
  assert (
    select (q->>'target')::integer=1 and (q->>'progress')::integer>=1
    from jsonb_array_elements(public.bf_quest_state()) as quests(q)
    where q->>'id'='cards_rarity:mythical'
  ),'The mythical milestone uses its first rarity-scaled target';

  result:=public.bf_quest_claim('cards_rarity:common','lifetime');
  assert (result->>'coins')::integer=500 and (result->>'account_xp')::integer=500,
    'Lifelong rarity milestones award 500 coins and 500 account XP';
  assert result->>'variant_reward' is null,
    'The first rarity milestone does not receive the fifth-milestone bonus';

  insert into public.bf_devotional_completions(user_id,devotional_id,ordinal,title,receipt)
  select uid,gen_random_uuid(),n,'Quest Devotional Fixture '||n,'{}'::jsonb
  from generate_series(1,5) n;
  assert (
    select (q->>'target')::integer=1 and (q->>'progress')::integer=5
    from jsonb_array_elements(public.bf_quest_state()) as quests(q)
    where q->>'id'='devotionals_completed'
  ),'Published and generated completions share the unique devotional milestone counter';
  perform public.bf_quest_claim('devotionals_completed','lifetime');
  assert (
    select (q->>'target')::integer=5 and (q->>'progress')::integer=5
    from jsonb_array_elements(public.bf_quest_state()) as quests(q)
    where q->>'id'='devotionals_completed'
  ),'Devotional milestones advance to the next cumulative threshold after a claim';
  perform public.bf_quest_claim('devotionals_completed','lifetime');

  insert into public.bf_bible_progress(user_id,reading_total_seconds)
  values(uid,1799);
  assert (
    select (q->>'target')::integer=10 and (q->>'progress')::integer=29
    from jsonb_array_elements(public.bf_quest_state()) as quests(q)
    where q->>'id'='bible_reading_minutes'
  ),'Bible reading progress uses server-recorded full minutes';
  perform public.bf_quest_claim('bible_reading_minutes','lifetime');
  update public.bf_bible_progress set reading_total_seconds=1800 where user_id=uid;
  assert (
    select (q->>'target')::integer=30 and (q->>'progress')::integer=30
    from jsonb_array_elements(public.bf_quest_state()) q
    where q->>'id'='bible_reading_minutes'
  ),'Reading milestones advance to the next minute threshold after a claim';
  perform public.bf_quest_claim('bible_reading_minutes','lifetime');

  assert (
    select count(*)=1
    from public.bf_quest_claims
    where user_id=uid and period='lifetime' and quest_id='cards_rarity:common'
  ),'Rarity quest claims are stored under their own lifelong milestone identity';
  assert (
    select count(*)=4
    from public.bf_quest_claims
    where user_id=uid and period='lifetime' and quest_id in ('devotionals_completed','bible_reading_minutes')
  ),'Reading and devotional rewards are claimed once per completed milestone';

  raise notice 'PASS: lifelong goals cover all six card rarities, unique devotional completions, server-recorded Bible reading minutes, cumulative thresholds, and existing quest rewards.';
end
$test$;

rollback;
