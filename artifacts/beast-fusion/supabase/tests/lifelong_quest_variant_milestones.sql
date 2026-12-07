begin;
select set_config('bf.golden_roll_suppressed','on',true);

do $test$
declare
  uid uuid:=gen_random_uuid();
  animal_id uuid;
  variant_id uuid;
  result jsonb;
  step integer;
  token_count integer;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(uid,'quest-variant-'||uid||'@test.invalid',jsonb_build_object('username','QuestVariantQA'));
  perform set_config('request.jwt.claim.sub',uid::text,true);
  perform public.initialize_profile();

  select id into animal_id from public.bf_animal_catalog
   where not coalesce(public.bf_catalog_retired('animal:'||id::text),false)
   order by id limit 1;
  if animal_id is null then raise exception 'Test needs one active catalog animal';end if;

  insert into public.bf_card_variants(parent_identity,label,image_path,active,created_by,create_request)
  values('animal:'||animal_id::text,'Quest Test '||left(uid::text,8),
    'test/quest-variant.png',true,uid,gen_random_uuid())
  returning id into variant_id;
  if not exists(select 1 from public.bf_crate_variant_pool where id=variant_id) then
    raise exception 'Test variant is not in the eligible variant pool';
  end if;

  insert into public.bf_quest_events(user_id,event_key,event_kind,dimension,amount,occurred_at)
  values(uid,'quest-variant-cards:'||uid::text,'cards_collected','',250,clock_timestamp());

  for step in 1..5 loop
    result:=public.bf_quest_claim('cards_collected','lifetime');
    if step<5 then
      assert result->'variant_reward' is null,
        'The first four milestones must not grant a variant bonus';
    else
      assert result->'variant_reward'->>'kind' in ('variant','variant_token'),
        'The fifth milestone grants an unowned variant or the existing token fallback';
      if result->'variant_reward'->>'kind'='variant' then
        assert result#>>'{variant_reward,variant,id}' is not null,
          'Variant bonus includes its card identity';
        assert exists(
          select 1 from public.bf_variant_ownership o
          where o.user_id=uid and o.variant_id=(result#>>'{variant_reward,variant,id}')::uuid
            and o.copies=1
        ),'The awarded variant is added to the player collection';
      else
        assert (select variant_tokens from public.bf_ranked_inventory where user_id=uid)=1,
          'No eligible unowned variants awards one Variant Token';
      end if;
    end if;
  end loop;

  assert (select count(*)=5 from public.bf_quest_claims
    where user_id=uid and period='lifetime' and quest_id='cards_collected'),
    'Five completed milestones create five claim receipts';

  token_count:=coalesce((select variant_tokens from public.bf_ranked_inventory where user_id=uid),0);
  begin
    perform public.bf_quest_claim('cards_collected','lifetime');
    raise exception 'A sixth claim should not succeed without progress for the next milestone';
  exception when others then
    if sqlerrm not like '%Complete the quest before claiming its reward%' then raise;end if;
  end;
  assert (select count(*)=5 from public.bf_quest_claims
    where user_id=uid and period='lifetime' and quest_id='cards_collected'),
    'The incomplete sixth milestone does not create another claim';
  assert (select count(*)=1 from public.bf_quest_claims
    where user_id=uid and period='lifetime' and quest_id='cards_collected'
      and reward_receipt ? 'variant_reward'),
    'Exactly the fifth milestone grants a variant bonus';
  assert coalesce((select variant_tokens from public.bf_ranked_inventory where user_id=uid),0)=token_count,
    'An incomplete next milestone does not grant another token';

  raise notice 'PASS: lifelong variant bonus occurs once at milestone five and otherwise preserves existing rewards.';
end
$test$;

rollback;
