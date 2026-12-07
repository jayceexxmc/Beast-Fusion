begin;

alter table public.bf_trophy_wars_coop_lobbies
  add column if not exists selection_deadline_at timestamptz,
  add column if not exists host_confirmed boolean not null default false,
  add column if not exists guest_confirmed boolean not null default false,
  add column if not exists host_draft jsonb not null default '[]'::jsonb,
  add column if not exists guest_draft jsonb not null default '[]'::jsonb;

create or replace function public.bf_trophy_wars_coop_lobby_selection_begin()
returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
  if new.status='starting' then
    if tg_op='INSERT' then
      new.selection_deadline_at:=clock_timestamp()+interval '30 seconds';
      new.host_draft:=coalesce(new.host_roster,'[]'::jsonb);
      new.guest_draft:=coalesce(new.guest_roster,'[]'::jsonb);
      new.host_confirmed:=false;
      new.guest_confirmed:=false;
    elsif old.status is distinct from 'starting' then
      new.selection_deadline_at:=clock_timestamp()+interval '30 seconds';
      new.host_draft:=coalesce(new.host_roster,'[]'::jsonb);
      new.guest_draft:=coalesce(new.guest_roster,'[]'::jsonb);
      new.host_confirmed:=false;
      new.guest_confirmed:=false;
    end if;
  end if;
  return new;
end
$$;

drop trigger if exists bf_trophy_wars_coop_selection_begin on public.bf_trophy_wars_coop_lobbies;
create trigger bf_trophy_wars_coop_selection_begin
  before insert or update of status on public.bf_trophy_wars_coop_lobbies
  for each row execute function public.bf_trophy_wars_coop_lobby_selection_begin();

update public.bf_trophy_wars_coop_lobbies
set selection_deadline_at=coalesce(selection_deadline_at,clock_timestamp()+interval '30 seconds'),
    host_draft=coalesce(host_draft,host_roster),
    guest_draft=coalesce(guest_draft,guest_roster,'[]'::jsonb)
where status='starting' and match_id is null;

create or replace function public.bf_trophy_wars_coop_validate_roster_draft(
  p_user_id uuid,p_roster jsonb
)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare
  item jsonb;
  req record;
  inv record;
  rules jsonb;
begin
  if p_user_id is null or coalesce(jsonb_typeof(p_roster),'')<>'array'
    or jsonb_array_length(p_roster)>3 then
    raise exception 'Choose up to three trophies for your co-op lineup';
  end if;

  for item in select value from jsonb_array_elements(p_roster) loop
    if item='null'::jsonb or coalesce(item->>'trophy_id','')='' then
      continue;
    end if;
    rules:=public.bf_trophy_wars_class_rules(item->>'class');
    if rules is null or coalesce(item->>'form','') not in ('standard','invaluable','monochrome','gold')
      or coalesce(item->>'trophy_id','') !~ '^[0-9a-fA-F-]{36}$' then
      raise exception 'Choose a valid owned trophy for every selected slot';
    end if;
    if (select count(*) from jsonb_array_elements(p_roster) x
        where coalesce(x->>'trophy_id','')<>'' and x->>'class'=item->>'class')
      > (rules->>'max_per_team')::integer then
      raise exception 'Your three-trophy team has too many of one class';
    end if;
  end loop;

  for req in
    select x->>'trophy_id' as trophy_id,
      count(*) filter(where x->>'form' in ('standard','gold')) as standard_needed,
      count(*) filter(where x->>'form'='invaluable') as invaluable_needed,
      count(*) filter(where x->>'form'='monochrome') as monochrome_needed,
      count(*) filter(where x->>'form'='gold') as gold_needed
    from jsonb_array_elements(p_roster) x
    where coalesce(x->>'trophy_id','')<>''
    group by x->>'trophy_id'
  loop
    select p.quantity,p.invaluable_quantity,p.monochrome_quantity
      into inv from public.bf_player_trophies p
      where p.user_id=p_user_id and p.trophy_id=req.trophy_id::uuid;
    if not found then raise exception 'Your lineup includes a trophy you do not own'; end if;
    if inv.quantity-inv.invaluable_quantity-inv.monochrome_quantity<req.standard_needed
      or inv.invaluable_quantity<req.invaluable_needed
      or inv.monochrome_quantity<req.monochrome_needed then
      raise exception 'Your lineup uses more copies than you own';
    end if;
    if req.gold_needed>0 and not exists(
      select 1 from public.bf_trophy_wars_trophy_progress
      where user_id=p_user_id and trophy_id=req.trophy_id::uuid and gold_unlocked_at is not null
    ) then raise exception 'Win with this trophy 20 times to unlock its Gold style'; end if;
  end loop;
