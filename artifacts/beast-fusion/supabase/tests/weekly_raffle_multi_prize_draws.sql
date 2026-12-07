begin;

do $test$
declare
  many_week date;
  few_week date;
  players uuid[]:='{}'::uuid[];
  player_id uuid;
  mythic_id uuid;
  legendary_id uuid;
  trophy_id uuid;
  award record;
  result jsonb;
  settlement_definition text;
  prizes_definition text;
  stored_awards integer;
  stored_coin_events integer;
  stored_raffle_vouchers integer;
  i integer;
begin
  select candidate::date into many_week
  from generate_series(date '2000-01-03',date '2020-12-28',interval '14 days') as weeks(candidate)
  where not exists(
    select 1 from public.bf_weekly_raffle_draws d
    where d.week_start in (candidate::date,candidate::date-7)
  )
  and not exists(
    select 1 from public.bf_weekly_raffle_entries e
    where e.week_start in (candidate::date,candidate::date-7)
  )
  order by random()
  limit 1;
  assert many_week is not null,'The raffle test needs two unused past weeks';
  few_week:=many_week-7;

  settlement_definition:=pg_get_functiondef('public.bf_weekly_raffle_settle()'::regprocedure);
  prizes_definition:=pg_get_functiondef('public.bf_weekly_raffle_prizes()'::regprocedure);
  assert position('bf_random_reward_animal_pool(e.user_id)' in settlement_definition)>0,
    'Raffle winners must only be eligible for cards in their public reward pool';
  assert position('bf_random_reward_animal_pool(winner_id)' in settlement_definition)>0,
    'Raffle card delivery must use the winner-specific public reward pool';
  assert position('bf_random_reward_animal_pool(null)' in prizes_definition)>0,
    'Card prizes are listed as available only when the public reward pool can supply them';

  update public.bf_catalog_presentation set art_only=false where singleton;

  insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
  values
    ('Raffle Mythic QA '||substr(gen_random_uuid()::text,1,6),'Water',7,'mythical','fish',990001)
  returning id into mythic_id;
  insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
  values
    ('Raffle Legendary QA '||substr(gen_random_uuid()::text,1,6),'Air',8,'legendary','bird',990002)
  returning id into legendary_id;

  insert into public.bf_trophy_catalog(name,image_path,active,is_public)
  values('Raffle Trophy QA '||substr(gen_random_uuid()::text,1,6),'catalog/Raffle-Trophy-QA.png',true,true)
  returning id into trophy_id;

  -- Prove exclusive animated art stays out of the raffle pool.
  update public.bf_card_variants
  set active=false
  where active
    and not exclusive
    and (
      lower(coalesce(label,'')) ~ '(^|[^[:alpha:]])animated([^[:alpha:]]|$)'
      or right(lower(coalesce(image_path,'')),4)='.gif'
    );
  insert into public.bf_card_variants(parent_identity,label,image_path,create_request,active,exclusive)
  values('animal:'||mythic_id,'Raffle Exclusive Animated QA','test/exclusive.gif',gen_random_uuid(),true,true);
  result:=public.bf_weekly_raffle_prizes();
  assert result->0->>'key'='custom_card_voucher',
    'The custom-card voucher should be listed as the first raffle prize';
  assert (result->0->>'available')::boolean,
    'The custom-card voucher should always be eligible as a raffle prize';
  assert (select (item->>'available')::boolean=false
    from jsonb_array_elements(result) as x(item) where item->>'key'='animated_variant'),
    'Exclusive animated variants must not make the raffle prize available';

  insert into public.bf_card_variants(parent_identity,label,image_path,create_request,active,exclusive)
  values('animal:'||mythic_id,'Raffle Public Animated QA','test/public.gif',gen_random_uuid(),true,false);
  result:=public.bf_weekly_raffle_prizes();
  assert (select (item->>'available')::boolean=true
    from jsonb_array_elements(result) as x(item) where item->>'key'='animated_variant'),
    'A public animated variant should enable the raffle prize';
  assert jsonb_array_length(result)=12,'The raffle should advertise all twelve prizes';

  for i in 1..15 loop
    player_id:=gen_random_uuid();
    insert into auth.users(id,email,raw_user_meta_data)
    values(player_id,'raffle-'||player_id||'@test.invalid',jsonb_build_object('username','RaffleQA'||i));
    players:=array_append(players,player_id);
    perform set_config('request.jwt.claim.sub',player_id::text,true);
    perform public.initialize_profile();

    if i<=12 then
      insert into public.bf_weekly_raffle_entries(
        week_start,user_id,source,claim_day,request_id,ticket_count
      ) values(many_week,player_id,'daily',many_week+1,gen_random_uuid(),1);
    else
      insert into public.bf_weekly_raffle_entries(
        week_start,user_id,source,claim_day,request_id,ticket_count
      ) values(few_week,player_id,'daily',few_week+1,gen_random_uuid(),1);
    end if;
  end loop;

  perform set_config('request.jwt.claim.role','service_role',true);
  result:=public.bf_weekly_raffle_settle();
  assert (result->>'settled_weeks')::integer=2,'Both eligible past weeks should settle';
  assert (select count(*)=12 from public.bf_weekly_raffle_awards where week_start=many_week),
    'Twelve available prizes should be awarded when twelve unique players entered';
  assert (select count(distinct winner_id)=12 from public.bf_weekly_raffle_awards where week_start=many_week),
    'A player must not win more than once in a week';
  assert (select count(distinct prize_key)=12 from public.bf_weekly_raffle_awards where week_start=many_week),
    'Each listed prize should be awarded once when enough players enter';
  assert (select count(*)=3 from public.bf_weekly_raffle_awards where week_start=few_week),
    'Only three prizes should be awarded when only three players entered';
  assert (select count(distinct winner_id)=3 from public.bf_weekly_raffle_awards where week_start=few_week),
    'The smaller drawing should still have distinct winners';
  assert (select count(*)=1 from public.bf_weekly_raffle_awards
    where week_start=few_week and prize_key='custom_card_voucher' and award_order=1),
    'The first prize should still be awarded when the raffle has fewer entrants than prizes';
  assert (select count(*)=15 from public.bf_inbox_recipients r
    join public.bf_weekly_raffle_awards a on a.message_id=r.message_id
    where a.week_start in (many_week,few_week)),
    'Each raffle prize should produce one Inbox notification';

  assert (select count(*)=2 from public.bf_weekly_raffle_awards a
    join public.bf_coin_events e
      on e.event_key='weekly-raffle:'||a.draw_id::text||':'||a.prize_key
    where a.week_start=many_week
      and a.prize_key in ('coins_100000','coins_10000')
      and e.kind='raffle'
      and e.amount=(a.reward->>'amount')::bigint
      and e.details->>'fixed_coin_reward'='true'),
    'Raffle coin prizes should be delivered at their advertised amounts, without weekend doubling';

  for award in
    select * from public.bf_weekly_raffle_awards where week_start=many_week
  loop
    if award.prize_key in ('mythic_card','legendary_card','golden_card','monochrome_card') then
      assert exists(
        select 1 from public.cards c
        where c.id=(award.reward->>'card_id')::uuid
          and c.owner_id=award.winner_id
          and c.is_golden=(award.reward->>'finish'='golden')
          and c.is_monochrome=(award.reward->>'finish'='monochrome')
      ),'Card raffle rewards must appear in the winner’s collection with the intended finish';
    elsif award.prize_key in ('invaluable_trophy','monochrome_trophy') then
      assert exists(
        select 1 from public.bf_player_trophies t
        where t.user_id=award.winner_id
          and t.trophy_id=(award.reward->>'trophy_id')::uuid
          and (
            (award.prize_key='invaluable_trophy' and t.invaluable_quantity>0)
            or (award.prize_key='monochrome_trophy' and t.monochrome_quantity>0)
          )
      ),'Special trophy prizes must be stored in the winner’s trophy collection';
    elsif award.prize_key='animated_variant' then
      assert exists(
        select 1 from public.bf_variant_ownership v
        where v.user_id=award.winner_id
          and v.variant_id=(award.reward->>'variant_id')::uuid
          and v.copies=1
      ),'The animated variant must be added to the winner’s collection';
    elsif award.prize_key='blessed_crate' then
      assert exists(
        select 1 from public.bf_bible_progress b
        where b.user_id=award.winner_id and b.sealed_crates=1
      ),'A Blessed Crate must be added to the winner’s Bible Hub inventory';
    elsif award.prize_key='mythic_plus_crate' then
      assert exists(
        select 1 from public.bf_crate_inventory c
        where c.user_id=award.winner_id and c.crate_key='mythic_plus' and c.quantity=1
      ),'A Mythic+ Crate must be added to the winner’s unopened crates';
    elsif award.prize_key='custom_card_voucher' then
      assert exists(
        select 1 from public.bf_ranked_custom_requests v
        where v.id=(award.reward->>'voucher_id')::uuid
          and v.user_id=award.winner_id
          and v.source='raffle'
          and v.status='available'
      ),'The first raffle prize must create an available custom-card voucher for its winner';
      assert exists(
        select 1 from public.bf_weekly_raffle_draws d
        where d.id=award.draw_id
          and d.voucher_id=(award.reward->>'voucher_id')::uuid
      ),'The draw should retain the top-prize voucher reference';
      assert exists(
        select 1 from public.bf_inbox_messages m
        where m.id=award.message_id and m.action_path='/ranked#custom-card'
      ),'The voucher notification should lead straight to its proposal form';
    end if;
  end loop;

  select count(*) into stored_raffle_vouchers
  from public.bf_ranked_custom_requests
  where source='raffle' and user_id=any(players);
  select count(*) into stored_awards from public.bf_weekly_raffle_awards;
  select count(*) into stored_coin_events
  from public.bf_coin_events
  where event_key like 'weekly-raffle:%';

  result:=public.bf_weekly_raffle_settle();
  assert (result->>'settled_weeks')::integer=0 and (result->>'awards_created')::integer=0,
    'A retry must not settle a week or award prizes again';
  assert (select count(*)=stored_awards from public.bf_weekly_raffle_awards),
    'A retry must not create duplicate prize rows';
  assert (select count(*)=stored_coin_events from public.bf_coin_events where event_key like 'weekly-raffle:%'),
    'A retry must not credit raffle coins twice';
  assert (select count(*)=stored_raffle_vouchers
    from public.bf_ranked_custom_requests
    where source='raffle' and user_id=any(players)),
    'A retry must not issue duplicate custom-card vouchers';

  perform set_config('request.jwt.claim.sub',players[1]::text,true);
  result:=public.bf_weekly_raffle_state();
  assert jsonb_array_length(result->'prizes')=12,
    'Players should receive the full prize list from raffle state';
  assert result->'last_draw'->>'week_start'=(select max(week_start)::text from public.bf_weekly_raffle_draws),
    'Raffle state should identify the latest draw even when existing history is present';
  assert jsonb_array_length(result->'last_draw'->'awards')=(
    select count(*) from public.bf_weekly_raffle_awards
    where week_start=(result->'last_draw'->>'week_start')::date
  ),'Raffle state should list every prize from its latest draw';

  raise notice 'PASS: weekly raffle awards the custom-card voucher first, gives listed prizes to distinct winners, skips excess prizes, and settles idempotently.';
end
$test$;

rollback;
