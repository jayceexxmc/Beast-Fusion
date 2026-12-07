-- Preserve the original solo RPCs, but never accept browser-selected bot moves.
begin;
create or replace function public.bf_choose_hand(
  p_hand jsonb,p_difficulty text,p_mode text,p_turn integer,p_schedule jsonb,
  p_scores integer[],p_seat integer,p_likely numeric
) returns integer language plpgsql volatile set search_path=public,pg_temp as $$
declare c jsonb; ch jsonb:=p_schedule->(p_turn-1); future jsonb;
  best_slot integer; best_value numeric:=-1000; utility numeric; future_value numeric; power numeric;
  own_score integer:=p_scores[p_seat+1]; rival_score integer; i integer; value numeric;
begin
  if p_difficulty='easy' then
    select (x->>'slot')::integer into best_slot from jsonb_array_elements(p_hand) x order by random() limit 1;
    return best_slot;
  end if;
  select coalesce(max(score),0) into rival_score from unnest(p_scores) score;
  if p_mode='2v2' then
    own_score:=p_scores[p_seat+1]+p_scores[mod(p_seat+2,4)+1];
    rival_score:=p_scores[mod(p_seat+1,4)+1]+p_scores[mod(p_seat+3,4)+1];
  end if;
  for c in select x from jsonb_array_elements(p_hand) x loop
    power:=(c->>'power')::numeric;
    utility:=case when c->>'element'=ch->>'biome' then 1 else 0 end+
      case when ch->>'rank'='Highest' then power/10 else (10-power)/10 end+
      case when own_score<rival_score and c->>'element'=ch->>'biome' then 0.05 else 0 end;
    if p_difficulty='hard' then
      future_value:=0;
      if p_turn<6 then
        for i in p_turn..5 loop
          future:=p_schedule->i;
          value:=case when c->>'element'=future->>'biome' then 1 else 0 end+
            case when future->>'rank'='Highest' then power/10 else (10-power)/10 end;
          future_value:=greatest(future_value,value);
        end loop;
      end if;
      utility:=utility-future_value*0.35+
        case when (ch->>'rank'='Highest' and power>=p_likely) or (ch->>'rank'='Lowest' and power<=p_likely) then 0.3 else 0 end+
        case when own_score<rival_score and c->>'element'=ch->>'biome' then 0.2 else 0 end;
    end if;
    utility:=utility+random()*0.03;
    if utility>best_value then best_value:=utility; best_slot:=(c->>'slot')::integer; end if;
  end loop;
  return best_slot;
end $$;

create or replace function public.bf_bot_slot(p_match uuid,p_seat integer)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.bf_matches; r public.bf_rooms; hand jsonb; likely numeric;
begin
  select * into m from public.bf_matches where id=p_match;
  select * into r from public.bf_rooms where id=m.room_id;
  select coalesce(jsonb_agg(card),'[]') into hand
    from public.bf_seats s cross join lateral jsonb_array_elements(s.deck) card
    where s.room_id=r.id and s.seat=p_seat and not exists(
      select 1 from public.bf_submissions where match_id=p_match and seat=p_seat and slot=(card->>'slot')::integer);
  select coalesce(avg((card->>'power')::numeric),5) into likely
    from public.bf_turns t cross join lateral jsonb_array_elements(t.reveal->'cards') card
    where t.match_id=p_match and (card->>'seat')::integer<>p_seat
      and (r.mode<>'2v2' or mod((card->>'seat')::integer,2)<>mod(p_seat,2));
  return public.bf_choose_hand(hand,r.difficulty,r.mode,m.turn,r.schedule,m.scores,p_seat,likely);
end $$;

-- Keep the audited deck construction and original return type intact.
do $$ begin
  if to_regprocedure('public.bf_solo_start(text,text,uuid,jsonb)') is null then
    alter function public.start_match(text,text,uuid,jsonb) rename to bf_solo_start;
  end if;
end $$;
create or replace function public.start_match(p_mode text,p_difficulty text,p_deck_id uuid,p_schedule jsonb default null)
returns public.matches language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.matches; part jsonb; roster jsonb:='[]'; names text[]; bot_name text;
begin
  perform public.bf_deck(auth.uid(),p_deck_id);
  m:=public.bf_solo_start(p_mode,p_difficulty,p_deck_id,p_schedule);
  select array[username] into names from public.profiles where id=auth.uid();
  for part in select x from jsonb_array_elements(m.deck_snapshot->'participants') x loop
    if not (part->>'is_human')::boolean then
      loop
        bot_name:=public.bf_bot_name(gen_random_uuid());
        exit when not bot_name=any(names);
      end loop;
      names:=array_append(names,bot_name);
      part:=part||jsonb_build_object('name',bot_name,'is_bot',true);
    end if;
    roster:=roster||jsonb_build_array(part);
  end loop;
  update public.matches set deck_snapshot=jsonb_set(deck_snapshot,'{participants}',roster)
    where id=m.id returning * into m;
  return m;
end $$;

