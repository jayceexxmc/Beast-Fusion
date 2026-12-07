begin;
create or replace function public.bf_random_int(p_limit integer) returns integer
 language sql volatile as $$ select p_limit-1 $$;
do $$
declare
 u uuid:=gen_random_uuid();pet uuid;artless uuid;req uuid;lvl integer;outcome jsonb;drop_id uuid:=gen_random_uuid();
begin
 insert into auth.users(id,email,raw_user_meta_data)
  values(u,'illustrated-reward-'||u||'@game.test',jsonb_build_object('username','IllustratedQA'||left(u::text,7)));
 insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
  values('Reward art missing '||left(u::text,8),'Air',0,'common','Fixture',1)
  returning id into artless;
 perform set_config('request.jwt.claim.sub',u::text,true);
 update public.bf_catalog_presentation set art_only=false where singleton;
 assert not exists(select 1 from public.bf_illustrated_reward_pool(u) where id=artless),
  'Care and completion card pools must exclude cards without shared published art even when catalog art-only mode is off';
 assert not exists(select 1 from public.bf_completion_animal_pool(u) where id=artless),
  'The 5% completion-card pool must exclude artless animals';

 select id into pet from public.cards where owner_id=u and category='Animal' order by created_at limit 1;
 assert pet is not null,'A new player should have an Animal pet for the level-up and spar checks';
 perform public.bf_care_action('select',jsonb_build_object('request_id',gen_random_uuid(),'card_id',pet));

 -- Pin the Care Den reward roll to its card-outcome range; the selected card
 -- itself remains random, but every eligible candidate must have published art.
  update public.bf_companions set xp=public.bf_care_xp_needed(level) where card_id=pet and user_id=u;
 select level into lvl from public.bf_companions where card_id=pet;
 outcome:=public.bf_care_action('claim_level',jsonb_build_object('request_id',gen_random_uuid(),'level',lvl));
 assert outcome#>>'{event,reward,kind}'='card','The forced level-up result should be a card reward';
 assert nullif(trim(outcome#>>'{event,reward,card,shared_image_path}'),'') is not null,
  'Care Den level rewards must include published shared artwork';

 -- Exercise the same eligibility rule through the independently recorded 5%
 -- completion reward delivery used by battles and minigames.
 insert into public.bf_completion_card_drops(user_id,source,source_id,roll,status)
  values(u,'blackjack',drop_id,0,'pending');
 outcome:=public.bf_completion_card_bonus('blackjack',drop_id);
 assert (outcome->>'chance')::integer=5,'The completion-card chance must stay at 5%';
 assert outcome#>>'{drops,0,status}'='awarded','An eligible pending completion reward should be delivered';
 assert nullif(trim(outcome#>>'{drops,0,card,shared_image_path}'),'') is not null,
  'The 5% battle/minigame card reward must include published shared artwork';

  -- A pet must return before it can spar; the trip itself remains intact.
 outcome:=public.bf_care_action('start_explore',jsonb_build_object('request_id',gen_random_uuid(),'card_id',pet));
 assert outcome#>'{state,exploration}' is not null,'The companion should start an exploration';
  begin
   perform public.bf_care_action('battle',jsonb_build_object('request_id',gen_random_uuid(),'card_id',pet));
   raise exception 'Sparring should be blocked while the pet is exploring';
  exception when others then
   if sqlerrm not like '%away exploring%' then raise;end if;
  end;
  assert public.bf_care_state()->'exploration' is not null,'Blocked sparring must not cancel or complete the exploration';

  raise notice 'PASS: level and completion reward cards require published art; the five percent chance is retained; exploring pets cannot spar.';
end $$;
rollback;
