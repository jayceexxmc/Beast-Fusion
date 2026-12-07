begin;
-- Completion decides the roll atomically. Delivery uses the existing economy lock separately,
-- avoiding collection work inside score/profile/wallet transactions.
create table public.bf_completion_card_drops(
 user_id uuid not null references public.profiles(id) on delete cascade,
 source text not null check(source in('solo','online','youknow','blackjack','chess','beastdoku','raid')),
 source_id uuid not null,
 roll integer not null check(roll between 0 and 99),
 status text not null check(status in('miss','pending','awarded')),
 card_id uuid references public.cards(id) on delete set null,
 card jsonb,
 created_at timestamptz not null default clock_timestamp(),
 awarded_at timestamptz,
 primary key(user_id,source,source_id),
 check((roll>=5 and status='miss') or (roll<5 and status in('pending','awarded'))),
 check((status='awarded')=(card is not null and awarded_at is not null))
);
create index bf_completion_pending on public.bf_completion_card_drops(user_id,created_at) where status='pending';
alter table public.bf_completion_card_drops enable row level security;
revoke all on public.bf_completion_card_drops from public,anon,authenticated;
grant select on public.bf_completion_card_drops to authenticated;
create policy completion_drop_owner on public.bf_completion_card_drops for select to authenticated using(user_id=auth.uid());

create function public.bf_record_completion_drop(p_user uuid,p_source text,p_id uuid) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare n integer;
begin
 if p_user is null then return;end if;
 n:=public.bf_random_int(100);
 insert into public.bf_completion_card_drops(user_id,source,source_id,roll,status)
 values(p_user,p_source,p_id,n,case when n<5 then 'pending' else 'miss' end) on conflict do nothing;
end $$;

create function public.bf_completion_drop_trigger() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare s record;
begin
 if tg_table_name='matches' then
  if new.status='completed' and new.current_turn=6 and new.xp_awarded>0 and old.xp_awarded=0 then
   perform public.bf_record_completion_drop(new.owner_id,'solo',new.id);
  end if;
 elsif tg_table_name='bf_rewards' then
  perform public.bf_record_completion_drop(new.user_id,'online',new.match_id);
 elsif tg_table_name='bf_mini_rooms' then
  if new.status='completed' and old.status<>'completed' and new.game in('youknow','blackjack') then
   for s in select distinct seats.user_id from public.bf_mini_seats seats
    cross join lateral jsonb_array_elements(new.state->'results') result
    where seats.room_id=new.id and seats.user_id is not null and not seats.is_bot and not seats.forfeited
     and seats.seat=(result->>'seat')::integer and result->>'outcome' in('win','loss','draw') loop
    perform public.bf_record_completion_drop(s.user_id,new.game,new.id);
   end loop;
  end if;
 elsif tg_table_name='bf_chess_games' then
  if old.finished_at is null and new.finished_at is not null and new.position->>'outcome' in('win','loss','draw') then
   perform public.bf_record_completion_drop(new.user_id,'chess',new.id);
  end if;
 elsif tg_table_name='bf_beastdoku_puzzles' then
  if old.completed_at is null and new.completed_at is not null and new.abandoned_at is null then
   perform public.bf_record_completion_drop(new.user_id,'beastdoku',new.id);
  end if;
 elsif tg_table_name='bf_raid_awards' then
  -- Only the existing server-settled, damage-qualified human participants have award rows.
  perform public.bf_record_completion_drop(new.user_id,'raid',new.event_id);
 end if;
 return new;
end $$;
create trigger bf_solo_completion_drop after update of xp_awarded on public.matches
 for each row execute function public.bf_completion_drop_trigger();
create trigger bf_online_completion_drop after insert on public.bf_rewards
 for each row execute function public.bf_completion_drop_trigger();
create trigger bf_mini_completion_drop after update of status on public.bf_mini_rooms
 for each row execute function public.bf_completion_drop_trigger();
create trigger bf_chess_completion_drop after update of finished_at on public.bf_chess_games
 for each row execute function public.bf_completion_drop_trigger();
create trigger bf_beastdoku_completion_drop after update of completed_at on public.bf_beastdoku_puzzles
 for each row execute function public.bf_completion_drop_trigger();
create trigger bf_raid_completion_drop after insert on public.bf_raid_awards
 for each row execute function public.bf_completion_drop_trigger();

create function public.bf_completion_animal_pool(p_user uuid) returns setof public.bf_crate_animal_pool
language sql stable security definer set search_path=public,pg_temp as $$
 select a.* from public.bf_crate_animal_pool a
 where not exists(select 1 from public.cards c where c.owner_id=p_user and c.source_catalog_id=a.id)
  or exists(select 1 from public.cards c where c.owner_id=p_user and c.source_catalog_id=a.id and c.copies<99)
