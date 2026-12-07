begin;

-- Variants remain one playable card per style. The quantity here represents
-- collectible copies of the cosmetic; only copies beyond the first are tradeable.
alter table public.bf_variant_ownership
  add column if not exists copies integer not null default 1;

do $migration$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.bf_variant_ownership'::regclass
      and conname = 'bf_variant_ownership_copies_check'
  ) then
    alter table public.bf_variant_ownership
      add constraint bf_variant_ownership_copies_check check (copies between 1 and 99);
  end if;
end
$migration$;

create or replace function public.bf_variant_duplicate_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  existing_copies integer;
begin
  if new.copies is null then
    new.copies := 1;
  end if;
  if new.copies < 1 or new.copies > 99 then
    raise exception 'Variant copies must be between 1 and 99';
  end if;

  -- Serialize first-time awards too, so concurrent grants become a new row
  -- followed by a quantity increment rather than a lost ON CONFLICT reward.
  perform pg_advisory_xact_lock(
    hashtextextended(new.user_id::text || ':' || new.variant_id::text, 267)
  );

  select copies
    into existing_copies
    from public.bf_variant_ownership
   where user_id = new.user_id and variant_id = new.variant_id
   for update;

  if found then
    if existing_copies + new.copies > 99 then
      raise exception 'You cannot own more than 99 copies of one variant';
    end if;
    update public.bf_variant_ownership
       set copies = copies + new.copies
     where user_id = new.user_id and variant_id = new.variant_id;
    -- The attempted INSERT represents an additional award; the existing row
    -- was updated above, so suppress the duplicate row.
    return null;
  end if;

  return new;
end
$function$;

drop trigger if exists zz_variant_duplicate_before_insert on public.bf_variant_ownership;
create trigger zz_variant_duplicate_before_insert
before insert on public.bf_variant_ownership
for each row execute function public.bf_variant_duplicate_before_insert();

