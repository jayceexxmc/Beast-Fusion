begin;

alter table public.bf_mini_rooms
  add column if not exists connect_four_player_first boolean not null default true;

alter function public.bf_mini_lobby(text,jsonb)
  rename to bf_mini_lobby_before_connect_four_player_order;
revoke all on function public.bf_mini_lobby_before_connect_four_player_order(text,jsonb)
  from public,anon,authenticated;

create function public.bf_mini_lobby(p_action text,p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path=public,pg_temp
as $function$
declare
  rid uuid;
  player_first boolean := true;
begin
  if p_action in ('create','create_public') then
    if p_payload->>'game'='connect_four' then
      if p_payload ? 'connect_four_player_first'
        and jsonb_typeof(p_payload->'connect_four_player_first') is distinct from 'boolean' then
        raise exception 'Choose whether to play first or second';
      end if;
      player_first:=coalesce((p_payload->>'connect_four_player_first')::boolean,true);
    elsif p_payload ? 'connect_four_player_first' then
      raise exception 'Player order is only available for Connect Four';
    end if;
  end if;

  rid:=public.bf_mini_lobby_before_connect_four_player_order(p_action,p_payload);

  if p_action in ('create','create_public') and p_payload->>'game'='connect_four' then
    update public.bf_mini_rooms
      set connect_four_player_first=player_first
      where id=rid and game='connect_four' and status='waiting';
    if not found then
      raise exception 'Could not save the Connect Four turn order';
    end if;
  end if;

  return rid;
end
$function$;

revoke all on function public.bf_mini_lobby(text,jsonb) from public,anon;
grant execute on function public.bf_mini_lobby(text,jsonb) to authenticated;

notify pgrst,'reload schema';
commit;
