begin;
set local lock_timeout='5s';
set local statement_timeout='90s';

do $kind$
declare v_constraint text;
begin
  select pg_get_constraintdef(oid) into v_constraint from pg_constraint
    where conrelid='public.bf_coin_events'::regclass and conname='bf_coin_events_kind_check';
  if v_constraint is null then raise exception 'Missing coin event kind constraint'; end if;
  if strpos(v_constraint,'multiplayer_bonus')=0 then
    alter table public.bf_coin_events drop constraint bf_coin_events_kind_check;
    execute 'alter table public.bf_coin_events add constraint bf_coin_events_kind_check '
      ||replace(v_constraint,'CHECK (','CHECK (kind = ''multiplayer_bonus'' OR ');
  end if;
end
$kind$;

-- Existing human multiplier helpers remain unchanged for account XP.
create or replace function public.bf_human_match_finish_coin_bonus(
  p_user uuid,p_game text,p_match uuid,p_outcome text,p_humans uuid[],p_forfeited boolean
) returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_bonus integer;
  v_skip text:=current_setting('bf.weekend_skip_xp',true);
  v_account_skip text:=current_setting('bf.weekend_skip_account_xp',true);
  v_pet_skip text:=current_setting('bf.weekend_skip_pet_xp',true);
begin
  if p_match is null or p_game is null or coalesce(p_forfeited,true)
    or p_outcome is null or p_outcome not in('win','loss','draw')
    or public.bf_human_match_reward_multiplier(p_user,p_humans)<>2 then return 0; end if;
  v_bonus:=case when p_outcome='win' then 250 else 100 end;
  perform public.bf_credit_coins(p_user,'human-match-finish:'||p_game||':'||p_match::text,
    'multiplayer_bonus',v_bonus,jsonb_build_object(
      'game',p_game,'match_id',p_match,'outcome',p_outcome,
      'human_match_coin_bonus',v_bonus,'fixed_coin_reward',true));
  perform set_config('bf.weekend_skip_xp',coalesce(v_skip,''),true);
  perform set_config('bf.weekend_skip_account_xp',coalesce(v_account_skip,''),true);
  perform set_config('bf.weekend_skip_pet_xp',coalesce(v_pet_skip,''),true);
  select amount into v_bonus from public.bf_coin_events
    where user_id=p_user and event_key='human-match-finish:'||p_game||':'||p_match::text;
  return coalesce(v_bonus,0);
end $$;
revoke all on function public.bf_human_match_finish_coin_bonus(uuid,text,uuid,text,uuid[],boolean)
  from public,anon,authenticated;

-- NULL distinguishes historical multiplied receipts from the new flat policy.
alter table public.bf_rewards add column if not exists human_match_coin_bonus integer;
alter table public.bf_complex_match_rewards add column if not exists human_match_coin_bonus integer;

-- Keep source patches narrow and fail rather than overwrite an unknown live RPC.
create or replace function pg_temp.patch_flat_bonus(p_signature text,p_old text,p_new text,p_count integer default 1)
returns void language plpgsql as $$
declare v_source text:=pg_get_functiondef(p_signature::regprocedure);
begin
  if (length(v_source)-length(replace(v_source,p_old,'')))/length(p_old)<>p_count then
    raise exception 'Unexpected flat multiplayer bonus anchor in %',p_signature;
  end if;
  execute replace(v_source,p_old,p_new);
end $$;