end
$$;
revoke all on function public.bf_trophy_wars_coop_validate_roster_draft(uuid,jsonb) from public,anon,authenticated;

create or replace function public.bf_trophy_wars_coop_lobby_response(p_lobby_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  lobby public.bf_trophy_wars_coop_lobbies;
  host_name text;
  invited_name text;
  guest_name text;
begin
  select * into lobby from public.bf_trophy_wars_coop_lobbies where id=p_lobby_id;
  if lobby.id is null then raise exception 'This co-op lobby is no longer available'; end if;
  if uid is distinct from lobby.host_user_id
    and uid is distinct from lobby.invited_user_id
    and uid is distinct from lobby.guest_user_id then
    raise exception 'You are not a member of this co-op lobby';
  end if;
  select username into host_name from public.profiles where id=lobby.host_user_id;
  if lobby.invited_user_id is not null then
    select username into invited_name from public.profiles where id=lobby.invited_user_id;
  end if;
  if lobby.guest_user_id is not null then
    select username into guest_name from public.profiles where id=lobby.guest_user_id;
  end if;
  return jsonb_build_object(
    'id',lobby.id,'mode',lobby.mode,'status',lobby.status,
    'host_name',coalesce(host_name,'Player'),'invited_name',invited_name,
    'guest_name',guest_name,'expires_at',lobby.expires_at,'match_id',lobby.match_id,
    'selection_deadline_at',lobby.selection_deadline_at,
    'my_confirmed',case
      when uid=lobby.host_user_id then lobby.host_confirmed
      when uid=lobby.guest_user_id then lobby.guest_confirmed
      else false end,
    'partner_confirmed',case
      when lobby.mode='bot' then true
      when uid=lobby.host_user_id then lobby.guest_confirmed
      when uid=lobby.guest_user_id then lobby.host_confirmed
      else lobby.host_confirmed end,
    'my_roster',case
      when uid=lobby.host_user_id then
        case when lobby.status='starting' then lobby.host_draft else lobby.host_roster end
      when uid=lobby.guest_user_id then
        case when lobby.status='starting' then lobby.guest_draft else coalesce(lobby.guest_roster,'[]'::jsonb) end
      else '[]'::jsonb end
  );
end
$$;
revoke all on function public.bf_trophy_wars_coop_lobby_response(uuid) from public,anon,authenticated;

do $migration$
declare
  definition text;
  old_gate text := $old_gate$
  if lobby.id is null or lobby.status<>'starting' then
    raise exception 'This co-op lobby is not ready to start';
  end if;
  if uid is distinct from lobby.host_user_id and uid is distinct from lobby.guest_user_id then
    raise exception 'Only the lobby players can start this match';
  end if;
$old_gate$;
  new_gate text := $new_gate$
  if lobby.id is null or lobby.status<>'starting' then
    raise exception 'This co-op lobby is not ready to start';
  end if;
  if uid is distinct from lobby.host_user_id and uid is distinct from lobby.guest_user_id then
    raise exception 'Only the lobby players can start this match';
  end if;
  if lobby.mode<>'bot'
    and not exists(select 1 from jsonb_array_elements(lobby.host_roster) x where x->>'class'='defender')
    and not exists(select 1 from jsonb_array_elements(coalesce(lobby.guest_roster,'[]'::jsonb)) x where x->>'class'='defender') then
    raise exception 'Your combined team needs at least one Defender';
  end if;
  if lobby.selection_deadline_at>clock_timestamp()
    and not (lobby.host_confirmed and (lobby.mode='bot' or lobby.guest_confirmed)) then
    return public.bf_trophy_wars_coop_lobby_response(p_lobby_id);
  end if;
  if lobby.selection_deadline_at is null or lobby.selection_deadline_at<=clock_timestamp() then
    begin
      if jsonb_typeof(lobby.host_draft)='array' and jsonb_array_length(lobby.host_draft)=3
        and not exists(select 1 from jsonb_array_elements(lobby.host_draft) x where coalesce(x->>'trophy_id','')='') then
        perform public.bf_trophy_wars_coop_validate_roster(lobby.host_user_id,lobby.host_draft);
        if lobby.mode='bot' then
          update public.bf_trophy_wars_coop_lobbies set host_roster=lobby.host_draft
            where id=p_lobby_id;
        elsif jsonb_typeof(lobby.guest_draft)='array' and jsonb_array_length(lobby.guest_draft)=3
          and not exists(select 1 from jsonb_array_elements(lobby.guest_draft) x where coalesce(x->>'trophy_id','')='') then
          perform public.bf_trophy_wars_coop_validate_roster(lobby.guest_user_id,lobby.guest_draft);
          if exists(select 1 from jsonb_array_elements(lobby.host_draft) x where x->>'class'='defender')
            or exists(select 1 from jsonb_array_elements(lobby.guest_draft) x where x->>'class'='defender') then
            update public.bf_trophy_wars_coop_lobbies set
              host_roster=lobby.host_draft,guest_roster=lobby.guest_draft
              where id=p_lobby_id;
          end if;
        end if;
      end if;
    exception when others then
      null;
    end;
    update public.bf_trophy_wars_coop_lobbies set
      host_confirmed=true,guest_confirmed=true,updated_at=clock_timestamp()
      where id=p_lobby_id returning * into lobby;
  end if;
$new_gate$;
begin
  definition:=pg_get_functiondef('public.bf_trophy_wars_coop_lobby_start(uuid)'::regprocedure);
  if position(old_gate in definition)=0 then
    raise exception 'Could not locate the current Trophy Wars co-op start gate';
  end if;
  definition:=replace(definition,old_gate,new_gate);
  execute definition;
end
$migration$;

create or replace function public.bf_trophy_wars_coop_lobby_state(p_lobby_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  lobby_status text;
begin
  if uid is null then raise exception 'Sign in to view a co-op lobby'; end if;
  perform public.bf_trophy_wars_coop_lobby_response(p_lobby_id);
  update public.bf_trophy_wars_coop_lobbies set status='expired',updated_at=clock_timestamp()
    where id=p_lobby_id and status='waiting' and expires_at<=clock_timestamp();
  select status into lobby_status from public.bf_trophy_wars_coop_lobbies where id=p_lobby_id;
  if lobby_status='starting' then
    perform public.bf_trophy_wars_coop_lobby_start(p_lobby_id);
  end if;
  return public.bf_trophy_wars_coop_lobby_response(p_lobby_id);
end
$$;

create or replace function public.bf_trophy_wars_coop_lobby_current()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  lobby_id uuid;
  lobby_status text;
begin
  if uid is null then raise exception 'Sign in to view your co-op lobby'; end if;
  update public.bf_trophy_wars_coop_lobbies set status='expired',updated_at=clock_timestamp()
    where status='waiting' and expires_at<=clock_timestamp()
      and (host_user_id=uid or invited_user_id=uid);
  select id,status into lobby_id,lobby_status
    from public.bf_trophy_wars_coop_lobbies
    where status in ('waiting','starting') and host_user_id=uid
    order by updated_at desc limit 1;
  if lobby_id is null then return null; end if;
  if lobby_status='starting' then
    perform public.bf_trophy_wars_coop_lobby_start(lobby_id);
  end if;
  return public.bf_trophy_wars_coop_lobby_response(lobby_id);
end
$$;

create or replace function public.bf_trophy_wars_coop_lobby_update_selection(
  p_lobby_id uuid,p_roster jsonb,p_confirm boolean default false
)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  lobby public.bf_trophy_wars_coop_lobbies;
  already_confirmed boolean;
  current_roster jsonb;
begin
  if uid is null then raise exception 'Sign in to choose your co-op trophies'; end if;
  select * into lobby from public.bf_trophy_wars_coop_lobbies
    where id=p_lobby_id for update;
  if lobby.id is null then raise exception 'This co-op lobby is no longer available'; end if;
  if uid is distinct from lobby.host_user_id and uid is distinct from lobby.guest_user_id then
    raise exception 'You are not a player in this co-op lobby';
  end if;
  if lobby.status='started' then
    return public.bf_trophy_wars_coop_lobby_response(p_lobby_id);
  end if;
  if lobby.status<>'starting' then raise exception 'The trophy selection window is not open'; end if;
  if lobby.selection_deadline_at is null or lobby.selection_deadline_at<=clock_timestamp() then
    perform public.bf_trophy_wars_coop_lobby_start(p_lobby_id);
    return public.bf_trophy_wars_coop_lobby_response(p_lobby_id);
  end if;

  if uid=lobby.host_user_id then
    already_confirmed:=lobby.host_confirmed;
    current_roster:=lobby.host_roster;
  else
    already_confirmed:=lobby.guest_confirmed;
    current_roster:=lobby.guest_roster;
  end if;
  if already_confirmed then
    if coalesce(p_confirm,false) and current_roster is not distinct from p_roster then
      return public.bf_trophy_wars_coop_lobby_response(p_lobby_id);
    end if;
    raise exception 'Your three trophies are already confirmed';
  end if;

  if coalesce(p_confirm,false) then
    perform public.bf_trophy_wars_coop_validate_roster(uid,p_roster);
    if uid=lobby.host_user_id then
      update public.bf_trophy_wars_coop_lobbies set
        host_draft=p_roster,host_roster=p_roster,host_confirmed=true,updated_at=clock_timestamp()
        where id=p_lobby_id;
    else
      update public.bf_trophy_wars_coop_lobbies set
        guest_draft=p_roster,guest_roster=p_roster,guest_confirmed=true,updated_at=clock_timestamp()
        where id=p_lobby_id;
    end if;
    return public.bf_trophy_wars_coop_lobby_start(p_lobby_id);
  end if;

  perform public.bf_trophy_wars_coop_validate_roster_draft(uid,p_roster);
  if uid=lobby.host_user_id then
    update public.bf_trophy_wars_coop_lobbies set host_draft=p_roster,updated_at=clock_timestamp()
      where id=p_lobby_id;
  else
    update public.bf_trophy_wars_coop_lobbies set guest_draft=p_roster,updated_at=clock_timestamp()
      where id=p_lobby_id;
  end if;
  return public.bf_trophy_wars_coop_lobby_response(p_lobby_id);
end
$$;

revoke all on function public.bf_trophy_wars_coop_lobby_update_selection(uuid,jsonb,boolean) from public,anon;
grant execute on function public.bf_trophy_wars_coop_lobby_update_selection(uuid,jsonb,boolean) to authenticated;

revoke all on function public.bf_trophy_wars_coop_lobby_state(uuid),
  public.bf_trophy_wars_coop_lobby_current()
from public,anon;
grant execute on function public.bf_trophy_wars_coop_lobby_state(uuid),
  public.bf_trophy_wars_coop_lobby_current()
to authenticated;

notify pgrst,'reload schema';
commit;
