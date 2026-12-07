-- Coordinate the preserved solo engine with the new online activity lease.
-- No existing match or collection data is changed.
begin;
create or replace function public.bf_guard_solo_start()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.status='active' then
    perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text,0));
    if exists(select 1 from public.bf_activity where user_id=new.owner_id) then
      raise exception 'Complete your online match or leave its lobby before starting solo play';
    end if;
    if exists(select 1 from public.matches where owner_id=new.owner_id and status='active' and id<>new.id) then
      raise exception 'Resume your active solo match from Match log before starting another';
    end if;
  end if;
  return new;
end $$;
create or replace function public.bf_guard_online_start()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text,0));
  if exists(select 1 from public.matches where owner_id=new.user_id and status='active') then
    raise exception 'Finish your active solo match from Match log before joining online play';
  end if;
  return new;
end $$;
drop trigger if exists bf_solo_start_guard on public.matches;
create trigger bf_solo_start_guard before insert on public.matches for each row execute function public.bf_guard_solo_start();
drop trigger if exists bf_online_start_guard on public.bf_activity;
create trigger bf_online_start_guard before insert on public.bf_activity for each row execute function public.bf_guard_online_start();
revoke all on function public.bf_guard_solo_start(),public.bf_guard_online_start() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
