begin;
set local lock_timeout = '5s';

-- Show each pet owner's saved Care Den nickname in shared Decathlon standings.
-- Resolve it when standings are read so existing races and nickname changes
-- are reflected without rewriting race history or exposing owner IDs.
do $patch$
declare
  body text;
  anchor text;
  replacement text;
begin
  body := pg_get_functiondef('public.bf_care_decathlon(text,jsonb)'::regprocedure);

  anchor := 'with scored as (' || chr(10) || '      select r.*,';
  if position(anchor in body) = 0
    or length(body) - length(replace(body, anchor, '')) <> length(anchor) then
    raise exception 'Could not uniquely locate Decathlon racer query anchor';
  end if;
  replacement := anchor || chr(10) ||
    $expr$        (select nullif(trim(cp.nickname),'') from public.bf_companions cp where cp.card_id=coalesce(r.source_card_id,r.card_id)) as owner_pet_nickname,$expr$;
  body := replace(body, anchor, replacement);

  anchor := $anchor$'name',scored.runner_name,$anchor$;
  if position(anchor in body) = 0
    or length(body) - length(replace(body, anchor, '')) <> length(anchor) then
    raise exception 'Could not uniquely locate Decathlon racer name field';
  end if;
  replacement := $replacement$'name',case
      when scored.owner_pet_nickname is null then scored.runner_name
      else scored.owner_pet_nickname || case when scored.is_bot then ' · AI ' || scored.lane_number::text else '' end
    end,$replacement$;
  body := replace(body, anchor, replacement);

  anchor := $anchor$'card',scored.card_snapshot,$anchor$;
  if position(anchor in body) = 0
    or length(body) - length(replace(body, anchor, '')) <> length(anchor) then
    raise exception 'Could not uniquely locate Decathlon racer card field';
  end if;
  replacement := $replacement$'card',case
      when scored.owner_pet_nickname is null then scored.card_snapshot
      else jsonb_set(
        jsonb_set(scored.card_snapshot,'{pet_nickname}',to_jsonb(scored.owner_pet_nickname),true),
        '{name}',to_jsonb(scored.owner_pet_nickname),true
      )
    end,$replacement$;
  body := replace(body, anchor, replacement);

  execute body || ';';
end
$patch$;

commit;
