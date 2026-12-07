-- Read only: resolve the signed-in player's original setup without exposing
-- any opponent decks. Existing start RPCs still validate and create matches.
begin;
create or replace function public.bf_arena_replay_settings(
 p_match_id uuid default null,p_room_id uuid default null
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();m public.matches;r public.bf_rooms;
 original jsonb;wanted uuid[];chosen uuid;settings jsonb;
begin
 if uid is null then raise exception 'Sign in before playing again';end if;
 if (p_match_id is null)=(p_room_id is null) then raise exception 'Choose one completed Arena battle';end if;
 if p_match_id is not null then
   select * into m from public.matches where id=p_match_id and owner_id=uid;
   if not found then raise exception 'Battle not found for this account';end if;
   if m.status='active' or m.outcome is null then raise exception 'Finish this battle before playing again';end if;
   select p->'deck' into original from jsonb_array_elements(m.deck_snapshot->'participants') p where (p->>'seat')::integer=0;
   settings:=jsonb_build_object('mode',m.mode,'difficulty',m.difficulty,'ranked',m.ranked);
 else
   select s.deck into original from public.bf_seats s
     where s.room_id=p_room_id and s.user_id=uid and not s.is_bot;
   if not found then raise exception 'You were not a player in this room';end if;
   select * into r from public.bf_rooms where id=p_room_id;
   if not exists(select 1 from public.bf_matches where room_id=r.id and state='completed') then
     raise exception 'Finish this battle before playing again';
   end if;
   settings:=jsonb_build_object('mode',r.mode,'difficulty',r.difficulty,'ranked',r.ranked,
     'kind',r.kind,'auto_fill',r.auto_fill,'wait_seconds',r.wait_seconds,
     'turn_seconds',r.turn_seconds,'grace_seconds',r.grace_seconds);
 end if;
 select array_agg((c->>'id')::uuid order by (c->>'id')::uuid) into wanted from jsonb_array_elements(original) c;
 if coalesce(array_length(wanted,1),0)<>12 then raise exception 'Original deck unavailable. Choose a deck from Arena setup';end if;
 -- Compare multisets: snapshots are shuffled and duplicate slots matter.
 select d.id into chosen from public.decks d where d.owner_id=uid
   and (select array_agg(card_id order by card_id) from unnest(d.card_ids) card_id)=wanted
   order by d.id limit 1;
 if chosen is null then raise exception 'The original deck was changed or removed. Choose a deck from Arena setup';end if;
 return settings||jsonb_build_object('deck_id',chosen);
end $$;
revoke all on function public.bf_arena_replay_settings(uuid,uuid) from public,anon;
grant execute on function public.bf_arena_replay_settings(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
