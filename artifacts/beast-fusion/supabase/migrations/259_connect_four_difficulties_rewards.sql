begin;

alter table public.bf_mini_rooms
  add column if not exists connect_four_difficulty text not null default 'normal';
update public.bf_mini_rooms set connect_four_difficulty='normal' where connect_four_difficulty is null;
alter table public.bf_mini_rooms
  alter column connect_four_difficulty set default 'normal',
  alter column connect_four_difficulty set not null;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.bf_mini_rooms'::regclass
      and conname='bf_mini_rooms_connect_four_difficulty_check'
  ) then
    alter table public.bf_mini_rooms
      add constraint bf_mini_rooms_connect_four_difficulty_check
      check (connect_four_difficulty in ('easy','normal','hard'));
  end if;
end
$$;

create or replace function public.bf_connect_four_reward(p_difficulty text, p_outcome text)
returns jsonb
language sql immutable strict parallel safe
as $function$
  select case p_difficulty
    when 'easy' then case p_outcome
      when 'win' then '{"xp":50,"coins":25}'::jsonb
      when 'draw' then '{"xp":25,"coins":12}'::jsonb
      when 'loss' then '{"xp":25,"coins":5}'::jsonb
    end
    when 'normal' then case p_outcome
      when 'win' then '{"xp":100,"coins":50}'::jsonb
      when 'draw' then '{"xp":50,"coins":25}'::jsonb
      when 'loss' then '{"xp":25,"coins":5}'::jsonb
    end
    when 'hard' then case p_outcome
      when 'win' then '{"xp":800,"coins":400}'::jsonb
      when 'draw' then '{"xp":400,"coins":200}'::jsonb
      when 'loss' then '{"xp":50,"coins":10}'::jsonb
    end
  end
$function$;
revoke all on function public.bf_connect_four_reward(text,text) from public,anon,authenticated;

-- Keep the existing minigame XP receipt table compatible with Checkers-equivalent rewards.
do $$
declare xp_att smallint; constraint_row record;
begin
  select attnum into xp_att from pg_attribute
  where attrelid='public.bf_mini_xp_rewards'::regclass and attname='xp' and not attisdropped;
  for constraint_row in
    select conname from pg_constraint
    where conrelid='public.bf_mini_xp_rewards'::regclass and contype='c' and xp_att=any(conkey)
  loop
    execute format('alter table public.bf_mini_xp_rewards drop constraint %I',constraint_row.conname);
  end loop;
  alter table public.bf_mini_xp_rewards
    add constraint bf_mini_xp_rewards_xp_difficulty_check
    check (xp in (25,40,50,70,100,200,400,800));
end
$$;

