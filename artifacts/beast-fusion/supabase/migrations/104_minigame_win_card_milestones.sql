begin;

-- Milestones start at this migration; existing lifetime records do not trigger
-- retroactive card grants.
create table public.bf_minigame_win_card_config(
 singleton boolean primary key default true check(singleton),
 enabled_at timestamptz not null default clock_timestamp()
);
insert into public.bf_minigame_win_card_config(singleton,enabled_at)
 values(true,clock_timestamp());
alter table public.bf_minigame_win_card_config enable row level security;
revoke all on public.bf_minigame_win_card_config from public,anon,authenticated;

create table public.bf_minigame_win_card_rewards(
 user_id uuid not null references public.profiles(id) on delete cascade,
 game text not null check(game in('beastdoku','chess','checkers')),
 win_count integer not null check(win_count>=5 and win_count%5=0),
 source_match_id uuid not null,
 reward_type text not null check(reward_type in('uncommon','rare','epic','legendary','mythical','variant')),
 status text not null default 'pending' check(status in('pending','awarded')),
 receipt jsonb,
 created_at timestamptz not null default clock_timestamp(),
 claimed_at timestamptz,
 primary key(user_id,game,win_count),
 unique(user_id,game,source_match_id),
 check((status='awarded')=(receipt is not null and claimed_at is not null))
);
create index bf_minigame_win_card_pending
 on public.bf_minigame_win_card_rewards(user_id,created_at)
 where status='pending';
alter table public.bf_minigame_win_card_rewards enable row level security;
revoke all on public.bf_minigame_win_card_rewards from public,anon,authenticated;

create function public.bf_minigame_win_card_category(p_roll integer) returns text
language plpgsql immutable set search_path=public,pg_temp as $$
begin
 if p_roll is null or p_roll<0 or p_roll>=10000 then raise exception 'Reward roll must be from 0 to 9999';end if;
 return case
  when p_roll<4000 then 'uncommon'
  when p_roll<6500 then 'rare'
  when p_roll<8500 then 'epic'
  when p_roll<9500 then 'legendary'
  when p_roll<9750 then 'mythical'
  else 'variant'
 end;
end $$;

create function public.bf_minigame_win_card_record() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare enabled_at timestamptz;qualified_wins integer;reward_category text;
begin
 if new.game not in('beastdoku','chess','checkers') or new.outcome<>'win' then return new;end if;
 select c.enabled_at into enabled_at from public.bf_minigame_win_card_config c where c.singleton;
 if enabled_at is null or new.completed_at<enabled_at then return new;end if;
 select count(*)::integer into qualified_wins from public.bf_minigame_records r
  where r.user_id=new.user_id and r.game=new.game and r.outcome='win' and r.completed_at>=enabled_at;
 if qualified_wins<5 or qualified_wins%5<>0 then return new;end if;
 reward_category:=public.bf_minigame_win_card_category(public.bf_random_int(10000));
 insert into public.bf_minigame_win_card_rewards(user_id,game,win_count,source_match_id,reward_type)
  values(new.user_id,new.game,qualified_wins,new.match_id,reward_category)
 on conflict do nothing;
 return new;
end $$;
create trigger bf_minigame_win_card_milestone
 after insert on public.bf_minigame_records
 for each row execute function public.bf_minigame_win_card_record();

