begin;

-- Separate, UTC-calendar-month league tracks. Existing lifetime records are
-- intentionally not backfilled; only newly recorded completions count.
create table public.bf_minigame_league_config(
 singleton boolean primary key default true check(singleton),
 enabled_at timestamptz not null default clock_timestamp()
);
insert into public.bf_minigame_league_config(singleton) values(true);
alter table public.bf_minigame_league_config enable row level security;
revoke all on public.bf_minigame_league_config from public,anon,authenticated;

create table public.bf_minigame_league_progress(
 user_id uuid not null references public.profiles(id) on delete cascade,
 game text not null check(game in('youknow','blackjack','chess','checkers','beastdoku')),
 month_start date not null check(extract(day from month_start)=1),
 wins integer not null default 0 check(wins>=0),
 updated_at timestamptz not null default clock_timestamp(),
 primary key(user_id,game,month_start)
);
create table public.bf_minigame_league_awards(
 user_id uuid not null references public.profiles(id) on delete cascade,
 game text not null check(game in('youknow','blackjack','chess','checkers','beastdoku')),
 month_start date not null,
 win_count integer not null check(win_count>=30 and win_count%30=0),
 reward_type text not null check(reward_type in('rare','epic','legendary','mythical','variant')),
 message_id uuid not null unique references public.bf_inbox_messages(id) on delete cascade,
 status text not null default 'pending' check(status in('pending','claimed')),
 receipt jsonb,
 created_at timestamptz not null default clock_timestamp(),
 claimed_at timestamptz,
 primary key(user_id,game,month_start,win_count),
 check((status='claimed')=(receipt is not null and claimed_at is not null))
);
create index bf_minigame_league_awards_pending
 on public.bf_minigame_league_awards(user_id,month_start,created_at)
 where status='pending';
alter table public.bf_minigame_league_progress enable row level security;
alter table public.bf_minigame_league_awards enable row level security;
revoke all on public.bf_minigame_league_progress,public.bf_minigame_league_awards
 from public,anon,authenticated;

create function public.bf_minigame_league_state() returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();month_value date;month_end timestamptz;
begin
 if uid is null then raise exception 'Sign in to view monthly minigame leagues';end if;
 month_value:=date_trunc('month',now() at time zone 'UTC')::date;
 month_end:=(month_value+interval '1 month') at time zone 'UTC';
 return jsonb_build_object(
  'month_start',month_value,
  'month_end',month_end,
  'server_time',now(),
  'games',(select coalesce(jsonb_agg(jsonb_build_object(
    'game',g.game,
    'wins',coalesce(p.wins,0),
    'rank',case when coalesce(p.wins,0)>=120 then 'Eternal'
      when coalesce(p.wins,0)>=90 then 'Master'
      when coalesce(p.wins,0)>=60 then 'Pro'
      when coalesce(p.wins,0)>=30 then 'Novice' else 'Rookie' end,
    'next_milestone',((coalesce(p.wins,0)/30)+1)*30,
    'wins_to_next',30-(coalesce(p.wins,0)%30),
    'next_reward',case when coalesce(p.wins,0)<30 then 'Rare card + 1 Mythic Crate'
      when coalesce(p.wins,0)<60 then 'Epic card + 2 Mythic Crates'
      when coalesce(p.wins,0)<90 then 'Legendary card + 3 Mythic Crates'
      when coalesce(p.wins,0)<120 then 'Mythic card + 4 Mythic Crates'
      else 'Random variant + 1,000 coins + cosmetic' end,
    'pending_rewards',(select count(*) from public.bf_minigame_league_awards a
      where a.user_id=uid and a.game=g.game and a.month_start=month_value and a.status='pending')
   ) order by g.ordinal),'[]'::jsonb)
   from unnest(array['youknow','blackjack','chess','checkers','beastdoku']::text[])
    with ordinality as g(game,ordinal)
   left join public.bf_minigame_league_progress p
    on p.user_id=uid and p.game=g.game and p.month_start=month_value)
 );
end $$;

create function public.bf_minigame_league_record() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare enabled_at timestamptz;month_value date;wins_value integer;reward_value text;
 message_value uuid;gifts_value jsonb;cosmetic public.bf_cosmetic_catalog;
 game_name text;rank_name text;crate_count integer;
