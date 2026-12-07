begin;

-- Appearance only: no player, economy, artwork or gameplay tables are changed.
create table public.bf_hub_appearance (
  singleton boolean primary key default true check (singleton),
  seasonal_hubs boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default clock_timestamp()
);
insert into public.bf_hub_appearance(singleton) values (true);
alter table public.bf_hub_appearance enable row level security;
revoke all on public.bf_hub_appearance from public, anon, authenticated;

create function public.bf_hub_appearance_state() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('seasonal_hubs', seasonal_hubs, 'updated_at', updated_at)
  from public.bf_hub_appearance where singleton
$$;
revoke all on function public.bf_hub_appearance_state() from public, anon, authenticated;
grant execute on function public.bf_hub_appearance_state() to authenticated;

create function public.bf_admin_hub_appearance(p_seasonal boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.bf_is_admin() then
    raise exception 'Administrator access required';
  end if;
  if p_seasonal is null then raise exception 'Choose a valid appearance'; end if;
  update public.bf_hub_appearance
    set seasonal_hubs = p_seasonal, updated_by = auth.uid(), updated_at = clock_timestamp()
    where singleton;
  return public.bf_hub_appearance_state();
end
$$;
revoke all on function public.bf_admin_hub_appearance(boolean) from public, anon, authenticated;
grant execute on function public.bf_admin_hub_appearance(boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
