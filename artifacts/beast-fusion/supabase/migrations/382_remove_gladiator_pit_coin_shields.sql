begin;
set local lock_timeout = '5s';

-- New Pit bets never consume Coin Shields. Keep the cancellation refund path
-- in place so bets made under the previous rules can still be cancelled safely.
do $patch$
declare
  definition text;
  changed text;
  old_declaration text;
  old_payload_assignment text;
  old_charge_block text;
begin
  definition:=pg_get_functiondef('public.bf_gladiator_action(text,jsonb)'::regprocedure);
  old_declaration:='target_bet_id uuid;use_shield boolean:=false;shield_count integer:=0;';
  old_payload_assignment:='wager:=(p_payload->>''wager'')::integer;identity:=p_payload->>''fighter_identity'';use_shield:=coalesce((p_payload->>''use_coin_shield'')::boolean,false);';
  old_charge_block:=$old$
  if use_shield then
   shield_count:=greatest(1,ceil(wager::numeric/1000)::integer);
   if not public.bf_coin_shield_consume_many(uid,'gladiator-bet:'||b.id::text||':shields',shield_count,
     jsonb_build_object('fight_id',f.id,'bet_id',b.id,'wager',wager,'reason','pit_bet')) then
    raise exception 'You do not have enough Coin Shields for this bet';
   end if;
   update public.bf_gladiator_bets set coin_shields_used=shield_count where id=b.id;
   b.coin_shields_used:=shield_count;
  end if;
$old$;

  if position(old_declaration in definition)=0
    or position(old_payload_assignment in definition)=0
    or position(old_charge_block in definition)=0 then
    raise exception 'Unexpected Gladiator Pit Coin Shield implementation';
  end if;

  changed:=replace(definition,old_declaration,'target_bet_id uuid;');
  changed:=replace(changed,old_payload_assignment,
    'wager:=(p_payload->>''wager'')::integer;identity:=p_payload->>''fighter_identity'';');
  changed:=replace(changed,old_charge_block,'');

  if position('use_coin_shield' in changed)>0
    or position('bf_coin_shield_consume_many' in changed)>0 then
    raise exception 'New Gladiator Pit bets still have a Coin Shield charge path';
  end if;
  if position('bf_coin_shield_refund_many' in changed)=0 then
    raise exception 'Legacy open-bet Coin Shield refunds must remain available';
  end if;

  execute changed;
end
$patch$;

commit;
