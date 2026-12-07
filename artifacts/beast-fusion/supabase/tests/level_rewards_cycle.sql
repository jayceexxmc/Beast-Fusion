-- Run after migrations through 080 on a disposable or development database.
begin;
do $$
declare
  u uuid:=gen_random_uuid();
  state jsonb;
  card_row public.cards;
  tiers text[];
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(u,'level-cycle-'||u||'@game.test',jsonb_build_object('username','LevelCycleTester'));
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.initialize_profile();
  update public.profiles set total_xp=63700,level=public.level_for_xp(63700) where id=u;
  assert public.level_for_xp(63700)=50;

  select array_agg(rarity order by level) into tiers
  from public.bf_level_rewards where user_id=u and level between 10 and 40;
  assert tiers=array['rare','epic','legendary','mythical'];
  assert exists(select 1 from public.bf_level_rewards where user_id=u and level=50 and kind='voucher');
  state:=public.bf_level_reward_state();
  assert state->'milestones'->0->>'rarity'='rare';
  assert state->'milestones'->1->>'rarity'='epic';
  assert state->'milestones'->2->>'rarity'='legendary';
  assert state->'milestones'->3->>'rarity'='mythical';
  assert state->'milestones'->4->>'kind'='voucher';
  assert not (state->'odds' ? 'uncommon');
  assert (state->'odds' ?& array['rare','epic','legendary','mythical']);

  -- Historical awards keep their original card and rarity when the cycle changes.
  select * into card_row from public.cards where owner_id=u order by created_at limit 1;
  assert found;
  update public.bf_level_rewards set status='awarded',rarity='uncommon',card_id=card_row.id,
    card=to_jsonb(card_row),preferred_new=false,awarded_at=clock_timestamp()
  where user_id=u and level=10;
  state:=public.bf_level_reward_state();
  assert state->'milestones'->0->>'rarity'='uncommon';

  -- The new order repeats in the next 50-level cycle.
  update public.profiles set total_xp=91450,level=public.level_for_xp(91450) where id=u;
  assert public.level_for_xp(91450)=60;
  assert (select rarity='rare' from public.bf_level_rewards where user_id=u and level=60);
  state:=public.bf_level_reward_state();
  assert (state->>'cycle')::integer=2;
  assert state->'milestones'->0->>'rarity'='rare';
  assert state->'milestones'->1->>'rarity'='epic';
  assert state->'milestones'->2->>'rarity'='legendary';
  assert state->'milestones'->3->>'rarity'='mythical';
  assert state->'milestones'->4->>'kind'='voucher';
  update public.profiles set total_xp=252450,level=public.level_for_xp(252450) where id=u;
  assert public.level_for_xp(252450)=100;
  assert (select kind='voucher' and rarity is null from public.bf_level_rewards where user_id=u and level=100);
end $$;
rollback;