create or replace function public.play_match_turn(p_match_id uuid,p_human_card_id uuid,p_bot_choices jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare m public.matches; turn_no integer; seats integer; seat_no integer; deck jsonb; hand jsonb;
  choices jsonb; picked jsonb; card jsonb; played jsonb:='[]'; challenge jsonb;
  chosen_slot integer; likely numeric; points integer[]; new_scores integer[]; result jsonb;
  deck_copies integer; played_copies integer; card_id uuid;
begin
  select * into m from public.matches where id=p_match_id and owner_id=auth.uid() for update;
  if m.id is null then raise exception 'Match not found'; end if;
  if m.status<>'active' or m.current_turn>=6 then raise exception 'This match is already complete'; end if;
  turn_no:=m.current_turn+1; challenge:=m.schedule->(turn_no-1); seats:=array_length(m.scores,1);
  choices:=jsonb_build_array(jsonb_build_object('seat',0,'card_id',p_human_card_id));
  -- p_bot_choices remains only for backwards-compatible clients. Ignore it.
  for seat_no in 1..seats-1 loop
    select p->'deck' into deck from jsonb_array_elements(m.deck_snapshot->'participants') p where (p->>'seat')::integer=seat_no;
    with copies as (
      select x as c,ord::integer-1 as slot,row_number() over(partition by x->>'id' order by ord) as copy_no
      from jsonb_array_elements(deck) with ordinality a(x,ord)
    )
    select coalesce(jsonb_agg(c||jsonb_build_object('slot',slot)),'[]') into hand from copies
      where copy_no>(select count(*) from jsonb_array_elements(m.turn_log) t
        cross join lateral jsonb_array_elements(t->'choices') previous
        where (previous->>'seat')::integer=seat_no and previous->>'card_id'=c->>'id');
    -- Infer opponents only from prior revealed turns, not this human's selection.
    select coalesce(avg((old_card->>'power')::numeric),5) into likely
      from jsonb_array_elements(m.turn_log) t cross join lateral jsonb_array_elements(t->'choices') previous
      cross join lateral (
        select x as old_card from jsonb_array_elements(
          (select p->'deck' from jsonb_array_elements(m.deck_snapshot->'participants') p where p->>'seat'=previous->>'seat')) x
        where x->>'id'=previous->>'card_id' limit 1
      ) old
      where (previous->>'seat')::integer<>seat_no
        and (m.mode<>'2v2' or mod((previous->>'seat')::integer,2)<>mod(seat_no,2));
    chosen_slot:=public.bf_choose_hand(hand,m.difficulty,m.mode,turn_no,m.schedule,m.scores,seat_no,likely);
    select x into card from jsonb_array_elements(hand) x where (x->>'slot')::integer=chosen_slot;
    choices:=choices||jsonb_build_array(jsonb_build_object('seat',seat_no,'card_id',card->>'id'));
  end loop;
  for picked in select x from jsonb_array_elements(choices) x loop
    seat_no:=(picked->>'seat')::integer; card_id:=(picked->>'card_id')::uuid;
    select p->'deck' into deck from jsonb_array_elements(m.deck_snapshot->'participants') p where (p->>'seat')::integer=seat_no;
    select x into card from jsonb_array_elements(deck) x where (x->>'id')::uuid=card_id limit 1;
    if card is null then raise exception 'A participant played a card outside the match deck'; end if;
    select count(*) into deck_copies from jsonb_array_elements(deck) x where (x->>'id')::uuid=card_id;
    select count(*) into played_copies from jsonb_array_elements(m.turn_log) t
      cross join lateral jsonb_array_elements(t->'choices') previous
      where (previous->>'seat')::integer=seat_no and (previous->>'card_id')::uuid=card_id;
    if played_copies>=deck_copies then raise exception 'A played card copy cannot be reused'; end if;
    played:=played||jsonb_build_array(card||jsonb_build_object('seat',seat_no));
  end loop;
  points:=public.bf_score(played,challenge); new_scores:=m.scores;
  for seat_no in 1..seats loop new_scores[seat_no]:=new_scores[seat_no]+points[seat_no]; end loop;
  result:=jsonb_build_object('turn',turn_no,'element',challenge->>'biome','objective',challenge->>'rank',
    'choices',choices,'points',to_jsonb(points),'scores',to_jsonb(new_scores));
  update public.matches set current_turn=turn_no,scores=new_scores,
    turn_log=turn_log||jsonb_build_array(result),
    status=case when turn_no=6 then 'completed' else status end,
    completed_at=case when turn_no=6 then now() else completed_at end where id=m.id;
  return result||jsonb_build_object('complete',turn_no=6);
end $$;
revoke all on function public.bf_choose_hand(jsonb,text,text,integer,jsonb,integer[],integer,numeric),
  public.bf_solo_start(text,text,uuid,jsonb),public.bf_bot_slot(uuid,integer) from public,anon,authenticated;
revoke all on function public.start_match(text,text,uuid,jsonb),public.play_match_turn(uuid,uuid,jsonb) from public,anon;
grant execute on function public.start_match(text,text,uuid,jsonb),public.play_match_turn(uuid,uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
