-- New matches: five-card opening hands, one draw before Turns 2–6.
-- Existing active/completed snapshots retain their original full-hand rules.
begin;
alter table public.matches add column if not exists starting_hand_size integer not null default 12 check(starting_hand_size in(5,12));
alter table public.bf_matches add column if not exists starting_hand_size integer not null default 12 check(starting_hand_size in(5,12));

create or replace function public.bf_dealt_count(p_size integer,p_turn integer)
returns integer language sql immutable set search_path=public,pg_temp as $$
  select least(12,p_size+least(5,greatest(0,p_turn-1)));
$$;
create or replace function public.bf_shuffle_deck(p_deck jsonb)
returns jsonb language sql volatile set search_path=public,pg_temp as $$
  select jsonb_agg(c||jsonb_build_object('slot',ord-1) order by ord) from (
    select c,row_number() over(order by shuffle) ord from (
      select c,gen_random_uuid() shuffle from jsonb_array_elements(p_deck) c
    ) randomized
  ) numbered;
$$;
create or replace function public.bf_solo_hand(p_deck jsonb,p_log jsonb,p_seat integer,p_turn integer,p_size integer)
returns jsonb language sql immutable set search_path=public,pg_temp as $$
  with copies as (
    select x as c,ord::integer-1 as slot,
      row_number() over(partition by x->>'id' order by ord) copy_no
    from jsonb_array_elements(p_deck) with ordinality a(x,ord)
  )
  select coalesce(jsonb_agg(c||jsonb_build_object('slot',slot) order by slot),'[]')
  from copies where slot<public.bf_dealt_count(p_size,p_turn)
    and copy_no>(select count(*) from jsonb_array_elements(p_log) t
      cross join lateral jsonb_array_elements(t->'choices') previous
      where (previous->>'seat')::integer=p_seat and previous->>'card_id'=c->>'id');
$$;

