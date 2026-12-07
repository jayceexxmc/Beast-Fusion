begin;

alter table public.bf_card_variants
  add column if not exists beastdoku_reward boolean not null default false;

do $migration$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.bf_card_variants'::regclass
      and conname='bf_card_variants_beastdoku_reward_exclusive'
  ) then
    alter table public.bf_card_variants
      add constraint bf_card_variants_beastdoku_reward_exclusive
      check (not beastdoku_reward or exclusive);
  end if;
end
$migration$;

create index if not exists bf_card_variants_beastdoku_reward_pool
  on public.bf_card_variants(id)
  where beastdoku_reward and exclusive and active
    and raid_event_id is null and room_raid_template_id is null and not ranked_prize;

create index if not exists bf_beastdoku_completed_by_difficulty
  on public.bf_beastdoku_puzzles(user_id,difficulty)
  where completed_at is not null;

create or replace function public.bf_variant_info(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path=public,pg_temp
as $$
  select public.bf_variant_info_before_market_exclusive(v.id)
    || jsonb_build_object(
      'exclusive', v.exclusive or v.raid_event_id is not null
        or v.room_raid_template_id is not null or v.ranked_prize,
      'owned_quantity', coalesce((
        select o.copies
          from public.bf_variant_ownership o
         where o.user_id=auth.uid() and o.variant_id=v.id
      ),0),
      'beastdoku_reward',v.beastdoku_reward
    )
    from public.bf_card_variants v
   where v.id=p_id
$$;

create or replace function public.bf_admin_variant(p_action text,p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  result jsonb;
  variant_id uuid;
  set_exclusive boolean;
  set_beastdoku_reward boolean;
  is_system_exclusive boolean;
begin
  result:=public.bf_admin_variant_before_market_exclusive(p_action,p_payload);
  if p_action not in('create','update') then
    return result;
  end if;

  variant_id:=coalesce(nullif(p_payload->>'id',''),result->>'id')::uuid;
  select raid_event_id is not null or room_raid_template_id is not null or ranked_prize,
         beastdoku_reward,exclusive
    into is_system_exclusive,set_beastdoku_reward,set_exclusive
    from public.bf_card_variants where id=variant_id for update;
  if not found then raise exception 'Variant not found';end if;

  if p_payload ? 'beastdoku_reward' then
    set_beastdoku_reward:=(p_payload->>'beastdoku_reward')::boolean;
  end if;
  if p_payload ? 'exclusive' then
    set_exclusive:=(p_payload->>'exclusive')::boolean;
  end if;

  if set_beastdoku_reward and is_system_exclusive then
    raise exception 'Raid and Ranked prize variants cannot be Beastdoku milestone rewards';
  end if;
  if set_beastdoku_reward then
    set_exclusive:=true;
  end if;
  if is_system_exclusive and not set_exclusive then
    raise exception 'Raid and Ranked prize variants are always exclusive';
  end if;
  if set_beastdoku_reward and not set_exclusive then
    raise exception 'Beastdoku milestone variants must remain exclusive';
  end if;

  update public.bf_card_variants
     set exclusive=set_exclusive,beastdoku_reward=set_beastdoku_reward
   where id=variant_id;
  return public.bf_variant_info(variant_id);
end
$$;

create or replace function public.bf_beastdoku_complete(
  p_user uuid,p_id uuid,p_version integer,p_board integer[]
) returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  p public.bf_beastdoku_puzzles;
  xp integer;
  coins integer;
  old_level integer;
  new_level integer;
  new_total integer;
  reward_receipt jsonb;
  variant_threshold integer;
  completed_wins integer;
  candidate public.bf_card_variants;
  chosen public.bf_card_variants;
  has_variant boolean:=false;
  variant_receipt jsonb;
  variant_json jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
  select * into p
    from public.bf_beastdoku_puzzles
   where id=p_id and user_id=p_user
   for update;
  if p.id is null then raise exception 'Puzzle not found';end if;
  if p.completed_at is not null then return public.bf_beastdoku_state(p_user,p.id);end if;
  if p.abandoned_at is not null or p.version is distinct from p_version then
    raise exception 'Conflict: Your puzzle changed in another session. Reload Beastdoku';
  end if;
  if not public.bf_beastdoku_board_ok(p_board,p.givens)
     or not public.bf_beastdoku_solved(p_board)
     or p_board is distinct from p.solution then
    raise exception 'This puzzle is not solved yet. Check every row, column and box';
  end if;

  xp:=case p.difficulty when 'easiest' then 100 when 'easy' then 800 else 1600 end;
  coins:=case p.difficulty when 'easiest' then 50 when 'easy' then 400 else 800 end;
  select level,total_xp+xp into old_level,new_total
    from public.profiles where id=p_user for update;
  new_level:=public.level_for_xp(new_total);
  update public.profiles set total_xp=new_total,level=new_level where id=p_user;
  perform public.bf_credit_coins(
    p_user,'beastdoku:'||p.id,'minigame',coins,
    jsonb_build_object('game','beastdoku','difficulty',p.difficulty,'account_xp',xp)
  );
  reward_receipt:=jsonb_build_object(
    'account_xp',xp,'coins',coins,'level_before',old_level,'level_after',new_level
  );
  update public.bf_beastdoku_puzzles
     set board=p_board,version=version+1,completed_at=clock_timestamp(),receipt=reward_receipt
   where id=p.id;

  variant_threshold:=case p.difficulty
    when 'easiest' then 20
    when 'easy' then 10
    else 3
  end;
  select count(*)::integer into completed_wins
    from public.bf_beastdoku_puzzles
   where user_id=p_user and difficulty=p.difficulty and completed_at is not null;

  if completed_wins>0 and completed_wins%variant_threshold=0 then
    for candidate in
      select v.*
        from public.bf_card_variants v
       where v.beastdoku_reward and v.exclusive and v.active
         and v.raid_event_id is null and v.room_raid_template_id is null and not v.ranked_prize
         and (v.parent_identity is null or public.bf_variant_parent(v.parent_identity) is not null)
         and public.bf_variant_stats_valid(public.bf_variant_effective_stats(v.id))
         and not exists(
           select 1 from public.bf_variant_ownership own
            where own.user_id=p_user and own.variant_id=v.id
         )
       order by random()
       for update of v skip locked
    loop
      perform pg_advisory_xact_lock(
        hashtextextended(p_user::text||':'||candidate.id::text,267)
      );
      if not exists(
        select 1 from public.bf_variant_ownership own
         where own.user_id=p_user and own.variant_id=candidate.id
      ) then
        chosen:=candidate;
        has_variant:=true;
        exit;
      end if;
    end loop;

    variant_receipt:=jsonb_build_object(
      'difficulty',p.difficulty,'win_count',completed_wins,
      'wins_required',variant_threshold,'variant',null
    );
    if has_variant then
      update public.bf_card_variants
         set founder_id=case when discovered_at is null then p_user else founder_id end,
             founder_username=case when discovered_at is null
               then (select username from public.profiles where id=p_user)
               else founder_username end,
             discovered_at=coalesce(discovered_at,clock_timestamp())
       where id=chosen.id;
      insert into public.bf_variant_ownership(user_id,variant_id)
        values(p_user,chosen.id) on conflict do nothing;
      variant_json:=public.bf_variant_info(chosen.id)
        || jsonb_build_object('owned',true,'owned_quantity',1);
      variant_receipt:=jsonb_set(variant_receipt,'{variant}',variant_json,true);
    end if;
    reward_receipt:=reward_receipt||jsonb_build_object('variant_milestone',variant_receipt);
    update public.bf_beastdoku_puzzles set receipt=reward_receipt where id=p.id;
  end if;

  return public.bf_beastdoku_state(p_user,p.id);
end
$$;

notify pgrst,'reload schema';
commit;