create function public.bf_minigame_win_card_deliver(p_user uuid,p_game text,p_source_id uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare milestone public.bf_minigame_win_card_rewards;animal record;owned public.cards;
 variant public.bf_card_variants;base_card public.cards;card_json jsonb;variant_json jsonb;reward_json jsonb;receipt_json jsonb;
begin
 select * into milestone from public.bf_minigame_win_card_rewards r
  where r.user_id=p_user and r.game=p_game and r.source_match_id=p_source_id for update;
 if not found then return null;end if;
 if milestone.status='awarded' then return milestone.receipt||jsonb_build_object('already_applied',true);end if;

 if milestone.reward_type='variant' then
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
   reward_json:=jsonb_build_object('kind','variant_token','quantity',1);
  else
   base_card:=public.bf_ranked_base_card(p_user,variant.parent_identity);
   if variant.discovered_at is null then
    update public.bf_card_variants set founder_id=p_user,
     founder_username=(select p.username from public.profiles p where p.id=p_user),
     discovered_at=clock_timestamp()
     where id=variant.id and discovered_at is null;
   end if;
   insert into public.bf_variant_ownership(user_id,variant_id) values(p_user,variant.id)
    on conflict do nothing;
   variant_json:=public.bf_variant_info(variant.id);
   card_json:=to_jsonb(base_card)||jsonb_build_object(
    'name',coalesce(base_card.shared_name,base_card.name)||' · '||variant.label,
    'variant_id',variant.id,'variant_label',variant.label,'shared_image_path',variant.image_path);
   reward_json:=jsonb_build_object('kind','variant','variant',variant_json,'card',card_json);
  end if;
 else
  select * into animal from public.bf_completion_animal_pool(p_user) a
   where a.rarity=milestone.reward_type order by random() limit 1;
  if not found then
   return jsonb_build_object('status','pending','game',milestone.game,'win_count',milestone.win_count,
    'reward_type',milestone.reward_type,'message','This card rarity is temporarily unavailable. Your reward is saved; retry later.');
  end if;
  select * into owned from public.cards c
   where c.owner_id=p_user and c.source_catalog_id=animal.id and c.rarity=milestone.reward_type and c.copies<99
   order by c.created_at limit 1 for update;
  if found then
   update public.cards set copies=copies+1 where id=owned.id returning * into owned;
  else
   insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
   values(p_user,animal.name,animal.element,animal.power,'Animal',animal.rarity,animal.id,animal.species,animal.art_seed,
    'A card earned for a five-win minigame milestone. Power and rarity are unchanged from the catalog.')
   returning * into owned;
  end if;
  select to_jsonb(owned)||jsonb_build_object(
    'shared_name',coalesce(shared.name,animal.name),'shared_image_path',shared.image_path)
   into card_json from (select 1) q left join public.bf_shared_defaults shared
    on shared.identity='animal:'||animal.id;
  reward_json:=jsonb_build_object('kind','card','rarity',milestone.reward_type,'card',card_json);
 end if;

 receipt_json:=jsonb_build_object(
  'status','awarded','game',milestone.game,'win_count',milestone.win_count,
  'reward_type',milestone.reward_type,'reward',reward_json,'claimed_at',clock_timestamp());
 update public.bf_minigame_win_card_rewards set status='awarded',receipt=receipt_json,
  claimed_at=clock_timestamp()
  where user_id=p_user and game=milestone.game and win_count=milestone.win_count;
 return receipt_json;
end $$;

create function public.bf_minigame_win_card_claim(p_game text default null,p_source_id uuid default null) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();row_value record;items jsonb:='[]';one_reward jsonb;
begin
 if uid is null then raise exception 'Sign in to collect minigame rewards';end if;
 if (p_game is null)<>(p_source_id is null) then raise exception 'Specify both the game and its result ID';end if;
 if p_game is not null and p_game not in('beastdoku','chess','checkers') then raise exception 'Invalid minigame';end if;
 perform pg_advisory_xact_lock(hashtextextended('economy:'||uid,0));
 if p_game is not null then
  one_reward:=public.bf_minigame_win_card_deliver(uid,p_game,p_source_id);
  if one_reward is not null then items:=jsonb_build_array(one_reward);end if;
 else
  for row_value in select r.game,r.source_match_id from public.bf_minigame_win_card_rewards r
   where r.user_id=uid and r.status='pending' order by r.created_at limit 20 for update skip locked
  loop
   one_reward:=public.bf_minigame_win_card_deliver(uid,row_value.game,row_value.source_match_id);
   if one_reward is not null then items:=items||jsonb_build_array(one_reward);end if;
  end loop;
 end if;
 return jsonb_build_object('rewards',items);
end $$;

revoke all on function public.bf_minigame_win_card_category(integer),
 public.bf_minigame_win_card_record(),public.bf_minigame_win_card_deliver(uuid,text,uuid),
 public.bf_minigame_win_card_claim(text,uuid) from public,anon,authenticated;
grant execute on function public.bf_minigame_win_card_claim(text,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