begin
 if new.game not in('youknow','blackjack','chess','checkers','beastdoku')
  or new.outcome<>'win' then return new;end if;
 select c.enabled_at into enabled_at from public.bf_minigame_league_config c where c.singleton;
 if enabled_at is null or new.completed_at<enabled_at then return new;end if;
 month_value:=date_trunc('month',new.completed_at at time zone 'UTC')::date;
 perform pg_advisory_xact_lock(hashtextextended(
  'minigame-monthly-league:'||new.user_id||':'||new.game||':'||month_value,0));
 insert into public.bf_minigame_league_progress as current_progress(user_id,game,month_start,wins)
  values(new.user_id,new.game,month_value,1)
 on conflict(user_id,game,month_start) do update
  set wins=current_progress.wins+1,updated_at=clock_timestamp()
 returning wins into wins_value;
 if wins_value<30 or wins_value%30<>0 then return new;end if;

 reward_value:=case wins_value when 30 then 'rare' when 60 then 'epic'
  when 90 then 'legendary' when 120 then 'mythical' else 'variant' end;
 game_name:=case new.game when 'youknow' then 'YouKnow' when 'blackjack' then 'Blackjack'
  when 'chess' then 'Chess' when 'checkers' then 'Checkers' else 'Beastdoku' end;
 rank_name:=case when wins_value>=120 then 'Eternal' when wins_value>=90 then 'Master'
  when wins_value>=60 then 'Pro' when wins_value>=30 then 'Novice' else 'Rookie' end;
 message_value:=gen_random_uuid();
 if wins_value<=120 then
  crate_count:=wins_value/30;
  gifts_value:=jsonb_build_array(
   jsonb_build_object('kind','minigame_league_card','key',reward_value,'quantity',1,
    'name','Random '||initcap(reward_value)||' card'),
   jsonb_build_object('kind','crate','key','mythic','quantity',crate_count,'name','Mythic Crate')
  );
 else
  select * into cosmetic from public.bf_cosmetic_catalog order by random() limit 1;
  gifts_value:=jsonb_build_array(
   jsonb_build_object('kind','minigame_league_variant','key','random','quantity',1,'name','Random variant'),
   jsonb_build_object('kind','coins','quantity',1000,'name','Coins'),
   jsonb_build_object('kind','cosmetic','key',cosmetic.key,'quantity',1,'name',cosmetic.name,
    'template',to_jsonb(cosmetic))
  );
 end if;
 insert into public.bf_inbox_messages(id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
 values(message_value,'Minigame League',
  md5('minigame-monthly-league:'||new.user_id||':'||new.game||':'||month_value||':'||wins_value)::uuid,
  'player',new.user_id,
  game_name||' monthly league · '||wins_value||' wins',
  case when wins_value<=120 then
   'You reached '||rank_name||' in '||game_name||' during the UTC month beginning '||month_value||
   '. Your milestone reward is ready to claim: a random '||initcap(reward_value)||
   ' card and '||crate_count||' regular Mythic Crate'||case when crate_count=1 then '' else 's' end||
   '. Card duplicates are possible. Ranks reset at the next UTC month.'
  else
   'You passed Eternal in '||game_name||' with '||wins_value||
   ' wins this UTC month. Claim a random eligible variant, 1,000 coins and a random card cosmetic. If no eligible variant remains, you receive a Variant Token.'
  end,
  gifts_value,jsonb_build_object('source','monthly_minigame_league','game',new.game,
   'month_start',month_value,'wins',wins_value,'reward_type',reward_value));
 insert into public.bf_minigame_league_awards(user_id,game,month_start,win_count,reward_type,message_id)
  values(new.user_id,new.game,month_value,wins_value,reward_value,message_value)
  on conflict(user_id,game,month_start,win_count) do nothing;
 if not found then
  delete from public.bf_inbox_messages where id=message_value;
  return new;
 end if;
 insert into public.bf_inbox_recipients(user_id,message_id) values(new.user_id,message_value);
 return new;
end $$;
create trigger bf_minigame_monthly_league
 after insert on public.bf_minigame_records
 for each row execute function public.bf_minigame_league_record();

create function public.bf_minigame_league_claim_gift(p_user uuid,p_message uuid,p_kind text,p_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare award public.bf_minigame_league_awards;animal public.bf_crate_animal_pool;
 owned public.cards;variant public.bf_card_variants;base_card public.cards;
 variant_json jsonb;card_json jsonb;receipt_json jsonb;
begin
 select * into award from public.bf_minigame_league_awards a
  where a.user_id=p_user and a.message_id=p_message for update;
 if award.message_id is null then raise exception 'Monthly league reward not found';end if;
 if award.status='claimed' then return award.receipt;end if;
 if p_kind='minigame_league_card' then
  if award.reward_type not in('rare','epic','legendary','mythical') or award.reward_type<>p_key then
   raise exception 'Invalid monthly league card reward';
  end if;
  select * into animal from public.bf_completion_animal_pool(p_user) a
   where a.rarity=award.reward_type order by random() limit 1;
  if animal.id is null then
   raise exception 'No eligible % card is available right now. Your league reward remains in Inbox; retry later.',initcap(award.reward_type);
  end if;
  select * into owned from public.cards c
   where c.owner_id=p_user and c.source_catalog_id=animal.id and c.rarity=award.reward_type and c.copies<99
   order by c.created_at,c.id limit 1 for update;
  if owned.id is not null then
   update public.cards set copies=copies+1 where id=owned.id returning * into owned;
  else
   insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,
    species,art_seed,description)
   values(p_user,animal.name,animal.element,animal.power,'Animal',animal.rarity,animal.id,
    animal.species,animal.art_seed,'A card earned from a monthly minigame league.')
   returning * into owned;
  end if;
  select to_jsonb(owned)||jsonb_build_object(
   'shared_name',coalesce(shared.name,animal.name),'shared_image_path',shared.image_path)
   into card_json from (select 1) q left join public.bf_shared_defaults shared
    on shared.identity='animal:'||animal.id;
  receipt_json:=jsonb_build_object('kind','card','rarity',award.reward_type,'card',card_json);
 elsif p_kind='minigame_league_variant' then
  if award.reward_type<>'variant' or p_key<>'random' then raise exception 'Invalid monthly league variant reward';end if;
  select v.* into variant from public.bf_crate_variant_pool pool
   join public.bf_card_variants v on v.id=pool.id
   where not exists(select 1 from public.bf_variant_ownership o where o.user_id=p_user and o.variant_id=v.id)
    and public.bf_variant_parent(v.parent_identity) is not null
    and (v.parent_identity like 'animal:%' or exists(
      select 1 from public.cards existing where existing.discovery_identity=v.parent_identity))
   order by random() limit 1 for update of v skip locked;
  if variant.id is null then
   insert into public.bf_ranked_inventory(user_id,variant_tokens) values(p_user,1)
    on conflict(user_id) do update set variant_tokens=public.bf_ranked_inventory.variant_tokens+1;
   receipt_json:=jsonb_build_object('kind','variant_token','quantity',1);
  else
   base_card:=public.bf_ranked_base_card(p_user,variant.parent_identity);
   if variant.discovered_at is null then
    update public.bf_card_variants set founder_id=p_user,
     founder_username=(select p.username from public.profiles p where p.id=p_user),
     discovered_at=clock_timestamp() where id=variant.id and discovered_at is null;
   end if;
   insert into public.bf_variant_ownership(user_id,variant_id) values(p_user,variant.id)
    on conflict do nothing;
   variant_json:=public.bf_variant_info(variant.id);
   card_json:=to_jsonb(base_card)||jsonb_build_object(
    'name',coalesce(base_card.shared_name,base_card.name)||' · '||variant.label,
    'variant_id',variant.id,'variant_label',variant.label,'shared_image_path',variant.image_path);
   receipt_json:=jsonb_build_object('kind','variant','variant',variant_json,'card',card_json);
  end if;
 else
  raise exception 'Invalid monthly league gift type';
 end if;
 update public.bf_minigame_league_awards set status='claimed',receipt=receipt_json,claimed_at=clock_timestamp()
  where user_id=p_user and game=award.game and month_start=award.month_start and win_count=award.win_count;
 return receipt_json;
end $$;

-- Add the two league-only gifts to the existing, inspected Inbox claim routine.
do $patch$
declare body text;anchor text;replacement text;
begin
 body:=pg_get_functiondef('public.bf_inbox_claim(uuid)'::regprocedure);
 anchor:='if g->>''kind''=''minigame_weekly_mythic'' then';
 if strpos(body,anchor)=0 then raise exception 'Unexpected Inbox claim definition';end if;
 replacement:='if g->>''kind''=''minigame_league_card'' then
    if qty<>1 then raise exception ''Invalid monthly league card quantity'';end if;
    perform public.bf_minigame_league_claim_gift(uid,m.id,g->>''kind'',g->>''key'');
   elsif g->>''kind''=''minigame_league_variant'' then
    if qty<>1 then raise exception ''Invalid monthly league variant quantity'';end if;
    perform public.bf_minigame_league_claim_gift(uid,m.id,g->>''kind'',g->>''key'');
   elsif g->>''kind''=''minigame_weekly_mythic'' then';
 body:=replace(body,anchor,replacement);
 anchor:='update public.bf_inbox_recipients set claimed_at=clock_timestamp()';
 if strpos(body,anchor)=0 then raise exception 'Unexpected Inbox receipt definition';end if;
 replacement:='if exists(select 1 from public.bf_minigame_league_awards
    where user_id=uid and message_id=m.id) then
    result:=result||jsonb_build_object(''league_reward'',
     (select receipt from public.bf_minigame_league_awards where user_id=uid and message_id=m.id));
   end if;
   update public.bf_inbox_recipients set claimed_at=clock_timestamp()';
 execute replace(body,anchor,replacement);
end $patch$;

revoke all on function public.bf_minigame_league_state(),
 public.bf_minigame_league_record(),
 public.bf_minigame_league_claim_gift(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.bf_minigame_league_state() to authenticated;

notify pgrst,'reload schema';
commit;