-- Keep the audited auth, locks, snapshots, scoring, disconnect and reward code.
-- Exact replacements abort if the installed engine no longer has these anchors.
do $patch$
declare body text; patch record;
begin
  for patch in select * from (values
    ('public.start_match(text,text,uuid,jsonb)',
      $old$jsonb_build_object('deck',deck)$old$,
      $new$jsonb_build_object('deck',public.bf_shuffle_deck(deck))$new$),
    ('public.start_match(text,text,uuid,jsonb)',
      $old$set deck_snapshot=jsonb_set(deck_snapshot,'{participants}',roster)$old$,
      $new$set starting_hand_size=5,deck_snapshot=jsonb_set(deck_snapshot,'{participants}',roster)$new$),
    ('public.bf_start(uuid)',
      $old$insert into public.bf_matches(room_id,deadline,scores)
    values(p_room,$old$,
      $new$update public.bf_seats set deck=public.bf_shuffle_deck(deck) where room_id=p_room;
  insert into public.bf_matches(room_id,starting_hand_size,deadline,scores)
    values(p_room,5,$new$),
    ('public.play_match_turn(uuid,uuid,jsonb)',
      $old$with copies as (
      select x as c,ord::integer-1 as slot,row_number() over(partition by x->>'id' order by ord) as copy_no
      from jsonb_array_elements(deck) with ordinality a(x,ord)
    )
    select coalesce(jsonb_agg(c||jsonb_build_object('slot',slot)),'[]') into hand from copies
      where copy_no>(select count(*) from jsonb_array_elements(m.turn_log) t
        cross join lateral jsonb_array_elements(t->'choices') previous
        where (previous->>'seat')::integer=seat_no and previous->>'card_id'=c->>'id');$old$,
      $new$hand:=public.bf_solo_hand(deck,m.turn_log,seat_no,turn_no,m.starting_hand_size);$new$),
    ('public.play_match_turn(uuid,uuid,jsonb)',
      $old$select x into card from jsonb_array_elements(deck) x where (x->>'id')::uuid=card_id limit 1;$old$,
      $new$hand:=public.bf_solo_hand(deck,m.turn_log,seat_no,turn_no,m.starting_hand_size);
    select x into card from jsonb_array_elements(hand) x where (x->>'id')::uuid=card_id limit 1;$new$),
    ('public.play_match_turn(uuid,uuid,jsonb)',
      $old$A participant played a card outside the match deck$old$,
      $new$That card has not been drawn or was already discarded$new$),
    ('public.bf_bot_slot(uuid,integer)',
      $old$where s.room_id=r.id and s.seat=p_seat and not exists($old$,
      $new$where s.room_id=r.id and s.seat=p_seat
      and (card->>'slot')::integer<public.bf_dealt_count(m.starting_hand_size,m.turn) and not exists($new$),
    ('public.bf_online_state(uuid)',
      $old$where not exists(select 1 from public.bf_submissions x where x.match_id=m.id and x.seat=me.seat$old$,
      $new$where m.id is not null and (c->>'slot')::integer<public.bf_dealt_count(m.starting_hand_size,m.turn)
      and not exists(select 1 from public.bf_submissions x where x.match_id=m.id and x.seat=me.seat$new$),
    ('public.bf_online_state(uuid)',
      $old$'seat',me.seat,'hand',hand,'bot_controlled'$old$,
      $new$'seat',me.seat,'hand',hand,'submitted_slot',(select slot from public.bf_submissions where match_id=m.id and turn=m.turn and seat=me.seat),'draw_pile_count',case when m.id is null then 12 else 12-public.bf_dealt_count(m.starting_hand_size,m.turn) end,'bot_controlled'$new$),
    ('public.bf_online_action(text,jsonb)',
      $old$select slot into existing_slot from public.bf_submissions where match_id=m.id and turn=m.turn and seat=me.seat;$old$,
      $new$if target>=public.bf_dealt_count(m.starting_hand_size,m.turn) then raise exception 'That card has not been drawn yet'; end if;
    select slot into existing_slot from public.bf_submissions where match_id=m.id and turn=m.turn and seat=me.seat;$new$),
    ('public.bf_worker_tick()',
      $old$from jsonb_array_elements(s.deck) c where not exists($old$,
      $new$from jsonb_array_elements(s.deck) c
            where (c->>'slot')::integer<public.bf_dealt_count(m.starting_hand_size,m.turn) and not exists($new$)
  ) as replacements(signature,old_text,new_text)
  loop
    body:=pg_get_functiondef(patch.signature::regprocedure);
    if strpos(body,patch.old_text)=0 then raise exception 'Draw migration engine mismatch: %',patch.signature; end if;
    execute replace(body,patch.old_text,patch.new_text);
  end loop;
end $patch$;

-- Modern solo clients pin the turn. A lost-response retry returns the old
-- response rather than consuming another physical copy or advancing twice.
create or replace function public.play_match_turn(p_match_id uuid,p_human_card_id uuid,p_bot_choices jsonb,p_expected_turn integer)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.matches; last_result jsonb;
begin
  if p_expected_turn is null or p_expected_turn not between 1 and 6 then raise exception 'Invalid turn'; end if;
  select * into m from public.matches where id=p_match_id and owner_id=auth.uid() for update;
  if m.id is null then raise exception 'Match not found'; end if;
  if m.current_turn=p_expected_turn then
    last_result:=m.turn_log->(p_expected_turn-1);
    if exists(select 1 from jsonb_array_elements(last_result->'choices') c
      where (c->>'seat')::integer=0 and c->>'card_id'=p_human_card_id::text) then
      return last_result||jsonb_build_object('complete',p_expected_turn=6);
    end if;
    raise exception 'This turn has already resolved';
  end if;
  if m.current_turn<>p_expected_turn-1 then raise exception 'Stale or out-of-order turn'; end if;
  return public.play_match_turn(p_match_id,p_human_card_id,p_bot_choices);
end $$;
revoke all on function public.bf_dealt_count(integer,integer),public.bf_shuffle_deck(jsonb),
  public.bf_solo_hand(jsonb,jsonb,integer,integer,integer) from public,anon,authenticated;
revoke all on function public.play_match_turn(uuid,uuid,jsonb,integer) from public,anon;
grant execute on function public.play_match_turn(uuid,uuid,jsonb,integer) to authenticated;
notify pgrst,'reload schema';
commit;