-- This migration is transactional; the coin-reward marker gates every patch.
do $patch$
begin
  if strpos(pg_get_functiondef('public.bf_match_coin_reward()'::regprocedure),'flat_human_coins_774')>0 then return; end if;

  perform pg_temp.patch_flat_bonus('public.bf_match_coin_reward()',
    '  human_scaled_reward bigint := 0;',
    '  human_scaled_reward bigint := 0;
  finish_bonus integer:=0; -- flat_human_coins_774');
  perform pg_temp.patch_flat_bonus('public.bf_match_coin_reward()',
    $old$    human_scaled_reward := public.bf_human_match_positive_reward(
      uid, human_ids, base_reward
    );$old$,
    $new$    human_scaled_reward := base_reward;
    finish_bonus:=public.bf_human_match_finish_coin_bonus(
      uid,'arena',mid,outcome,human_ids,
      exists(select 1 from public.bf_seats where room_id=room and user_id=uid and forfeited_at is not null));
    update public.bf_rewards set human_match_coin_bonus=finish_bonus where match_id=mid and user_id=uid;$new$);
  perform pg_temp.patch_flat_bonus('public.bf_match_coin_reward()',
    $old$'base_match_coin_reward', base_reward$old$,
    $new$'base_match_coin_reward', base_reward,
        'human_match_coin_bonus',finish_bonus,'human_match_coin_multiplier',1$new$);

  -- No finish bonus is attached to first-win, per-card, sweep or streak extras.
  perform pg_temp.patch_flat_bonus('public.bf_award_minigame_daily_first_win(uuid,text,uuid,timestamp with time zone)',
    'coin_amount := 100 * human_multiplier;','coin_amount := 100;');
  perform pg_temp.patch_flat_bonus('public.bf_award_minigame_daily_first_win(uuid,text,uuid,timestamp with time zone)',
    '100 * human_multiplier * weekend_multiplier, xp_amount,','100 * weekend_multiplier, xp_amount,');
  perform pg_temp.patch_flat_bonus('public.bf_mini_award_youknow_card_play()',
    'human_multiplier::bigint,','1::bigint,');

  -- Mini-games share one canonical settlement. Keep the XP helper calls intact.
  perform pg_temp.patch_flat_bonus('public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)',
    $old$main_coin_amount := public.bf_human_match_positive_reward(
              s.user_id, original_human_ids, main_coin_amount::bigint
            )::integer * weekend_multiplier;$old$,
    'main_coin_amount := main_coin_amount * weekend_multiplier;');
  perform pg_temp.patch_flat_bonus('public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)',
    $old$card_play_coins := public.bf_human_match_positive_reward(
              s.user_id, original_human_ids, card_play_coins::bigint
            )::integer * weekend_multiplier;$old$,
    'card_play_coins := card_play_coins * weekend_multiplier;');
  perform pg_temp.patch_flat_bonus('public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)',
    $old$            amount := public.bf_human_match_positive_reward(
              s.user_id, original_human_ids, amount::bigint
            )::integer;$old$,
    '            -- Only the existing weekend/supporter bonus scales base coins.');
  perform pg_temp.patch_flat_bonus('public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)',
    $old$    END LOOP;
  END IF;
  UPDATE public.bf_mini_rooms SET state=p_state$old$,
    $new$      -- One flat finish award, after stakes, shields and normal bonuses.
      amount:=public.bf_human_match_finish_coin_bonus(
        s.user_id,r.game,p_room,outcome,original_human_ids,s.forfeited);
      p_state:=jsonb_set(p_state,'{results}',(select jsonb_agg(
        case when (x->>'seat')::integer=s.seat then x||jsonb_build_object(
          'coins',coalesce((x->>'coins')::integer,0)+amount,
          'human_match_coin_bonus',amount,'human_match_coin_multiplier',1)
        else x end order by ord)
        from jsonb_array_elements(p_state->'results') with ordinality d(x,ord)));
    END LOOP;
  END IF;
  UPDATE public.bf_mini_rooms SET state=p_state$new$);

  -- Complex Mode: the existing reward receipt is itself the once-only boundary.
  perform pg_temp.patch_flat_bonus('public.bf_complex_settle_completed_match(uuid,uuid)',
    'v_base_bonus * v_weekend_multiplier * v_human_multiplier;',
    'v_base_bonus * v_weekend_multiplier;');
  perform pg_temp.patch_flat_bonus('public.bf_complex_settle_completed_match(uuid,uuid)',
    'v_lane_sweep_bonus * v_human_multiplier * v_lane_sweep_weekend_multiplier;',
    'v_lane_sweep_bonus * v_lane_sweep_weekend_multiplier;');
end
$patch$;

-- Insert triggers award a flat bonus after the authoritative outcome receipt.
-- Historical rows are not touched.
create or replace function public.bf_complex_flat_finish_bonus()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_match public.bf_complex_matches; v_bonus integer:=0;
begin
  select * into v_match from public.bf_complex_matches where id=new.match_id;
  if v_match.status='complete' and v_match.roguelite_run_id is null
    and not coalesce(v_match.guest_is_bot,false) then
    v_bonus:=public.bf_human_match_finish_coin_bonus(new.user_id,'complex',new.match_id,new.outcome,
      array[v_match.host_user_id,v_match.guest_user_id],false);
  end if;
  update public.bf_complex_match_rewards set human_match_coin_bonus=v_bonus
    where match_id=new.match_id and user_id=new.user_id;
  return new;
end $$;
revoke all on function public.bf_complex_flat_finish_bonus() from public,anon,authenticated;
drop trigger if exists bf_complex_flat_finish_bonus on public.bf_complex_match_rewards;
create trigger bf_complex_flat_finish_bonus after insert on public.bf_complex_match_rewards
for each row execute function public.bf_complex_flat_finish_bonus();

do $patch$
begin
  if strpos(pg_get_functiondef('public.bf_complex_match_load(uuid,uuid)'::regprocedure),
    '''human_match_coin_bonus'', human_match_coin_bonus')=0 then
    perform pg_temp.patch_flat_bonus('public.bf_complex_match_load(uuid,uuid)',
      '''human_match_multiplier'', human_match_multiplier',
      '''human_match_multiplier'', human_match_multiplier,
    ''human_match_coin_bonus'', human_match_coin_bonus');
  end if;

  if strpos(pg_get_functiondef('public.bf_trophy_wars_reward_coop_player(uuid,uuid,boolean,jsonb,boolean)'::regprocedure),
    'flat_human_coins_774')=0 then
    perform pg_temp.patch_flat_bonus('public.bf_trophy_wars_reward_coop_player(uuid,uuid,boolean,jsonb,boolean)',
      '  coin_amount integer;','  coin_amount integer;
  finish_bonus integer:=0; -- flat_human_coins_774');
    perform pg_temp.patch_flat_bonus('public.bf_trophy_wars_reward_coop_player(uuid,uuid,boolean,jsonb,boolean)',
      $old$  coin_amount := public.bf_human_match_positive_reward(
    p_user_id, original_human_ids, coin_amount::bigint
  )::integer;$old$,
      '  -- Human coin rewards now use one separate flat finish award.');
    perform pg_temp.patch_flat_bonus('public.bf_trophy_wars_reward_coop_player(uuid,uuid,boolean,jsonb,boolean)',
      $old$  return jsonb_build_object('winner',case when p_won then 'south' else 'north' end,$old$,
      $new$  finish_bonus:=public.bf_human_match_finish_coin_bonus(p_user_id,'trophy_wars',p_match_id,
    case when p_won then 'win' else 'loss' end,original_human_ids,p_forfeited);
  coin_amount:=coin_amount+finish_bonus;
  return jsonb_build_object('human_match_coin_bonus',finish_bonus,'human_match_coin_multiplier',1,
    'winner',case when p_won then 'south' else 'north' end,$new$);
  end if;

  if strpos(pg_get_functiondef('public.bf_room_raid_claim_reward(uuid,uuid)'::regprocedure),
    'flat_human_coins_774')=0 then
    perform pg_temp.patch_flat_bonus('public.bf_room_raid_claim_reward(uuid,uuid)',
      '  coin_amount integer := 0;','  coin_amount integer := 0;
  finish_bonus integer:=0; -- flat_human_coins_774');
    perform pg_temp.patch_flat_bonus('public.bf_room_raid_claim_reward(uuid,uuid)',
      $old$   coin_amount := public.bf_human_match_positive_reward(
     p_user, original_human_ids, coin_amount::bigint
   )::integer;$old$,
      '   -- Human coin rewards now use one separate flat finish award.');
    perform pg_temp.patch_flat_bonus('public.bf_room_raid_claim_reward(uuid,uuid)',
      '  reward:=reward||jsonb_build_object(',
      $new$  finish_bonus:=public.bf_human_match_finish_coin_bonus(p_user,'room_raid',p_room,'win',original_human_ids,false);
  reward:=jsonb_set(reward,'{coins}',to_jsonb(coin_amount+finish_bonus),true);
  reward:=reward||jsonb_build_object('human_match_coin_bonus',finish_bonus,'human_match_coin_multiplier',1,$new$);
  end if;
end
$patch$;

notify pgrst,'reload schema';
commit;
