begin;

-- Keep the coins in the same exactly-once birthday Inbox gift as the cosmetics.
do $birthday_coin_reward$
declare
  definition text;
  array_anchor text:='jsonb_build_array(';
  array_replacement text;
  coin_marker text:=$marker$jsonb_build_object('kind','coins','quantity',10000,'name','10,000 Coins')$marker$;
  old_body text:=$old$Claim your exclusive Birthday Party Hat, Birthday Cake Sticker, and animated Confetti Birthday card border. Equip the hat in Settings; find the card cosmetics in your collection.$old$;
  new_body text:=$new$Your birthday Inbox package includes 10,000 coins, the exclusive Birthday Party Hat, Birthday Cake Sticker, and animated Confetti Birthday card border. Equip the hat in Settings; find the card cosmetics in your collection.$new$;
begin
  definition:=pg_get_functiondef('public.bf_birthday_rewards_deliver()'::regprocedure);
  array_replacement:=$replacement$jsonb_build_array(jsonb_build_object('kind','coins','quantity',10000,'name','10,000 Coins'),$replacement$;

  if position(coin_marker in definition)=0 then
    if (length(definition)-length(replace(definition,array_anchor,'')))/length(array_anchor)<>1 then
      raise exception 'Unexpected birthday reward array; inspect bf_birthday_rewards_deliver before applying this migration';
    end if;
    definition:=replace(definition,array_anchor,array_replacement);
  end if;

  if position(new_body in definition)=0 then
    if position(old_body in definition)=0 then
      raise exception 'Unexpected birthday reward message; inspect bf_birthday_rewards_deliver before applying this migration';
    end if;
    definition:=replace(definition,old_body,new_body);
  end if;

  execute definition;
end $birthday_coin_reward$;

notify pgrst,'reload schema';
commit;
