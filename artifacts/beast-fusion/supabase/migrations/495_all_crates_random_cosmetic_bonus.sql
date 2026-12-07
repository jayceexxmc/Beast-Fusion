begin;

-- Blessed Crates use their own receipt table rather than bf_crate_openings.
-- Track any cosmetic from that separate flow with a durable source as well.
alter table public.bf_cosmetic_items
  add column if not exists source_blessed_opening_request uuid;

alter table public.bf_cosmetic_items
  drop constraint if exists bf_cosmetic_items_source_check;
alter table public.bf_cosmetic_items
  add constraint bf_cosmetic_items_source_check
  check (num_nonnulls(
    source_exploration,
    source_adjustment,
    source_inbox,
    source_crate_opening,
    source_daily_spinner,
    source_blessed_opening_request
  ) = 1) not valid;
alter table public.bf_cosmetic_items
  validate constraint bf_cosmetic_items_source_check;

do $blessed_cosmetic_source_fk$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.bf_cosmetic_items'::regclass
      and conname = 'bf_cosmetic_items_source_blessed_opening_fkey'
  ) then
    alter table public.bf_cosmetic_items
      add constraint bf_cosmetic_items_source_blessed_opening_fkey
      foreign key (user_id, source_blessed_opening_request)
      references public.bf_blessed_openings(user_id, request_id)
      on delete cascade deferrable initially deferred;
  end if;
end
$blessed_cosmetic_source_fk$;

create unique index if not exists bf_cosmetic_items_blessed_opening_unique
  on public.bf_cosmetic_items(user_id, source_blessed_opening_request)
  where source_blessed_opening_request is not null;

-- Ordinary, reward, and Ranked catalog crates share this opening trigger.
-- Every individual crate has one independent 1% bonus-cosmetic roll.
do $global_crate_cosmetic$
declare
  definition text := pg_get_functiondef('public.bf_crate_bonus_item_drops()'::regprocedure);
  anchor text := ' end loop;' || chr(10) || ' return new;' || chr(10) || 'end';
  replacement text := $replacement$ end loop;

 -- bf_global_1pct_random_cosmetic: one independent roll per crate opening.
 if public.bf_random_int(10000) < 100 then
  select * into cosmetic
  from public.bf_cosmetic_catalog
  where not exclusive and key not in ('outline-black','outline-white')
  order by gen_random_uuid()
  limit 1;
  if found then
   insert into public.bf_cosmetic_items(user_id,key,kind,source_crate_opening)
    values(new.user_id,cosmetic.key,cosmetic.kind,new.id);
   new.bonus_rewards:=new.bonus_rewards||jsonb_build_array(jsonb_build_object(
    'kind','cosmetic','key',cosmetic.kind||':'||cosmetic.key,'name',cosmetic.name,
    'quantity',1,'requested_quantity',1,'status','granted'));
  end if;
 end if;
 return new;
end$replacement$;
begin
  if position('bf_global_1pct_random_cosmetic' in definition) = 0 then
    if position(anchor in definition) = 0 then
      raise exception 'Unexpected current crate bonus-drop trigger; inspect before patching';
    end if;
    execute replace(definition, anchor, replacement);
  end if;
end
$global_crate_cosmetic$;

-- Blessed Crates are the only crate reward with a separate receipt flow.
-- Keep the same 1% rule and persist the result so retries never reroll it.
do $blessed_crate_cosmetic$
declare
  definition text := pg_get_functiondef('public.bf_bible_open_crate(uuid,uuid)'::regprocedure);
  old_declaration text := 'declare s public.bf_bible_progress; r jsonb; c public.cards;';
  new_declaration text := 'declare s public.bf_bible_progress; r jsonb; c public.cards; cosmetic public.bf_cosmetic_catalog;';
  anchor text := '  insert into public.bf_blessed_openings(user_id,request_id,receipt) values(p_user,p_request,r);';
  replacement text := $replacement$
  if public.bf_random_int(10000) < 100 then
    select * into cosmetic
    from public.bf_cosmetic_catalog
    where not exclusive and key not in ('outline-black','outline-white')
    order by gen_random_uuid()
    limit 1;
    if found then
      r := r || jsonb_build_object('bonus_cosmetic',
        jsonb_build_object('kind',cosmetic.kind,'key',cosmetic.key,'name',cosmetic.name));
    end if;
  end if;

  insert into public.bf_blessed_openings(user_id,request_id,receipt) values(p_user,p_request,r);
  if r ? 'bonus_cosmetic' then
    insert into public.bf_cosmetic_items(user_id,key,kind,source_blessed_opening_request)
    values(p_user,cosmetic.key,cosmetic.kind,p_request);
  end if;$replacement$;
begin
  if position('source_blessed_opening_request' in definition) = 0 then
    if position(old_declaration in definition) = 0 then
      raise exception 'Unexpected current Blessed Crate declaration; inspect before patching';
    end if;
    definition := replace(definition, old_declaration, new_declaration);
    if position(anchor in definition) = 0 then
      raise exception 'Unexpected current Blessed Crate receipt insert; inspect before patching';
    end if;
    execute replace(definition, anchor, replacement);
  end if;
end
$blessed_crate_cosmetic$;

notify pgrst, 'reload schema';
commit;
