begin;

alter table public.cards
  add column if not exists is_monochrome boolean not null default false;

do $finish_constraint$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.cards'::regclass and conname='cards_finish_exclusive_check'
  ) then
    alter table public.cards
      add constraint cards_finish_exclusive_check
      check (not (is_golden and is_monochrome)) not valid;
  end if;
end
$finish_constraint$;
alter table public.cards validate constraint cards_finish_exclusive_check;

-- Keep each finish in a separate owned stack for the same catalog card.
drop index if exists public.bf_owned_catalog_animal;
create unique index bf_owned_catalog_animal
  on public.cards(owner_id,source_catalog_id,is_golden,is_monochrome)
  where source_catalog_id is not null;

create or replace function public.bf_store_card_finish_copies(
  p_card public.cards,p_copies integer,p_is_golden boolean,p_is_monochrome boolean
)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare target_id uuid;
begin
  if p_copies<=0 then return; end if;
  if p_is_golden and p_is_monochrome then raise exception 'A card can have only one special finish'; end if;
  if p_card.source_catalog_id is not null then
    insert into public.cards
    select (jsonb_populate_record(
      null::public.cards,
      to_jsonb(p_card)||jsonb_build_object(
        'id',gen_random_uuid(),'is_golden',p_is_golden,'is_monochrome',p_is_monochrome,'copies',p_copies
      )
    )).*
    on conflict(owner_id,source_catalog_id,is_golden,is_monochrome) where source_catalog_id is not null
    do update set copies=least(99,public.cards.copies+excluded.copies);
    return;
  end if;

  select c.id into target_id
  from public.cards c
  where c.owner_id=p_card.owner_id
    and c.is_golden=p_is_golden
    and c.is_monochrome=p_is_monochrome
    and c.category=p_card.category
    and c.name=p_card.name
    and c.discovery_identity is not distinct from p_card.discovery_identity
    and c.image_path is not distinct from p_card.image_path
    and c.recipe is not distinct from p_card.recipe
  order by c.created_at,c.id
  limit 1
  for update;

  if target_id is not null then
    update public.cards set copies=least(99,copies+p_copies) where id=target_id;
  else
    insert into public.cards
    select (jsonb_populate_record(
      null::public.cards,
      to_jsonb(p_card)||jsonb_build_object(
        'id',gen_random_uuid(),'is_golden',p_is_golden,'is_monochrome',p_is_monochrome,'copies',p_copies
      )
    )).*;
  end if;
end
$$;

-- Each pulled copy has a 1% Golden chance and a separate 1% Monochrome
-- chance. The two finishes are exclusive, leaving 98% ordinary copies.
create or replace function public.bf_apply_golden_card_pull()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  added integer;
  golden integer:=0;
  monochrome integer:=0;
  roll integer;
  i integer;
  previous_internal text:=coalesce(current_setting('bf.golden_roll_internal',true),'off');
begin
  if current_setting('bf.golden_roll_internal',true)='on'
    or current_setting('bf.golden_roll_suppressed',true)='on' then
    return new;
  end if;
  if tg_op='INSERT' then
    if new.is_golden or new.is_monochrome then return new; end if;
    added:=new.copies;
  else
    added:=new.copies-old.copies;
    if added<=0 then return new; end if;
  end if;

  for i in 1..added loop
    roll:=public.bf_random_int(10000);
    if roll<100 then golden:=golden+1;
    elsif roll<200 then monochrome:=monochrome+1;
    end if;
  end loop;
  if golden=0 and monochrome=0
    and (tg_op='INSERT' or (not new.is_golden and not new.is_monochrome)) then
    return new;
  end if;

  perform set_config('bf.golden_roll_internal','on',true);
  if tg_op='INSERT' then
    update public.cards set copies=new.copies-golden-monochrome where id=new.id;
  elsif new.is_golden or new.is_monochrome then
    -- Older reward routines can add a pulled copy to an existing finish stack.
    -- Re-route each new copy to its actual roll while retaining old copies.
    update public.cards set copies=old.copies where id=new.id;
    perform public.bf_store_card_finish_copies(new,added-golden-monochrome,false,false);
  else
    update public.cards set copies=old.copies+(added-golden-monochrome) where id=new.id;
  end if;
  perform public.bf_store_card_finish_copies(new,golden,true,false);
  perform public.bf_store_card_finish_copies(new,monochrome,false,true);
  perform set_config('bf.golden_roll_internal',previous_internal,true);
  return new;
end
$$;

revoke all on function public.bf_store_card_finish_copies(public.cards,integer,boolean,boolean) from public,anon,authenticated;
revoke all on function public.bf_apply_golden_card_pull() from public,anon,authenticated;

-- Trades move existing copies, so preserve their finish without rerolling.
do $monochrome_trade_transfer$
declare
  definition text:=pg_get_functiondef('public.bf_trade_settle(uuid,uuid,boolean,uuid)'::regprocedure);
  old_catalog text:=$old$and is_golden=coalesce((snap->>'is_golden')::boolean,false) for update;$old$;
  new_catalog text:=$new$and is_golden=coalesce((snap->>'is_golden')::boolean,false)
       and is_monochrome=coalesce((snap->>'is_monochrome')::boolean,false) for update;$new$;
  new_discovery_marker text:='and is_monochrome=coalesce((snap->>''is_monochrome'')::boolean,false) for update';
  old_insert_columns text:='fusion_duplicate_confirmed,tertiary_element,is_golden)';
  new_insert_columns text:='fusion_duplicate_confirmed,tertiary_element,is_golden,is_monochrome)';
  old_insert_values text:='snap->>''tertiary_element'',coalesce((snap->>''is_golden'')::boolean,false)) returning * into newcard;';
  new_insert_values text:='snap->>''tertiary_element'',coalesce((snap->>''is_golden'')::boolean,false),coalesce((snap->>''is_monochrome'')::boolean,false)) returning * into newcard;';
begin
  if position('bf.golden_roll_suppressed' in definition)=0 then
    raise exception 'Trade settlement is missing its card-finish transfer guard';
  end if;
  if position(new_catalog in definition)=0 then
    if position(old_catalog in definition)=0 then raise exception 'Trade catalog-card transfer query changed'; end if;
    definition:=replace(definition,old_catalog,new_catalog);
  end if;
  if position(new_discovery_marker in definition)=0 then
    definition:=regexp_replace(
      definition,
      $pattern$and category=snap->>'category'[[:space:]]+and is_golden=coalesce\(\(snap->>'is_golden'\)::boolean,false\)[[:space:]]+for update$pattern$,
      $replacement$and category=snap->>'category' and is_golden=coalesce((snap->>'is_golden')::boolean,false) and is_monochrome=coalesce((snap->>'is_monochrome')::boolean,false) for update$replacement$,
      'g'
    );
    if position(new_discovery_marker in definition)=0 then raise exception 'Trade discovery-card transfer query changed'; end if;
  end if;
  if position(new_insert_columns in definition)=0 then
    if position(old_insert_columns in definition)=0 then raise exception 'Trade card snapshot insert columns changed'; end if;
    definition:=replace(definition,old_insert_columns,new_insert_columns);
  end if;
  if position(new_insert_values in definition)=0 then
    if position(old_insert_values in definition)=0 then raise exception 'Trade card snapshot insert values changed'; end if;
    definition:=replace(definition,old_insert_values,new_insert_values);
  end if;
  execute definition;
end
$monochrome_trade_transfer$;

notify pgrst,'reload schema';
commit;
