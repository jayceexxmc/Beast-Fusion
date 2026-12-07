begin;

-- Preserve the live Fusion Lab function body while adding the fee checks to
-- its existing transactional path. This makes direct RPC calls enforce the
-- same fee as the UI and keeps failed creations from spending coins.
do $migration$
declare
  fusion_definition text;
  mythic_definition text;
  old_fragment text;
  new_fragment text;
begin
  fusion_definition := pg_get_functiondef(
    'public.bf_fusion_create(text,text,text,integer,uuid[],text,boolean)'::regprocedure
  );

  if position('coin_cost integer' in fusion_definition) > 0 then
    raise exception 'Fusion coin fee is already present; refusing to patch twice';
  end if;

  old_fragment := '  ingredient_count integer;';
  if position(old_fragment in fusion_definition) = 0 then
    raise exception 'Could not locate the Fusion Lab ingredient-count declaration';
  end if;
  fusion_definition := replace(
    fusion_definition,
    old_fragment,
    old_fragment || E'\n  coin_cost integer;'
  );

  old_fragment := '  if cardinality(p_parent_cards)=3 and mythical_count=3 and cardinality(elements)=3 then';
  new_fragment := $charge$
  coin_cost := ingredient_count * 1000;
  update public.bf_wallets
  set balance = balance - coin_cost,
      updated_at = clock_timestamp()
  where user_id = uid and balance >= coin_cost;
  if not found then
    if not exists (select 1 from public.bf_wallets where user_id = uid) then
      raise exception 'Your coin wallet is unavailable. Refresh and try again.';
    end if;
    if coalesce(current_setting('bf.fusion_mythic_upgrade', true), '') = uid::text then
      raise exception 'A two-ingredient Mythic fusion costs 7,000 coins total (2,000 fusion fee plus the 5,000-coin upgrade); your balance is too low.';
    end if;
    raise exception 'Fusion creation costs % coins at 1,000 coins per ingredient; your balance is too low.', coin_cost;
  end if;

$charge$;
  if position(old_fragment in fusion_definition) = 0 then
    raise exception 'Could not locate the Fusion Lab rarity calculation';
  end if;
  fusion_definition := replace(
    fusion_definition,
    old_fragment,
    new_fragment || old_fragment
  );

  old_fragment := 'message=''FUSION_ALREADY_CREATED: This recipe already exists. Confirm before spending a Fusion Cell.'';';
  new_fragment := 'message=''FUSION_ALREADY_CREATED: This recipe already exists. Confirm before spending a Fusion Cell or coins.'';';
  if position(old_fragment in fusion_definition) > 0 then
    fusion_definition := replace(fusion_definition, old_fragment, new_fragment);
  end if;

  old_fragment := 'return jsonb_build_object(''card'',to_jsonb(card),''account_xp'',xp);';
  new_fragment := 'return jsonb_build_object(''card'',to_jsonb(card),''account_xp'',xp,''coins_spent'',coin_cost);';
  if position(old_fragment in fusion_definition) = 0 then
    raise exception 'Could not locate the Fusion Lab result payload';
  end if;
  fusion_definition := replace(fusion_definition, old_fragment, new_fragment);
  execute fusion_definition;

  mythic_definition := pg_get_functiondef(
    'public.bf_fusion_create_once_mythic(uuid,text,text,text,integer,uuid[],text,boolean,text)'::regprocedure
  );
  old_fragment := 'result := jsonb_set(result, ''{coins_spent}'', to_jsonb(5000), true);';
  new_fragment := 'result := jsonb_set(result, ''{coins_spent}'', to_jsonb(coalesce((result->>''coins_spent'')::integer, 0) + 5000), true);';
  if position(old_fragment in mythic_definition) = 0 then
    raise exception 'Could not locate the Mythic fusion coin receipt';
  end if;
  mythic_definition := replace(mythic_definition, old_fragment, new_fragment);
  execute mythic_definition;
end
$migration$;

notify pgrst, 'reload schema';

commit;
