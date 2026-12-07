\set ON_ERROR_STOP on
do $test$
declare
  v_shop text;
  v_action text;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;

  v_shop:=pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure);
  if strpos(v_shop,'ability_pack_')=0 or strpos(v_shop,'ability_mythic_pack_')=0 then
    raise exception 'The Roguelite shop must include normal and Mythic ability pack offers.';
  end if;
  if strpos(v_shop,'limit 3')=0 or strpos(v_shop,'public.bf_roguelite_card_has_art(a.id)')=0 then
    raise exception 'The shop must rotate three art-eligible ability families.';
  end if;
  if strpos(v_shop,'''cost'',30-bargain_discount-ticket_discount')=0
    or strpos(v_shop,'''cost'',50-bargain_discount-mythic_discount-ticket_discount')=0 then
    raise exception 'Ability packs must use their requested base prices and existing pack discounts.';
  end if;

  v_action:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  if strpos(v_action,'''ability_pack'',''ability_mythic_pack''')=0
    or strpos(v_action,'catalog.complex_ability_id=item->>''ability_id''')=0 then
    raise exception 'Ability pack purchases must draw cards matching the offered ability.';
  end if;
  if strpos(v_action,'item->>''kind''=''ability_mythic_pack''')=0
    or strpos(v_action,'public.bf_roguelite_card_has_art(a.id)')=0 then
    raise exception 'Mythic ability packs must guarantee an art-eligible Mythic of the selected ability.';
  end if;
end
$test$;