create or replace function public.bf_variant_add_copies(
  p_user uuid,
  p_variant uuid,
  p_quantity integer
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  total_copies integer;
begin
  if p_user is null or p_variant is null or p_quantity is null or p_quantity < 1 or p_quantity > 99 then
    raise exception 'Invalid variant quantity';
  end if;

  insert into public.bf_variant_ownership(user_id, variant_id, copies)
  values (p_user, p_variant, p_quantity)
  on conflict (user_id, variant_id) do nothing;

  select copies
    into total_copies
    from public.bf_variant_ownership
   where user_id = p_user and variant_id = p_variant;

  if total_copies is null then
    raise exception 'Variant award could not be recorded';
  end if;
  return total_copies;
end
$function$;

revoke all on function public.bf_variant_duplicate_before_insert() from public, anon, authenticated;
revoke all on function public.bf_variant_add_copies(uuid, uuid, integer) from public, anon, authenticated;

-- Catalog and collection responses expose the owned copy count.
create or replace function public.bf_variant_info(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  select public.bf_variant_info_before_market_exclusive(v.id)
    || jsonb_build_object(
      'exclusive', v.exclusive or v.raid_event_id is not null
        or v.room_raid_template_id is not null or v.ranked_prize,
      'owned_quantity', coalesce((
        select o.copies
          from public.bf_variant_ownership o
         where o.user_id = auth.uid() and o.variant_id = v.id
      ), 0)
    )
    from public.bf_card_variants v
   where v.id = p_id
$function$;

-- Variant drops now remain eligible after the first copy has been acquired.
do $migration$
declare
  patch record;
  definition text;
  updated_definition text;
begin
  for patch in
    select *
      from (values
        ('public.bf_daily_spinner_claim(uuid)'::text,
         'not exists(select 1 from public.bf_variant_ownership o where o.user_id=uid and o.variant_id=v.id)'),
        ('public.bf_paid_spinner_one(uuid,uuid,integer)'::text,
         'not exists(select 1 from public.bf_variant_ownership o where o.user_id=p_user and o.variant_id=v.id)'),
        ('public.bf_minigame_league_claim_gift(uuid,uuid,text,text)'::text,
         'not exists(select 1 from public.bf_variant_ownership o where o.user_id=p_user and o.variant_id=v.id)'),
        ('public.bf_minigame_win_card_deliver(uuid,text,uuid)'::text,
         'not exists(select 1 from public.bf_variant_ownership o where o.user_id=p_user and o.variant_id=v.id)'),
        ('public.bf_room_raid_board()'::text,
         'not exists(select 1 from public.bf_variant_ownership owned where owned.user_id=uid and owned.variant_id=v.id)')
      ) as edits(signature, condition)
  loop
    definition := pg_get_functiondef(patch.signature::regprocedure);
    updated_definition := replace(definition, patch.condition, 'true');
    if updated_definition = definition then
      raise exception 'Could not update repeat variant reward selection in %', patch.signature;
    end if;
    execute updated_definition;
  end loop;
end
$migration$;

-- A duplicate awarded from a crate is still a successful reward even though
-- the ownership row was incremented by the before-insert trigger.
do $migration$
declare
  definition text;
  updated_definition text;
  old_status text;
  new_status text;
begin
  definition := pg_get_functiondef('public.bf_crate_bonus_item_drops()'::regprocedure);
  old_status := $old$get diagnostics rows_changed=row_count;
     if rows_changed>0 then granted:=1;status:='granted';else status:='already_owned';end if;$old$;
  new_status := $new$get diagnostics rows_changed=row_count;
     granted:=1;status:='granted';$new$;
  updated_definition := replace(definition, old_status, new_status);
  if updated_definition = definition then
    raise exception 'Could not update duplicate variant crate receipts';
  end if;
  execute updated_definition;
end
$migration$;

-- Expose only tradeable extras in the market inventory. Event-exclusive and
-- Ranked variants keep their existing claim restrictions.
do $migration$
declare
  definition text;
  updated_definition text;
  old_item text;
  new_item text;
begin
  definition := pg_get_functiondef('public.bf_trade_market_state_unchecked()'::regprocedure);
  old_item := $old$'parent_name',public.bf_variant_parent(v.parent_identity),'image_path',v.image_path,
  'ranked_prize',v.ranked_prize,'raid_event_id',v.raid_event_id)$old$;
  new_item := $new$'parent_name',public.bf_variant_parent(v.parent_identity),'image_path',v.image_path,
  'quantity',o.copies,'tradeable_quantity',o.copies-1,
  'ranked_prize',v.ranked_prize,'raid_event_id',v.raid_event_id)$new$;
  updated_definition := replace(definition, old_item, new_item);
  if updated_definition = definition then
    raise exception 'Could not add variant quantities to the Trade Post inventory';
  end if;

  definition := updated_definition;
  old_item := $old$where o.user_id=uid;$old$;
  new_item := $new$where o.user_id=uid and o.copies>1
    and not coalesce(v.exclusive,false) and not coalesce(v.ranked_prize,false)
    and v.raid_event_id is null and v.room_raid_template_id is null;$new$;
  updated_definition := replace(definition, old_item, new_item);
  if updated_definition = definition then
    raise exception 'Could not limit Trade Post variants to duplicate copies';
  end if;
  execute updated_definition;
end
$migration$;

-- Accept both older string IDs and the quantity-aware object payload.
do $migration$
declare
  definition text;
  updated_definition text;
  old_check text;
  new_check text;
  start_marker text;
  end_marker text;
  start_pos integer;
  end_pos integer;
  relative_end integer;
  new_loop text;