create or replace function public.bf_mini_lobby(p_action text, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare rid uuid;enabled boolean:=false;game_value text;available integer;difficulty_value text;
begin
 if p_action='ready' then enabled:=coalesce((p_payload->>'use_coin_shield')::boolean,false);end if;
 if p_action in('create','create_public') then
  if p_payload->>'game'='connect_four' then
   difficulty_value:=coalesce(nullif(p_payload->>'connect_four_difficulty',''),'normal');
   if difficulty_value not in('easy','normal','hard') then raise exception 'Choose Easy, Normal or Hard difficulty';end if;
  elsif p_payload?'connect_four_difficulty' then
   raise exception 'Connect Four difficulty is only available for Connect Four rooms';
  end if;
 end if;
 rid:=public.bf_mini_lobby_before_shield_opt_in(p_action,p_payload);
 if difficulty_value is not null then
  update public.bf_mini_rooms set connect_four_difficulty=difficulty_value
   where id=rid and game='connect_four' and status='waiting';
 end if;
 if p_action='ready' then
  select game into game_value from public.bf_mini_rooms where id=rid;
  if enabled then
   if game_value not in('youknow','blackjack') then raise exception 'Coin Shields are only available for YouKnow and Blackjack';end if;
   select balance into available from public.bf_coin_shields where user_id=auth.uid() for update;
   if coalesce(available,0)<1 then raise exception 'You do not have a Coin Shield available';end if;
  end if;
  update public.bf_mini_seats set coin_shield_opt_in=enabled
   where room_id=rid and user_id=auth.uid() and not is_bot;
 end if;
 return rid;
end
$function$;

-- Patch the live RPC definition rather than replacing later minigame and shield behavior.
do $migration$
declare definition text; old text; replacement text;
begin
  definition:=pg_get_functiondef('public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)'::regprocedure);
  old:=$old$r.game IN('war','youknow') THEN$old$;
  if position(old in definition)=0 then raise exception 'Unexpected minigame commit profile-lock definition'; end if;
  definition:=replace(definition,old,$new$r.game IN('war','youknow','connect_four') THEN$new$);

  old:=$old$IF jsonb_array_length(p_state->'results')<>r.capacity THEN RAISE EXCEPTION 'Invalid results'; END IF;$old$;
  if position(old in definition)=0 then raise exception 'Unexpected minigame commit result validation'; end if;
  replacement:=$new$IF jsonb_array_length(p_state->'results')<>r.capacity THEN RAISE EXCEPTION 'Invalid results'; END IF;
    IF r.game='connect_four' THEN
      p_state:=jsonb_set(p_state,'{results}',(
        SELECT jsonb_agg(x||jsonb_build_object('coins',
          (public.bf_connect_four_reward(r.connect_four_difficulty,x->>'outcome')->>'coins')::integer) ORDER BY ord)
        FROM jsonb_array_elements(p_state->'results') WITH ORDINALITY d(x,ord)));
    END IF;$new$;
  definition:=replace(definition,old,replacement);

  old:=$old$amount:=CASE WHEN r.game='blackjack'
          THEN CASE outcome WHEN 'win' THEN s.bet*CASE WHEN r.reward_version>=4 THEN 2 ELSE 3 END WHEN 'draw' THEN s.bet ELSE 0 END
          ELSE CASE outcome WHEN 'win' THEN 20 WHEN 'draw' THEN 10 ELSE 5 END END;$old$;
  if position(old in definition)=0 then raise exception 'Unexpected minigame commit payout definition'; end if;
  replacement:=$new$amount:=CASE WHEN r.game='blackjack'
          THEN CASE outcome WHEN 'win' THEN s.bet*CASE WHEN r.reward_version>=4 THEN 2 ELSE 3 END WHEN 'draw' THEN s.bet ELSE 0 END
          WHEN r.game='connect_four' THEN
            (public.bf_connect_four_reward(r.connect_four_difficulty,outcome)->>'coins')::integer
          ELSE CASE outcome WHEN 'win' THEN 20 WHEN 'draw' THEN 10 ELSE 5 END END;$new$;
  definition:=replace(definition,old,replacement);
  execute definition;

  definition:=pg_get_functiondef('public.bf_mini_award_xp()'::regprocedure);
  old:=$old$new.game not in('war','youknow')$old$;
  if position(old in definition)=0 then raise exception 'Unexpected minigame XP eligibility definition'; end if;
  definition:=replace(definition,old,$new$new.game not in('war','youknow','connect_four')$new$);
  old:=$old$earned:=case result->>'outcome' when 'win' then 100 when 'loss' then 40 else 70 end;$old$;
  if position(old in definition)=0 then raise exception 'Unexpected minigame XP payout definition'; end if;
  replacement:=$new$earned:=CASE WHEN new.game='connect_four'
    THEN (public.bf_connect_four_reward(new.connect_four_difficulty,result->>'outcome')->>'xp')::integer
    ELSE CASE result->>'outcome' when 'win' then 100 when 'loss' then 40 else 70 end
  END;$new$;
  definition:=replace(definition,old,replacement);
  execute definition;
end
$migration$;

commit;
