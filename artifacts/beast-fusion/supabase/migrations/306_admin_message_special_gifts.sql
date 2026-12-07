begin;

-- Admin Inbox messages can grant the existing card finishes, trophy forms,
-- and collectible variants without collapsing them into standard copies.
do $patch_inbox_send$
declare
  definition text;
  updated_definition text;
begin
  definition := pg_get_functiondef('public.bf_inbox_send(jsonb)'::regprocedure);
  updated_definition := replace(
    definition,
    $old$when 'trophy' then 99 when 'shop_item' then 10 else 0 end;$old$,
    $new$when 'trophy' then 99 when 'variant' then 99 when 'shop_item' then 10 else 0 end;$new$
  );
  if updated_definition = definition then
    raise exception 'Could not add admin variant gifts to the Inbox quantity allowlist';
  end if;

  definition := updated_definition;
  updated_definition := replace(
    definition,
    $old$qty:=(g->>'quantity')::integer;template:=null;$old$,
    $new$qty:=(g->>'quantity')::integer;template:=null;
  if g->>'kind'='card' and coalesce(g->>'finish','standard') not in('standard','golden','monochrome') then
   raise exception 'Invalid card finish';
  end if;
  if g->>'kind'='trophy' and coalesce(g->>'form','standard') not in('standard','invaluable','monochrome') then
   raise exception 'Invalid trophy form';
  end if;$new$
  );
  if updated_definition = definition then
    raise exception 'Could not add Inbox card-finish and trophy-form validation';
  end if;

  definition := updated_definition;
  updated_definition := replace(
    definition,
    $old$elsif g->>'kind'='shop_item' then$old$,
    $new$elsif g->>'kind'='variant' then
   select to_jsonb(v) into template from public.bf_card_variants v where v.id=(g->>'key')::uuid;
   if template is null or public.bf_variant_effective_stats((g->>'key')::uuid) is null then
    raise exception 'Variant not found or has no usable card details';
   end if;
   gift_name:=case when template->>'parent_identity' is null then template->>'label'
    else coalesce(public.bf_variant_parent(template->>'parent_identity'),'Card')||' · '||(template->>'label') end;
  elsif g->>'kind'='shop_item' then$new$
  );
  if updated_definition = definition then
    raise exception 'Could not add catalog variant validation to admin Inbox gifts';
  end if;

  definition := updated_definition;
  updated_definition := replace(
    definition,
    $old$normalized:=normalized||jsonb_build_array(jsonb_build_object('kind',g->>'kind','quantity',qty,'key',g->>'key','name',gift_name,'template',template));$old$,
    $new$normalized:=normalized||jsonb_build_array(
   jsonb_build_object('kind',g->>'kind','quantity',qty,'key',g->>'key','name',gift_name,'template',template)
   || case
    when g->>'kind'='card' then jsonb_build_object('finish',coalesce(g->>'finish','standard'))
    when g->>'kind'='trophy' then jsonb_build_object('form',coalesce(g->>'form','standard'))
    else '{}'::jsonb
   end);$new$
  );
  if updated_definition = definition then
    raise exception 'Could not preserve card finishes and trophy forms on Inbox messages';
  end if;
  execute updated_definition;
end
$patch_inbox_send$;

do $patch_inbox_claim$
declare
  definition text;
  updated_definition text;
begin
  definition := pg_get_functiondef('public.bf_inbox_claim(uuid)'::regprocedure);
  updated_definition := replace(
    definition,
    $old$where owner_id=uid and source_catalog_id=(g->>'key')::uuid order by created_at,id limit 1 for update;$old$,
    $new$where owner_id=uid and source_catalog_id=(g->>'key')::uuid
    and is_golden=(coalesce(g->>'finish','standard')='golden')
    and is_monochrome=(coalesce(g->>'finish','standard')='monochrome')
    order by created_at,id limit 1 for update;$new$
  );
  if updated_definition = definition then
    raise exception 'Could not select the matching card finish during Inbox claims';
  end if;

  definition := updated_definition;
  updated_definition := replace(
    definition,
    $old$art_seed,description,copies)
     values(uid,t->>'name',t->>'element',(t->>'power')::integer,'Animal',t->>'rarity',(g->>'key')::uuid,
      'animal:'||(g->>'key'),t->>'species',(t->>'art_seed')::integer,'A gift from the Beast Fusion team.',qty);$old$,
    $new$art_seed,description,copies,is_golden,is_monochrome)
     values(uid,t->>'name',t->>'element',(t->>'power')::integer,'Animal',t->>'rarity',(g->>'key')::uuid,
      'animal:'||(g->>'key'),t->>'species',(t->>'art_seed')::integer,'A gift from the Beast Fusion team.',qty,
      coalesce(g->>'finish','standard')='golden',coalesce(g->>'finish','standard')='monochrome');$new$
  );
  if updated_definition = definition then
    raise exception 'Could not preserve Golden and Monochrome card finishes during Inbox claims';
  end if;

  definition := updated_definition;
  updated_definition := replace(
    definition,
    $old$insert into public.bf_player_trophies(user_id,trophy_id,quantity)
    values(uid,(g->>'key')::uuid,qty)
    on conflict(user_id,trophy_id) do update
     set quantity=bf_player_trophies.quantity+excluded.quantity,acquired_at=clock_timestamp();$old$,
    $new$insert into public.bf_player_trophies(user_id,trophy_id,quantity,invaluable_quantity,monochrome_quantity)
    values(uid,(g->>'key')::uuid,qty,
     case when coalesce(g->>'form','standard')='invaluable' then qty else 0 end,
     case when coalesce(g->>'form','standard')='monochrome' then qty else 0 end)
    on conflict(user_id,trophy_id) do update
     set quantity=bf_player_trophies.quantity+excluded.quantity,
      invaluable_quantity=bf_player_trophies.invaluable_quantity+excluded.invaluable_quantity,
      monochrome_quantity=bf_player_trophies.monochrome_quantity+excluded.monochrome_quantity,
      acquired_at=clock_timestamp();$new$
  );
  if updated_definition = definition then
    raise exception 'Could not grant the selected trophy form during Inbox claims';
  end if;

  definition := updated_definition;
  updated_definition := replace(
    definition,
    $old$elsif g->>'kind'='shop_item' then$old$,
    $new$elsif g->>'kind'='variant' then
   if qty is null or qty not between 1 and 99
     or not exists(select 1 from public.bf_card_variants where id=(g->>'key')::uuid) then
    raise exception 'Invalid variant gift';
   end if;
   perform public.bf_variant_add_copies(uid,(g->>'key')::uuid,qty);
  elsif g->>'kind'='shop_item' then$new$
  );
  if updated_definition = definition then
    raise exception 'Could not grant catalog variants during Inbox claims';
  end if;

  execute updated_definition;
end
$patch_inbox_claim$;

notify pgrst, 'reload schema';
commit;
