begin;

-- Arena-only progression. No historical rewards or minigames change this counter.
create table if not exists public.bf_arena_streaks (
 user_id uuid primary key references public.profiles(id) on delete cascade,
 current_streak integer not null default 0 check(current_streak>=0),
 updated_at timestamptz not null default clock_timestamp()
);
alter table public.bf_arena_streaks enable row level security;
revoke all on public.bf_arena_streaks from public,anon,authenticated;
grant select on public.bf_arena_streaks to authenticated,service_role;
drop policy if exists arena_streak_self on public.bf_arena_streaks;
create policy arena_streak_self on public.bf_arena_streaks for select to authenticated using(user_id=auth.uid());

create or replace function public.bf_assert_power_limit(p_cards jsonb)
returns void language plpgsql immutable set search_path=public,pg_temp as $$
declare excess integer;
begin
 select (card->>'power')::integer into excess
 from jsonb_array_elements(p_cards) card group by (card->>'power')::integer
 having count(*)>2 limit 1;
 if found then raise exception 'Deck may contain at most 2 cards of each Power (0–10). Power % exceeds the limit; edit your deck before playing.',excess;end if;
end $$;
revoke all on function public.bf_assert_power_limit(jsonb) from public,anon,authenticated;

-- Keep ownership, copy limits and existing snapshot/cosmetic/variant processing.
do $$
declare body text;old text;replacement text;
begin
 body:=pg_get_functiondef('public.validate_deck_cards()'::regprocedure);
 old:='  new.updated_at := now();';
 replacement:='  perform public.bf_assert_power_limit((select jsonb_agg(to_jsonb(c)) from unnest(new.card_ids) x(id) join public.cards c on c.id=x.id and c.owner_id=new.owner_id));
  new.updated_at := now();';
 if strpos(body,'bf_assert_power_limit')=0 then
  if strpos(body,old)=0 then raise exception 'Unexpected saved deck validation definition';end if;
  execute replace(body,old,replacement);
 end if;
 body:=pg_get_functiondef('public.bf_deck(uuid,uuid)'::regprocedure);
 old:='  if jsonb_array_length(coalesce(cards,''[]''))<>12 then';
 replacement:='  perform public.bf_assert_power_limit(cards);
  if jsonb_array_length(coalesce(cards,''[]''))<>12 then';
 if strpos(body,'bf_assert_power_limit')=0 then
  if strpos(body,old)=0 then raise exception 'Unexpected authoritative deck snapshot definition';end if;
  execute replace(body,old,replacement);
 end if;
 -- Human decks are refreshed first. Bots inherit a current legal human snapshot,
 -- including bots in pre-existing waiting rooms whose old deck is now invalid.
 body:=pg_get_functiondef('public.bf_start(uuid)'::regprocedure);
 old:='  update public.bf_rooms set status=''active''';
 replacement:='  update public.bf_seats set deck=(select h.deck from public.bf_seats h where h.room_id=p_room and not h.is_bot order by h.seat limit 1) where room_id=p_room and is_bot;
  for s in select * from public.bf_seats where room_id=p_room loop
    perform public.bf_assert_power_limit(s.deck);
  end loop;
  update public.bf_rooms set status=''active''';
 if strpos(body,'bf_assert_power_limit')=0 then
  if strpos(body,old)=0 then raise exception 'Unexpected online roster start definition';end if;
  execute replace(body,old,replacement);
 end if;
end $$;

-- The wallet lock serializes one-time arena receipts and streak changes together.
-- XP finalization already identifies outcome securely; never accept client totals.
create or replace function public.bf_match_coin_reward()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare rules public.bf_economy_rules; uid uuid; mid uuid; room uuid; xp integer;
 outcome text; mode text; prefix text; streak integer; base integer; bonus integer;
begin
 select * into rules from public.bf_economy_rules;
 if tg_table_name='matches' then
  if old.xp_awarded>0 or new.xp_awarded<=0 or new.status<>'completed' then return new;end if;
  uid:=new.owner_id;mid:=new.id;xp:=new.xp_awarded;outcome:=new.outcome;mode:=new.mode;prefix:='solo:';
 else
  uid:=new.user_id;mid:=new.match_id;xp:=new.xp;outcome:=new.outcome;prefix:='online:';
  select r.mode,r.id into mode,room from public.bf_matches m join public.bf_rooms r on r.id=m.room_id where m.id=mid;
 end if;
 if outcome not in ('win','loss','draw') or outcome is null then raise exception 'Invalid arena reward outcome';end if;
 insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
 perform 1 from public.bf_wallets where user_id=uid for update;
 if exists(select 1 from public.bf_coin_events where user_id=uid and event_key=prefix||mid) then return new;end if;
 insert into public.bf_arena_streaks(user_id) values(uid) on conflict do nothing;
 update public.bf_arena_streaks set current_streak=case when outcome='win' then current_streak+1 else 0 end,updated_at=clock_timestamp()
  where user_id=uid returning current_streak into streak;
 base:=case when outcome='draw' then rules.draw when outcome='loss' then rules.loss
  when mode='battle-royale' then rules.royale_win else rules.win end;
 bonus:=case when outcome='win' then streak*5 else 0 end;
 perform public.bf_credit_coins(uid,prefix||mid,'match',base+bonus,
  jsonb_strip_nulls(jsonb_build_object('match_id',mid,'room_id',room,'mode',mode,'outcome',outcome,'xp',xp,
   'base_coins',base,'streak_bonus',bonus,'win_streak',streak)));
 return new;
end $$;
revoke all on function public.bf_match_coin_reward() from public,anon,authenticated;

do $$
declare body text;old text;
begin
 body:=pg_get_functiondef('public.bf_economy_state()'::regprocedure);
 old:=' result:=public.bf_economy_state_base();';
 if strpos(body,'''battle_streak''')=0 then
  if strpos(body,old)=0 then raise exception 'Unexpected economy state definition';end if;
  execute replace(body,old,old||'
 result:=result||jsonb_build_object(''battle_streak'',(select jsonb_build_object(''current'',coalesce(s.current_streak,0),''next_bonus'',(coalesce(s.current_streak,0)+1)*5)
  from (select auth.uid() uid) u left join public.bf_arena_streaks s on s.user_id=u.uid));');
 end if;
end $$;

notify pgrst,'reload schema';
commit;
