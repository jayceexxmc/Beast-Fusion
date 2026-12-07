begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $migration$
declare
  v_definition text:=pg_get_functiondef('public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)'::regprocedure);
  v_old text:=$old$          -- A shield settles the complete original signed result. Do not turn
          -- the prevented loss into a positive reward by scaling card-play
          -- coins after the shield has already covered the balance.
          main_coin_amount := 0;
          card_play_coins := 0;$old$;
  v_new text:=$new$          -- youknow_partial_shield_loss_773: amount already includes only
          -- the selected shields' protection. Keep any uncovered loss instead
          -- of clearing it. Do not scale the shield-adjusted signed result or
          -- add card-play coins a second time.
          main_coin_amount := amount;
          card_play_coins := 0;$new$;
begin
  if strpos(v_definition,'youknow_partial_shield_loss_773')>0 then return; end if;
  if (length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old)<>1 then
    raise exception 'YouKnow shield settlement changed; inspect before patching.';
  end if;
  execute replace(v_definition,v_old,v_new);
end
$migration$;

notify pgrst,'reload schema';
commit;
