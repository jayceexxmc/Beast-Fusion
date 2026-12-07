-- Run inside a transaction; all crop, audit, grade and admin writes are rolled back.
do $test$
declare
  v_card uuid;
  v_uid uuid;
  v_catalog uuid;
  v_peer_card uuid;
  v_peer_uid uuid;
  v_source_before jsonb;
  v_peer_before jsonb;
  v_grades_before jsonb;
  v_peer_grades_before jsonb;
  v_result jsonb;
  v_history jsonb;
  v_history_count bigint;
  v_bad double precision;
  v_variant_card uuid;
  v_variant_owner uuid;
  v_variant_id text;
  v_variant_history jsonb;
begin
  select a.id, a.owner_id, a.source_catalog_id, b.id, b.owner_id
    into v_card, v_uid, v_catalog, v_peer_card, v_peer_uid
    from public.cards a
    join public.bf_card_grades g on g.card_id = a.id and g.owner_id = a.owner_id and g.grade is not null
    join public.cards b on b.source_catalog_id = a.source_catalog_id
      and b.owner_id <> a.owner_id and b.copies > 0
    where a.category = 'Animal' and a.copies > 0 and a.source_catalog_id is not null
      and (a.discovery_identity is null or lower(a.discovery_identity) like 'animal:%')
    limit 1;
  if v_card is null then raise exception 'Two owners of one graded catalog animal are required for this rollback-only test'; end if;

  -- Model another owner grading the same shared animal in this isolated transaction.
  insert into public.bf_card_grades(card_id, owner_id, grade)
    select v_peer_card, v_peer_uid, 7
    where not exists (
      select 1 from public.bf_card_grades g
      where g.card_id = v_peer_card and g.owner_id = v_peer_uid and g.grade is not null
    );
  select to_jsonb(c) into v_source_before from public.cards c where c.id = v_card;
  select to_jsonb(c) into v_peer_before from public.cards c where c.id = v_peer_card;
  select jsonb_agg(to_jsonb(g) order by g.id) into v_grades_before from public.bf_card_grades g where g.card_id = v_card;
  select jsonb_agg(to_jsonb(g) order by g.id) into v_peer_grades_before from public.bf_card_grades g where g.card_id = v_peer_card;
  select count(*) into v_history_count from public.bf_bfa_art_crop_history h where h.catalog_id = v_catalog;

  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.bf_bfa_art_crop_save(v_card, 50, 50, 1);
    raise exception 'Anonymous crop save was accepted';
  exception when insufficient_privilege then null;
  end;

  -- First owner updates the global crop; the second owner's separate card row sees it.
  perform set_config('request.jwt.claim.sub', v_uid::text, true);
  v_result := public.bf_bfa_art_crop_save(v_card, 91, 11, 1.11);
  if not (v_result->>'editable')::boolean
    or v_result->'crop' <> '{"x":91,"y":11,"zoom":1.11}'::jsonb
    or public.bf_bfa_art_crop(v_card) <> v_result
  then raise exception 'The global shared crop did not round-trip'; end if;

  perform set_config('request.jwt.claim.sub', v_peer_uid::text, true);
  v_result := public.bf_bfa_art_crop(v_peer_card);
  if not (v_result->>'editable')::boolean
    or v_result->'crop' <> '{"x":91,"y":11,"zoom":1.11}'::jsonb
  then raise exception 'Another owner could not view the shared BFA crop'; end if;
  v_result := public.bf_bfa_art_crop_save(v_peer_card, 6, 89, 2.4);
  if v_result->'crop' <> '{"x":6,"y":89,"zoom":2.4}'::jsonb then
    raise exception 'Another owner could not correct the shared BFA crop';
  end if;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);
  if public.bf_bfa_art_crop(v_card)->'crop' <> '{"x":6,"y":89,"zoom":2.4}'::jsonb then
    raise exception 'The corrected crop was not shared back to the first owner';
  end if;

  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  foreach v_bad in array array[-1, 101, 'NaN'::double precision, 'Infinity'::double precision, null] loop
    begin
      perform public.bf_bfa_art_crop_save(v_card, v_bad, 50, 1);
      raise exception 'Invalid crop coordinates were accepted';
    exception when invalid_parameter_value then null;
    end;
  end loop;
  begin
    perform public.bf_bfa_art_crop_save(v_card, 50, 50, 2.6);
    raise exception 'Invalid crop zoom was accepted';
  exception when invalid_parameter_value then null;
  end;

  -- Crop history is private to catalog administrators.
  begin
    perform public.bf_bfa_art_crop_history('animal:' || v_catalog::text, 0, 50);
    raise exception 'A non-admin read the crop audit log';
  exception when insufficient_privilege then null;
  end;
  if (public.bf_bfa_art_crop(v_card)->>'editable')::boolean then
    raise exception 'A non-owner could view a graded card crop';
  end if;
  insert into public.bf_admin_users(user_id) values (v_uid) on conflict do nothing;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);
  v_history := public.bf_bfa_art_crop_history('animal:' || v_catalog::text, 0, 50);
  if (v_history->>'total')::bigint < v_history_count + 2
    or (v_history->'entries'->0->>'actor_id')::uuid <> v_peer_uid
    or v_history->'entries'->0->'old_crop' <> '{"x":91,"y":11,"zoom":1.11}'::jsonb
    or v_history->'entries'->0->'new_crop' <> '{"x":6,"y":89,"zoom":2.4}'::jsonb
  then raise exception 'The admin catalog history did not retain actors and before/after crops'; end if;

  select c.id, c.owner_id, substring(c.discovery_identity from 9)
    into v_variant_card, v_variant_owner, v_variant_id
    from public.cards c
    join public.bf_card_grades g on g.card_id = c.id and g.owner_id = c.owner_id and g.grade is not null
    where c.copies > 0 and lower(c.discovery_identity) ~ '^variant:[0-9a-f-]{36}$'
    limit 1;
  if v_variant_card is not null then
    perform set_config('request.jwt.claim.sub', v_variant_owner::text, true);
    perform public.bf_bfa_art_crop_save(v_variant_card, 33, 66, 1.5);
    insert into public.bf_admin_users(user_id) values (v_variant_owner) on conflict do nothing;
    v_variant_history := public.bf_bfa_art_crop_history('variant:' || v_variant_id, 0, 50);
    if (v_variant_history->>'total')::bigint < 1
      or (v_variant_history->'entries'->0->>'actor_id')::uuid <> v_variant_owner
      or v_variant_history->'entries'->0->'new_crop' <> '{"x":33,"y":66,"zoom":1.5}'::jsonb
    then raise exception 'Variant crop history did not appear in the admin variant catalog'; end if;
  end if;
  if has_function_privilege('anon', 'public.bf_bfa_art_crop_history(text,integer,integer)', 'EXECUTE')
    or has_table_privilege('authenticated', 'public.bf_bfa_art_crop_history', 'SELECT,INSERT,UPDATE,DELETE')
  then raise exception 'Crop history access grants are too broad'; end if;

  if v_source_before is distinct from (select to_jsonb(c) from public.cards c where c.id = v_card)
    or v_peer_before is distinct from (select to_jsonb(c) from public.cards c where c.id = v_peer_card)
    or v_grades_before is distinct from (select jsonb_agg(to_jsonb(g) order by g.id) from public.bf_card_grades g where g.card_id = v_card)
    or v_peer_grades_before is distinct from (select jsonb_agg(to_jsonb(g) order by g.id) from public.bf_card_grades g where g.card_id = v_peer_card)
  then raise exception 'BFA cropping changed source cards or grade records'; end if;
  raise notice 'PASS: shared crop across owners, re-cropping, actor and before/after audit, bounds, private history and unchanged source/grade records';
end
$test$;