$$;

create function public.bf_completion_card_bonus(p_source text default null,p_id uuid default null) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();d public.bf_completion_card_drops;t record;c public.cards;
 details jsonb;items jsonb:='[]';was_new boolean;total integer;
begin
 if uid is null then raise exception 'Sign in to collect completion rewards';end if;
 if (p_source is null)<>(p_id is null) then raise exception 'Specify both the game and its ID';end if;
 perform pg_advisory_xact_lock(hashtextextended('economy:'||uid,0));
 for d in select * from public.bf_completion_card_drops
  where user_id=uid and ((p_source is null and status='pending') or (source=p_source and source_id=p_id))
  order by created_at limit 20 for update loop
  was_new:=false;
  if d.status='pending' then
   -- Uniform among available ordinary animals, not crate rarity weights or special variants.
   select * into t from public.bf_completion_animal_pool(uid) order by random() limit 1;
   if found then
    select * into c from public.cards where owner_id=uid and source_catalog_id=t.id and copies<99 order by created_at limit 1 for update;
    if found then
     update public.cards set copies=copies+1 where id=c.id returning * into c;
    elsif not exists(select 1 from public.cards where owner_id=uid and source_catalog_id=t.id) then
     insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
     values(uid,t.name,t.element,t.power,'Animal',t.rarity,t.id,t.species,t.art_seed,
      'A bonus animal earned for completing a game. Power and rarity are unchanged from the catalog.') returning * into c;
    else
     -- A different authorized grant filled the last copy slot while we waited.
     c:=null;
    end if;
    if c.id is not null then
     select to_jsonb(c)||jsonb_build_object('shared_name',coalesce(s.name,t.name),'shared_image_path',s.image_path) into details
      from (select 1) q left join public.bf_shared_defaults s on s.identity='animal:'||t.id;
     update public.bf_completion_card_drops set status='awarded',card_id=c.id,card=details,awarded_at=clock_timestamp()
      where user_id=uid and source=d.source and source_id=d.source_id returning * into d;
     was_new:=true;
    end if;
   end if;
  end if;
  items:=items||jsonb_build_array(jsonb_build_object('source',d.source,'source_id',d.source_id,'status',d.status,
    'card',d.card,'newly_awarded',was_new,'created_at',d.created_at,'awarded_at',d.awarded_at));
 end loop;
 return jsonb_build_object('chance',5,'drops',items);
end $$;
revoke all on function public.bf_record_completion_drop(uuid,text,uuid),public.bf_completion_drop_trigger(),
 public.bf_completion_animal_pool(uuid),public.bf_completion_card_bonus(text,uuid) from public,anon,authenticated;
grant execute on function public.bf_completion_card_bonus(text,uuid) to authenticated;

alter function public.bf_reward_odds() rename to bf_reward_odds_pre_completion;
create function public.bf_reward_odds() returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare n integer;rarities jsonb;
begin
 select count(*) into n from public.bf_completion_animal_pool(auth.uid());
 select coalesce(jsonb_agg(jsonb_build_object('rarity',rarity,'count',amount,
   'conditional_percentage',100.0*amount/nullif(n,0),'marginal_percentage',5.0*amount/nullif(n,0)) order by rarity),'[]')
 into rarities from(select rarity,count(*) amount from public.bf_completion_animal_pool(auth.uid()) group by rarity) q;
 return public.bf_reward_odds_pre_completion()||jsonb_build_object('completion_card',jsonb_build_object(
  'chance',5,'no_card_chance',95,'amount',1,'eligible_cards',n,'per_card_conditional_percentage',100.0/nullif(n,0),
  'per_card_marginal_percentage',5.0/nullif(n,0),'rarities',rarities,'copy_cap',99,
  'note','One independent roll per completed game per human, regardless of win, loss or draw. Includes casual/ranked solo/online battles, YouKnow, Blackjack, Chess, solved Beastdoku and settled qualified Boss Raids. Care Den, abandoned puzzles, resignations and forfeited minigame seats are excluded. Ordinary available animals are chosen uniformly; duplicates add one copy up to 99. Retired/hidden cards and event-exclusive variants are excluded. If no eligible animal is available, a winning roll stays pending and is delivered when an eligible card becomes available. Historical games are not rerolled.'));
end $$;
revoke all on function public.bf_reward_odds() from public,anon;
grant execute on function public.bf_reward_odds() to authenticated;
notify pgrst,'reload schema';
commit;
