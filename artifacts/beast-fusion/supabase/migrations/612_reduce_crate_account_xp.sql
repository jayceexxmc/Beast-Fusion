begin;
set local lock_timeout = '5s';

do $migration$
declare
  definition text;
  anchor text;
begin
  definition := pg_get_functiondef('public.bf_economy_action_pre_variants(text,jsonb)'::regprocedure);
  if position('bf.crate_xp_scope_user' in definition) = 0 then
    if position('uid uuid:=auth.uid();' in definition) = 0
      or position('  result:=public.bf_economy_action_base(p_action,p_payload);' in definition) = 0
      or position('  if result->''opening'' is not null and result->''opening''<>''null''::jsonb then' in definition) = 0 then
      raise exception 'Could not safely scope XP changes to the live crate action';
    end if;
    definition := replace(
      definition,
      'uid uuid:=auth.uid();',
      'uid uuid:=auth.uid();' || chr(10) || '  previous_crate_xp_scope text;'
    );
    definition := replace(
      definition,
      '  result:=public.bf_economy_action_base(p_action,p_payload);',
      $patch$  previous_crate_xp_scope:=coalesce(current_setting('bf.crate_xp_scope_user',true),'');
  if p_action='buy_crate' and uid is not null then
    perform set_config('bf.crate_xp_scope_user',uid::text,true);
  end if;
  result:=public.bf_economy_action_base(p_action,p_payload);$patch$
    );
    anchor := '  if result->''opening'' is not null and result->''opening''<>''null''::jsonb then';
    definition := replace(
      definition,
      anchor,
      $patch$  if p_action='buy_crate' and uid is not null then
    perform set_config('bf.crate_xp_scope_user',previous_crate_xp_scope,true);
  end if;
$patch$ || anchor
    );
    execute definition;
  end if;

  definition := pg_get_functiondef('public.bf_award_card_collection_xp()'::regprocedure);
  if position('crate_xp_25_percent' in definition) = 0 then
    anchor := '  update public.profiles' || chr(10) || '    set total_xp=total_xp+award,';
    if position(anchor in definition) = 0
      or position('award:=copies_added*5+case when first_copy then 20 else 0 end;' in definition) = 0 then
      raise exception 'Could not safely reduce crate card collection XP';
    end if;
    definition := replace(
      definition,
      anchor,
      $patch$  -- crate_xp_25_percent
  if coalesce(current_setting('bf.crate_xp_scope_user',true),'')=recipient::text then
    award:=round(award::numeric*0.75)::integer;
  end if;
  update public.profiles
    set total_xp=total_xp+award,$patch$
    );
    execute definition;
  end if;

  definition := pg_get_functiondef('public.bf_crate_bonus_item_drops()'::regprocedure);
  if position('crate_xp_25_percent_bonus' in definition) = 0 then
    anchor := ' quantity integer;chance_bp integer;roll_index integer:=0;granted integer;status text;';
    if position(anchor in definition) = 0 then
      raise exception 'Could not safely add scaled XP handling to crate bonus drops';
    end if;
    definition := replace(
      definition,
      anchor,
      ' quantity integer;xp_quantity integer;chance_bp integer;roll_index integer:=0;granted integer;status text;'
    );
    anchor :=
      $old$   elsif item_key='account_xp' then
    update public.profiles set total_xp=total_xp+quantity,level=public.level_for_xp(total_xp+quantity)
     where id=new.user_id returning level into new_level;
    if found then granted:=quantity;status:='granted';end if;$old$;
    if position(anchor in definition) = 0 then
      raise exception 'Could not locate the crate account-XP bonus branch';
    end if;
    definition := replace(
      definition,
      anchor,
      $new$   elsif item_key='account_xp' then
    -- crate_xp_25_percent_bonus; keep requested_quantity at the configured value.
    xp_quantity:=round(quantity::numeric*0.75)::integer;
    update public.profiles set total_xp=total_xp+xp_quantity,level=public.level_for_xp(total_xp+xp_quantity)
     where id=new.user_id returning level into new_level;
    if found then granted:=xp_quantity;status:='granted';end if;$new$
    );
    execute definition;
  end if;
end
$migration$;

notify pgrst, 'reload schema';
commit;
