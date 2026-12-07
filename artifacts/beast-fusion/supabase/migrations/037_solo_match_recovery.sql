begin;
alter table public.matches add column last_action_at timestamptz not null default clock_timestamp();
-- Give old stranded games their actual age, not a fresh grace period.
update public.matches set last_action_at=created_at where status='active';
create index bf_solo_pending_recovery on public.matches(last_action_at)
 where status='active' or (status='completed' and outcome is null);

create function public.bf_solo_action_time() returns trigger language plpgsql
security definer set search_path=public,pg_temp as $$
begin
 if new.current_turn<>old.current_turn then new.last_action_at:=clock_timestamp(); end if;
 return new;
end $$;
create trigger bf_solo_action_time before update on public.matches
for each row execute function public.bf_solo_action_time();
revoke all on function public.bf_solo_action_time() from public,anon,authenticated;

-- Private helper. Reuse the live engine, discard rules, scoring and reward RPC.
-- A timeout picks the first legal, already-drawn original slot, never by Power.
create function public.bf_solo_auto_finish(p_id uuid) returns jsonb language plpgsql
security definer set search_path=public,pg_temp as $$
declare m public.matches; hand jsonb; deck jsonb; choice uuid; old_sub text;
begin
 select * into m from public.matches where id=p_id for update;
 if m.id is null then raise exception 'Match not found'; end if;
 old_sub:=current_setting('request.jwt.claim.sub',true);
 perform set_config('request.jwt.claim.sub',m.owner_id::text,true);
 begin
  while m.status='active' and m.current_turn<6 loop
   select p->'deck' into deck from jsonb_array_elements(m.deck_snapshot->'participants') p where (p->>'seat')::integer=0;
   hand:=public.bf_solo_hand(deck,m.turn_log,0,m.current_turn+1,m.starting_hand_size);
   select (c->>'id')::uuid into choice from jsonb_array_elements(hand) c order by (c->>'slot')::integer limit 1;
   if choice is null then raise exception 'Saved match has no legal automatic choice'; end if;
   perform public.play_match_turn(m.id,choice,'[]'::jsonb,m.current_turn+1);
   select * into m from public.matches where id=p_id;
  end loop;
  if m.status='completed' then perform public.finish_match(m.id); end if;
 exception when others then
  perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);raise;
 end;
 perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 select * into m from public.matches where id=p_id;
 return to_jsonb(m);
end $$;
revoke all on function public.bf_solo_auto_finish(uuid) from public,anon,authenticated;
grant execute on function public.bf_solo_auto_finish(uuid) to service_role;

create function public.bf_solo_recover(p_match_id uuid default null,p_complete boolean default false)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid(); m public.matches; active jsonb; completed jsonb;
begin
 if uid is null then raise exception 'Sign in is required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 if p_match_id is not null and not exists(select 1 from public.matches where id=p_match_id and owner_id=uid) then
  raise exception 'Match not found';
 end if;
 for m in select * from public.matches where owner_id=uid and
   (status='active' or (status='completed' and outcome is null)) order by created_at for update loop
  if (p_complete and m.id=p_match_id) or (m.status='completed' and m.outcome is null)
     or m.last_action_at<=clock_timestamp()-interval '90 seconds' then
   perform public.bf_solo_auto_finish(m.id);
  end if;
 end loop;
 select to_jsonb(x) into active from public.matches x where owner_id=uid and status='active' order by created_at desc limit 1;
 select to_jsonb(x) into completed from public.matches x where owner_id=uid and status='completed' and outcome is not null order by completed_at desc limit 1;
 return jsonb_build_object('active',active,'completed',completed,'idle_seconds',90);
end $$;
revoke all on function public.bf_solo_recover(uuid,boolean) from public,anon;
grant execute on function public.bf_solo_recover(uuid,boolean) to authenticated;

create function public.bf_solo_tick() returns integer language plpgsql
security definer set search_path=public,pg_temp as $$
declare m public.matches; n integer:=0;
begin
 if not pg_try_advisory_xact_lock(4823159022::bigint) then return 0; end if;
 for m in select * from public.matches where
  (status='active' and last_action_at<=clock_timestamp()-interval '90 seconds')
  or (status='completed' and outcome is null)
  order by last_action_at limit 10 for update skip locked loop
  -- Isolate failures to one saved match; never cancel other players' recovery.
  begin perform public.bf_solo_auto_finish(m.id);n:=n+1;
  exception when others then raise warning 'Solo recovery failed for a saved match'; end;
 end loop;
 return n;
end $$;
revoke all on function public.bf_solo_tick() from public,anon,authenticated;
grant execute on function public.bf_solo_tick() to service_role;
-- Preserve the online/minigame/Ranked worker and add solo recovery.
create or replace function public.bf_worker_tick() returns jsonb language plpgsql
security definer set search_path=public,pg_temp as $$
declare r jsonb;
begin
 r:=public.bf_worker_tick_before_ranked();
 return r||jsonb_build_object('ranked_seasons_settled',public.bf_ranked_settle(),'solo_recovered',public.bf_solo_tick());
end $$;
commit;
