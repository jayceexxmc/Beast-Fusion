begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

do $patch_fakimal_finish_reward_receipt$
declare
  definition text;
  original text;
  old text;
  replacement text;
  occurrences integer;
begin
  definition:=pg_get_functiondef('public.bf_buy_fakimal_pack(uuid,text)'::regprocedure);
  if position('fakimal_finish_receipt_817' in definition)>0 then
    return;
  end if;
  original:=definition;

  old:='v_card public.cards; v_cost integer; v_denominator integer; v_next integer;';
  replacement:='v_card public.cards; v_reward_card public.cards; v_finish_kind text; v_cost integer; v_denominator integer; v_next integer;';
  occurrences:=(length(definition)-length(replace(definition,old,'')))/length(old);
  if occurrences<>1 then
    raise exception 'Could not safely prepare the Fakimal reward finish receipt.';
  end if;
  definition:=replace(definition,old,replacement);

  old:='  v_card_json:=to_jsonb(v_card)||jsonb_build_object(''shared_image_path'',';
  replacement:=$new$  -- fakimal_finish_receipt_817: the AFTER trigger may route this copy to a finish row.
  v_finish_kind:=coalesce(current_setting('bf.crate_card_finish',true),'');
  if v_finish_kind not in ('golden','monochrome') then v_finish_kind:=''; end if;
  select * into v_reward_card
  from public.cards c
  where c.owner_id=v_uid
    and c.fakimal_catalog_id=v_fakimal.id
    and c.category='Fakimal'
    and c.rarity=v_fakimal.rarity
    and coalesce(c.is_golden,false)=(v_finish_kind='golden')
    and coalesce(c.is_monochrome,false)=(v_finish_kind='monochrome')
    and c.copies>0
  order by c.created_at,c.id
  limit 1;
  if not found then
    raise exception 'Could not confirm the Fakimal finish for this shop reward.';
  end if;
  v_card_json:=to_jsonb(v_reward_card)||jsonb_build_object('shared_image_path',$new$;
  occurrences:=(length(definition)-length(replace(definition,old,'')))/length(old);
  if occurrences<>1 then
    raise exception 'Could not safely attach the actual Fakimal reward card to its receipt.';
  end if;
  definition:=replace(definition,old,replacement);

  if definition=original or position('fakimal_finish_receipt_817' in definition)=0 then
    raise exception 'Could not install the Fakimal finish reward receipt.';
  end if;
  execute definition;
end
$patch_fakimal_finish_reward_receipt$;

notify pgrst,'reload schema';
commit;
