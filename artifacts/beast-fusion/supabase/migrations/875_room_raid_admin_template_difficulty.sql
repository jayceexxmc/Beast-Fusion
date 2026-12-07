begin;
select set_config('search_path', 'public, pg_temp', true);

alter table public.bf_room_raid_catalog
  add column if not exists default_difficulty text not null default 'hard';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.bf_room_raid_catalog'::regclass
      and conname = 'bf_room_raid_catalog_default_difficulty_check'
  ) then
    alter table public.bf_room_raid_catalog
      add constraint bf_room_raid_catalog_default_difficulty_check
      check (default_difficulty in ('easy', 'normal', 'hard', 'legendary', 'nightmare'));
  end if;
end
$$;

do $patch$
declare
  definition text;
  anchor text;
  replacement text;
begin
  definition := pg_get_functiondef('public.bf_room_raid_template(uuid)'::regprocedure);
  if position('default_difficulty' in definition) = 0 then
    anchor := $anchor$'id',c.id,'name',c.name,'base_hp',c.base_hp,'available',c.available,$anchor$;
    replacement := $replacement$'id',c.id,'name',c.name,'base_hp',c.base_hp,'default_difficulty',c.default_difficulty,'available',c.available,$replacement$;
    if position(anchor in definition) = 0 then
      raise exception 'Could not find the expected Room Raid template fields';
    end if;
    execute replace(definition, anchor, replacement);
  end if;

  definition := pg_get_functiondef('public.bf_admin_room_raid_save(jsonb)'::regprocedure);
  if position('difficulty_value text' in definition) = 0 then
    anchor := 'k text;n numeric;';
    replacement := 'k text;n numeric;difficulty_value text;';
    if position(anchor in definition) = 0 then
      raise exception 'Could not find the expected Room Raid admin save variables';
    end if;
    definition := replace(definition, anchor, replacement);

    anchor := ' if art is null or exists(';
    replacement := $replacement$
 difficulty_value := coalesce(
   nullif(lower(trim(p_payload->>'default_difficulty')), ''),
   nullif(lower(trim(c.default_difficulty)), ''),
   'hard'
 );
 if difficulty_value not in ('easy','normal','hard','legendary','nightmare') then
   raise exception 'Choose a valid fixed raid difficulty';
 end if;
 if art is null or exists($replacement$;
    if position(anchor in definition) = 0 then
      raise exception 'Could not find the Room Raid admin save validation point';
    end if;
    definition := replace(definition, anchor, replacement);

    anchor := 'rewards,created_by)';
    replacement := 'rewards,created_by,default_difficulty)';
    if position(anchor in definition) = 0 then
      raise exception 'Could not find the Room Raid template insert fields';
    end if;
    definition := replace(definition, anchor, replacement);

    anchor := 'rewards_value,uid) returning * into c;';
    replacement := 'rewards_value,uid,difficulty_value) returning * into c;';
    if position(anchor in definition) = 0 then
      raise exception 'Could not find the Room Raid template insert values';
    end if;
    definition := replace(definition, anchor, replacement);

    anchor := 'update public.bf_room_raid_catalog set name=trim(p_payload->>''name''),base_hp=(p_payload->>''base_hp'')::bigint,';
    replacement := 'update public.bf_room_raid_catalog set name=trim(p_payload->>''name''),base_hp=(p_payload->>''base_hp'')::bigint,default_difficulty=difficulty_value,';
    if position(anchor in definition) = 0 then
      raise exception 'Could not find the Room Raid template update fields';
    end if;
    definition := replace(definition, anchor, replacement);
    execute definition;
  end if;

  definition := pg_get_functiondef('public.bf_room_raid_action(text,jsonb)'::regprocedure);
  if position('room_raid_admin_locked_difficulty_v1' in definition) = 0 then
    anchor := $anchor$difficulty_value := coalesce(nullif(lower(trim(p_payload->>'difficulty')), ''), 'hard');$anchor$;
    if (length(definition) - length(replace(definition, anchor, ''))) / length(anchor) <> 2 then
      raise exception 'Expected exactly two Room Raid player difficulty assignments';
    end if;
    replacement := $replacement$
    -- room_raid_admin_locked_difficulty_v1
    difficulty_value := coalesce(nullif(lower(trim(c.default_difficulty)), ''), 'hard');
    if nullif(lower(trim(p_payload->>'difficulty')), '') is not null
      and lower(trim(p_payload->>'difficulty')) <> difficulty_value then
      raise exception 'This raid uses its admin-set difficulty';
    end if;$replacement$;
    execute replace(definition, anchor, replacement);
  end if;
end
$patch$;

notify pgrst, 'reload schema';
commit;
