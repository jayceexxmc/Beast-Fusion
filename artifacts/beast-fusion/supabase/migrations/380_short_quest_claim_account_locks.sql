begin;
set local lock_timeout = '5s';

-- Lifelong milestone claims can deliver a variant, which creates its card and
-- runs collection triggers. Finish that reward and persist the receipt before
-- touching the profile or wallet. XP may itself award level coins, so keep both
-- account-locking operations at the end of the transaction.
do $move_quest_account_locks$
declare
  definition text;
  reward_block text :=
    '  perform public.bf_credit_coins(uid,' || chr(10) ||
    '    ''quest:''||p_period||'':''||v_period_start::text||'':''||p_quest_id||'':''||target_value::text,' || chr(10) ||
    '    ''quest'',reward_coins,jsonb_build_object(''period'',p_period,''quest_id'',p_quest_id,''target'',target_value));' || chr(10) ||
    '  update public.profiles set total_xp=total_xp+reward_xp,' || chr(10) ||
    '    level=public.level_for_xp(total_xp+reward_xp) where id=uid;';
  final_account_updates text :=
    '  update public.profiles set total_xp=total_xp+reward_xp,' || chr(10) ||
    '    level=public.level_for_xp(total_xp+reward_xp) where id=uid;' || chr(10) ||
    '  perform public.bf_credit_coins(uid,' || chr(10) ||
    '    ''quest:''||p_period||'':''||v_period_start::text||'':''||p_quest_id||'':''||target_value::text,' || chr(10) ||
    '    ''quest'',reward_coins,jsonb_build_object(''period'',p_period,''quest_id'',p_quest_id,''target'',target_value));';
  return_anchor text := '  return receipt;';
begin
  definition := pg_get_functiondef('public.bf_quest_claim(text,text)'::regprocedure);

  if position(final_account_updates in definition) > 0 then
    return;
  end if;
  if position(reward_block in definition) = 0 then
    raise exception 'Could not locate the current quest claim account-reward block';
  end if;
  if (length(definition) - length(replace(definition, return_anchor, ''))) / length(return_anchor) <> 1 then
    raise exception 'Could not uniquely locate the quest claim return point';
  end if;
  if position('perform public.bf_variant_add_copies(uid,candidate.id,1);' in definition) = 0
     or position('update public.bf_quest_claims c set reward_receipt=receipt' in definition) = 0 then
    raise exception 'The quest claim no longer contains the expected variant delivery and receipt steps';
  end if;

  definition := replace(definition, reward_block, '');
  definition := replace(definition, return_anchor, final_account_updates || chr(10) || return_anchor);
  execute definition;
end
$move_quest_account_locks$;

notify pgrst, 'reload schema';
commit;
