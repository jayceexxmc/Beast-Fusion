begin;

do $patch$
declare
  function_source text;
  old_block constant text := $old$
    perform public.bf_credit_coins(
      p_user,
      'care:playpen:'||session_row.session_id::text||':'||total_seconds::text,
      'care',
      elapsed_seconds::bigint,
      jsonb_build_object(
        'source','playpen',
        'card_id',session_row.card_id,
        'seconds',elapsed_seconds,
        'fixed_coin_reward',true
      )
    );
$old$;
  new_block constant text := $new$
    insert into public.bf_wallets(user_id) values(p_user) on conflict do nothing;
    update public.bf_wallets
    set balance=balance+elapsed_seconds,updated_at=clock_timestamp()
    where user_id=p_user;
$new$;
begin
  select pg_get_functiondef(
    'public.bf_care_playpen_settle(uuid,uuid,timestamptz)'::regprocedure
  ) into function_source;

  if function_source is null then
    raise exception 'The current Playpen settlement function was not found';
  end if;

  if position(old_block in function_source)=0 then
    if position(new_block in function_source)>0 then
      return;
    end if;
    raise exception 'Playpen settlement has changed; inspect it before changing coin history behavior';
  end if;

  if length(function_source)-length(replace(function_source,old_block,''))<>length(old_block) then
    raise exception 'Expected exactly one Playpen coin-credit block';
  end if;

  execute replace(function_source,old_block,new_block);
end
$patch$;

commit;