begin
  definition := pg_get_functiondef(
    'public.bf_trade_hold_bundle(uuid,jsonb,uuid,uuid,boolean)'::regprocedure
  );

  old_check := $old$if (select count(*)<>count(distinct value) from jsonb_array_elements_text(coalesce(b->'variants','[]'::jsonb))) then raise exception 'List a variant only once per bundle';end if;$old$;
  new_check := $new$if (
    select count(*) <> count(distinct case
      when jsonb_typeof(value) = 'string' then value #>> '{}'
      else value->>'id'
    end)
    from jsonb_array_elements(coalesce(b->'variants','[]'::jsonb))
  ) then
    raise exception 'List a variant only once per bundle';
  end if;$new$;
  updated_definition := replace(definition, old_check, new_check);
  if updated_definition = definition then
    raise exception 'Could not update duplicate-variant bundle validation';
  end if;
  definition := updated_definition;

  start_marker := $start$for text_item in select value from jsonb_array_elements_text(coalesce(b->'variants','[]'::jsonb)) loop$start$;
  end_marker := $end$for item in select value from jsonb_array_elements(coalesce(b->'crates','[]'::jsonb)) loop$end$;
  start_pos := strpos(definition, start_marker);
  if start_pos = 0 then
    raise exception 'Could not find the variant escrow block';
  end if;
  relative_end := strpos(substring(definition from start_pos), end_marker);
  if relative_end = 0 then
    raise exception 'Could not find the end of the variant escrow block';
  end if;
  end_pos := start_pos + relative_end - 1;

  new_loop := $loop$for item in select value from jsonb_array_elements(coalesce(b->'variants','[]'::jsonb)) loop
    if jsonb_typeof(item) = 'string' then
      v_id := (item #>> '{}')::uuid;
      q := 1;
    elsif jsonb_typeof(item) = 'object'
      and coalesce(item->>'quantity','') ~ '^[0-9]{1,2}$' then
      v_id := nullif(item->>'id','')::uuid;
      q := (item->>'quantity')::integer;
    else
      raise exception 'Variant quantities must be whole numbers';
    end if;
    if v_id is null or q < 1 or q > 99 then
      raise exception 'Variant quantities must be between 1 and 99';
    end if;
    select cv.* into v
      from public.bf_card_variants cv
      join public.bf_variant_ownership own on own.variant_id=cv.id
     where cv.id=v_id and own.user_id=uid
     for update of cv, own;
    if v.id is null then
      raise exception 'You no longer own a variant in this bundle';
    end if;
    if coalesce(v.exclusive,false) or v.ranked_prize
      or v.raid_event_id is not null or v.room_raid_template_id is not null then
      raise exception 'This exclusive variant cannot be traded';
    end if;
    select own.copies into available
      from public.bf_variant_ownership own
     where own.user_id=uid and own.variant_id=v_id
     for update;
    if available is null or available < q + 1 then
      raise exception 'You can trade only duplicate copies and must keep one copy';
    end if;

    update public.bf_variant_ownership
       set copies=copies-q
     where user_id=uid and variant_id=v_id;
    insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity,snapshot)
    values(p_listing,p_offer,uid,'variant',v_id::text,q,jsonb_build_object('copies_deducted',true));
    variants_out:=variants_out||jsonb_build_array(jsonb_build_object(
      'id',v.id,'label',v.label,'parent_identity',v.parent_identity,
      'parent_name',public.bf_variant_parent(v.parent_identity),'image_path',v.image_path,
      'ranked_prize',v.ranked_prize,'raid_event_id',v.raid_event_id,'quantity',q
    ));
  end loop;
  $loop$;

  definition := substring(definition from 1 for start_pos - 1)
    || new_loop
    || substring(definition from end_pos);
  execute definition;
end
$migration$;

-- Trade acceptance transfers the escrowed quantity; cancellation returns it.
-- Unmarked rows are legacy escrows created before copies were debited.
do $migration$
declare
  definition text;
  start_marker text;
  end_marker text;
  start_pos integer;
  end_pos integer;
  relative_end integer;
  new_branch text;
begin
  definition := pg_get_functiondef('public.bf_trade_settle(uuid,uuid,boolean,uuid)'::regprocedure);
  start_marker := $start$elsif e.asset_type='variant' then$start$;
  end_marker := $end$elsif e.asset_type='voucher' then$end$;
  start_pos := strpos(definition, start_marker);
  if start_pos = 0 then
    raise exception 'Could not find the variant settlement block';
  end if;
  relative_end := strpos(substring(definition from start_pos), end_marker);
  if relative_end = 0 then
    raise exception 'Could not find the end of the variant settlement block';
  end if;
  end_pos := start_pos + relative_end - 1;

  new_branch := $branch$elsif e.asset_type='variant' then
   v_id:=e.asset_id::uuid;
   if coalesce((snap->>'copies_deducted')::boolean,false) then
    if p_accept and dest<>e.owner_id then
     perform public.bf_variant_add_copies(dest,v_id,e.quantity);
    else
     perform public.bf_variant_add_copies(e.owner_id,v_id,e.quantity);
    end if;
   elsif p_accept and dest<>e.owner_id then
    -- Older escrows did not debit the seller's unique ownership row.
    perform public.bf_variant_add_copies(dest,v_id,e.quantity);
   elsif not p_accept and nullif(snap->>'equipped_card_id','') is not null then
    target_card:=(snap->>'equipped_card_id')::uuid;
    if exists(select 1 from public.cards where id=target_card and owner_id=dest)
      and not exists(select 1 from public.bf_variant_equips where card_id=target_card) then
     insert into public.bf_variant_equips(card_id,user_id,variant_id)
      values(target_card,dest,v_id) on conflict do nothing;
    end if;
   end if;
  $branch$;

  definition := substring(definition from 1 for start_pos - 1)
    || new_branch
    || substring(definition from end_pos);
  execute definition;
end
$migration$;

commit;
