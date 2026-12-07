begin;

-- Guest sessions can use the game, but the Trading Market requires an
-- email-backed account. Check the signed JWT so every RPC path enforces it.
create function public.bf_require_registered_trade_account()
returns void
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $function$
begin
  if auth.uid() is null then
    raise exception 'Sign in to use the Trading Market';
  end if;
  if coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' then
    raise exception using
      errcode = '42501',
      message = 'Register this guest profile with an email before using the Trading Market';
  end if;
end
$function$;

revoke all on function public.bf_require_registered_trade_account() from public, anon, authenticated;

-- Keep the existing implementations intact; expose guarded wrappers under the
-- API names the client already uses.
alter function public.bf_trade_market_state() rename to bf_trade_market_state_unchecked;
alter function public.bf_trade_market_action(text, jsonb) rename to bf_trade_market_action_unchecked;
alter function public.bf_trade_card_art_preview(uuid) rename to bf_trade_card_art_preview_unchecked;

revoke all on function public.bf_trade_market_state_unchecked() from public, anon, authenticated;
revoke all on function public.bf_trade_market_action_unchecked(text, jsonb) from public, anon, authenticated;
revoke all on function public.bf_trade_card_art_preview_unchecked(uuid) from public, anon, authenticated;

create function public.bf_trade_market_state()
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $function$
begin
  perform public.bf_require_registered_trade_account();
  return public.bf_trade_market_state_unchecked();
end
$function$;

create function public.bf_trade_market_action(p_action text, p_payload jsonb default '{}')
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $function$
begin
  perform public.bf_require_registered_trade_account();
  return public.bf_trade_market_action_unchecked(p_action, p_payload);
end
$function$;

create function public.bf_trade_card_art_preview(p_card uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $function$
begin
  perform public.bf_require_registered_trade_account();
  return public.bf_trade_card_art_preview_unchecked(p_card);
end
$function$;

revoke all on function public.bf_trade_market_state() from public, anon;
revoke all on function public.bf_trade_market_action(text, jsonb) from public, anon;
revoke all on function public.bf_trade_card_art_preview(uuid) from public, anon;
grant execute on function public.bf_trade_market_state() to authenticated;
grant execute on function public.bf_trade_market_action(text, jsonb) to authenticated;
grant execute on function public.bf_trade_card_art_preview(uuid) to authenticated;

commit;
