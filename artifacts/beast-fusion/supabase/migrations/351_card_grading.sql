create table if not exists public.bf_card_grades (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.cards(id),
  owner_id uuid not null references auth.users(id) on delete cascade,
  grade smallint not null check (grade between 1 and 10),
  created_at timestamptz not null default clock_timestamp(),
  trade_escrow_id bigint references public.bf_trade_escrow(id) on delete set null
);

create index if not exists bf_card_grades_owner_card
  on public.bf_card_grades(owner_id, card_id, created_at desc);
create index if not exists bf_card_grades_open_trade
  on public.bf_card_grades(card_id, owner_id)
  where trade_escrow_id is not null;

create table if not exists public.bf_card_grading_requests (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  card_id uuid not null references public.cards(id),
  grade_copy_id uuid not null references public.bf_card_grades(id),
  grade smallint not null check (grade between 1 and 10),
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, request_id)
);

alter table public.bf_card_grades enable row level security;
alter table public.bf_card_grading_requests enable row level security;
revoke all on public.bf_card_grades, public.bf_card_grading_requests from public, anon, authenticated;

create or replace function public.bf_card_grading_state()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  result jsonb;
begin
  if uid is null then raise exception 'Sign in to view graded cards'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',grade_copy.id,
    'card_id',grade_copy.card_id,
    'grade',grade_copy.grade,
    'created_at',grade_copy.created_at,
    'in_trade',grade_copy.trade_escrow_id is not null
  ) order by grade_copy.created_at desc,grade_copy.id),'[]'::jsonb)
  into result
  from public.bf_card_grades grade_copy
  join public.cards card on card.id=grade_copy.card_id and card.owner_id=uid
  where grade_copy.owner_id=uid;
  return result;
end
$function$;

create or replace function public.bf_card_grade(p_card uuid, p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  card public.cards;
  prior public.bf_card_grading_requests;
  grade_copy_id uuid;
  result_grade smallint;
  wallet_balance bigint;
begin
  if uid is null or p_card is null or p_request is null then
    raise exception 'Sign in and try grading this card again';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('card-grade:'||uid::text||':'||p_request::text,0));
  select * into prior
  from public.bf_card_grading_requests
  where user_id=uid and request_id=p_request;
  if found then
    if prior.card_id<>p_card then raise exception 'This grading request was already used for another card'; end if;
    return jsonb_build_object(
      'card_id',prior.card_id,'grade_copy_id',prior.grade_copy_id,
      'grade',prior.grade,'coins_spent',5000,'already_applied',true
    );
  end if;

  perform 1 from public.profiles where id=uid for update;
  if not found then raise exception 'Player account not found'; end if;
  select * into card from public.cards where id=p_card and owner_id=uid for update;
  if card.id is null then raise exception 'You no longer own this card'; end if;
  if card.copies - (
    select count(*)::integer from public.bf_card_grades grade_copy
    where grade_copy.card_id=card.id and grade_copy.owner_id=uid
  ) < 1 then
    raise exception 'There are no ungraded copies of this card left';
  end if;

  update public.bf_wallets
  set balance=balance-5000,updated_at=clock_timestamp()
  where user_id=uid and balance>=5000
  returning balance into wallet_balance;
  if not found then
    if not exists(select 1 from public.bf_wallets where user_id=uid) then
      raise exception 'Your coin wallet is unavailable. Refresh and try again.';
    end if;
    raise exception 'BFA grading costs 5,000 coins. Your balance is too low.';
  end if;

  result_grade := floor(random()*10)::integer+1;
  insert into public.bf_card_grades(card_id,owner_id,grade)
  values(card.id,uid,result_grade)
  returning id into grade_copy_id;

  insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
  values(uid,'card-grade:'||p_request::text,'market',-5000,
    jsonb_build_object('activity','card_grading','card_id',card.id,'grade_copy_id',grade_copy_id,'grade',result_grade));

  insert into public.bf_card_grading_requests(user_id,request_id,card_id,grade_copy_id,grade)
  values(uid,p_request,card.id,grade_copy_id,result_grade);

  return jsonb_build_object(
    'card_id',card.id,'grade_copy_id',grade_copy_id,
    'grade',result_grade,'coins_spent',5000,'already_applied',false
  );
end
$function$;

revoke all on function public.bf_card_grading_state() from public, anon;
revoke all on function public.bf_card_grade(uuid,uuid) from public, anon;
grant execute on function public.bf_card_grading_state() to authenticated;
grant execute on function public.bf_card_grade(uuid,uuid) to authenticated;

create or replace function public.bf_card_grade_copy_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  graded_count integer;
begin
  if new.copies is distinct from old.copies then
    select count(*)::integer into graded_count
    from public.bf_card_grades grade_copy
    where grade_copy.card_id=old.id and grade_copy.owner_id=old.owner_id;
    if new.copies < coalesce(graded_count,0) then
      raise exception 'Graded card copies cannot be removed';
    end if;
  end if;
  return new;
end
$function$;

drop trigger if exists bf_card_grade_copy_guard on public.cards;
create trigger bf_card_grade_copy_guard
before update of copies on public.cards
for each row execute function public.bf_card_grade_copy_guard();

alter table public.bf_trade_escrow
  drop constraint if exists bf_trade_escrow_asset_type_check;
alter table public.bf_trade_escrow
  add constraint bf_trade_escrow_asset_type_check
  check (asset_type in ('card','graded_card','coins','fusion_cell','pet_pill','coin_shield',
    'variant','variant_token','crate','voucher','trophy'));

do $migration$
declare
  definition text;
  original text;
  replacement text;
begin
  definition:=pg_get_functiondef('public.bf_trade_market_state_unchecked()'::regprocedure);
  original:='declare uid uuid:=auth.uid();inventory jsonb;card_items jsonb;variant_items jsonb;crate_items jsonb;voucher_items jsonb;trophy_items jsonb;';
  replacement:='declare uid uuid:=auth.uid();inventory jsonb;card_items jsonb;graded_card_items jsonb;variant_items jsonb;crate_items jsonb;voucher_items jsonb;trophy_items jsonb;';
  if position(original in definition)=0 then raise exception 'Card grading migration: market inventory declaration changed'; end if;
  definition:=replace(definition,original,replacement);

  original:='''quantity'',c.copies-1) order by coalesce(nullif(c.shared_name,''''),c.name),c.id),''[]'')';
  replacement:='''quantity'',c.copies-1-(select count(*)::integer from public.bf_card_grades grade_copy where grade_copy.card_id=c.id and grade_copy.owner_id=uid)) order by coalesce(nullif(c.shared_name,''''),c.name),c.id),''[]'')';
  if position(original in definition)=0 then raise exception 'Card grading migration: market card quantity expression changed'; end if;
  definition:=replace(definition,original,replacement);

  original:='where c.owner_id=uid and c.copies>1';
  replacement:='where c.owner_id=uid and c.copies-(select count(*)::integer from public.bf_card_grades grade_copy where grade_copy.card_id=c.id and grade_copy.owner_id=uid)>1';
  if position(original in definition)=0 then raise exception 'Card grading migration: market card eligibility changed'; end if;
  definition:=replace(definition,original,replacement);

  original:='  and not exists(select 1 from public.bf_care_breeding cb where cb.card_id=c.id);';
  replacement:='  and not exists(select 1 from public.bf_care_breeding cb where cb.card_id=c.id);' || E'\n' ||
  ' select coalesce(jsonb_agg(jsonb_build_object(''id'',grade_copy.id,''card_id'',card.id,' ||
  '''name'',coalesce(nullif(card.shared_name,''''),card.name),''grade'',grade_copy.grade,''quantity'',1,' ||
  '''category'',card.category,''rarity'',card.rarity,''element'',card.element,' ||
  '''secondary_element'',card.secondary_element,''tertiary_element'',card.tertiary_element,' ||
  '''power'',card.power) order by card.name,grade_copy.grade desc,grade_copy.created_at desc),''[]'')' || E'\n' ||
  ' into graded_card_items from public.bf_card_grades grade_copy join public.cards card' || E'\n' ||
  '  on card.id=grade_copy.card_id and card.owner_id=uid' || E'\n' ||
  ' where grade_copy.owner_id=uid and grade_copy.trade_escrow_id is null' || E'\n' ||
  '  and not exists(select 1 from public.bf_companions cp where cp.card_id=card.id)' || E'\n' ||
  '  and not exists(select 1 from public.bf_care_active ca where ca.card_id=card.id)' || E'\n' ||
  '  and not exists(select 1 from public.bf_care_breeding cb where cb.card_id=card.id);';
  if position(original in definition)=0 then raise exception 'Card grading migration: market card query boundary changed'; end if;
  definition:=replace(definition,original,replacement);

  original:='''cards'',card_items,''variants'',variant_items';
  replacement:='''cards'',card_items,''graded_cards'',graded_card_items,''variants'',variant_items';
  if position(original in definition)=0 then raise exception 'Card grading migration: market inventory JSON changed'; end if;
  definition:=replace(definition,original,replacement);
  execute definition;
end
$migration$;

do $migration$
declare
  definition text;
  original text;
  replacement text;
begin
  definition:=pg_get_functiondef('public.bf_trade_hold_bundle(uuid,jsonb,uuid,uuid,boolean)'::regprocedure);
  original:='voucher public.bf_ranked_custom_requests;' || E'\n' ||
  ' coins integer;cells integer;tokens integer;pill_qty integer;shield_qty integer;cards_out jsonb:=''[]'';variants_out jsonb:=''[]'';crates_out jsonb:=''[]'';vouchers_out jsonb:=''[]'';trophies_out jsonb:=''[]'';';
  replacement:='voucher public.bf_ranked_custom_requests;grade_copy public.bf_card_grades;grade_escrow_count integer;grade_escrow_id bigint;' || E'\n' ||
  ' coins integer;cells integer;tokens integer;pill_qty integer;shield_qty integer;cards_out jsonb:=''[]'';graded_cards_out jsonb:=''[]'';variants_out jsonb:=''[]'';crates_out jsonb:=''[]'';vouchers_out jsonb:=''[]'';trophies_out jsonb:=''[]'';';
  if position(original in definition)=0 then raise exception 'Card grading migration: trade escrow declarations changed'; end if;
  definition:=replace(definition,original,replacement);

  original:='ARRAY[''cards'',''coins'',''cells'',''pet_pills'',''coin_shields'',''variants'',''variant_tokens'',''crates'',''vouchers'',''trophies'']';
  replacement:='ARRAY[''cards'',''graded_cards'',''coins'',''cells'',''pet_pills'',''coin_shields'',''variants'',''variant_tokens'',''crates'',''vouchers'',''trophies'']';
  if position(original in definition)=0 then raise exception 'Card grading migration: trade bundle allowlist changed'; end if;
  definition:=replace(definition,original,replacement);

  original:='array[''cards'',''variants'',''crates'',''vouchers'',''trophies'']';
  replacement:='array[''cards'',''graded_cards'',''variants'',''crates'',''vouchers'',''trophies'']';
  if position(original in definition)=0 then raise exception 'Card grading migration: trade bundle array validation changed'; end if;
  definition:=replace(definition,original,replacement);

  original:='if c.copies<=q then raise exception ''Keep at least one copy of every card in your collection'';end if;';
  replacement:='if c.copies-(select count(*)::integer from public.bf_card_grades grade_copy where grade_copy.card_id=c.id and grade_copy.owner_id=uid)<=q then raise exception ''Keep at least one ungraded copy of every card in your collection'';end if;';
  if position(original in definition)=0 then raise exception 'Card grading migration: standard card escrow rule changed'; end if;
  definition:=replace(definition,original,replacement);

  original:=' for item in select value from jsonb_array_elements(coalesce(b->''variants'',''[]''::jsonb)) loop';
  replacement:=
  ' for item in select value from jsonb_array_elements(coalesce(b->''graded_cards'',''[]''::jsonb)) loop' || E'\n' ||
  '  if coalesce(item->>''quantity'',''1'')<>''1'' then raise exception ''Each graded card copy is selected separately'';end if;' || E'\n' ||
  '  v_id:=nullif(item->>''id'','''')::uuid;' || E'\n' ||
  '  if v_id is null then raise exception ''Choose a graded card to trade'';end if;' || E'\n' ||
  '  select * into grade_copy from public.bf_card_grades where id=v_id and owner_id=uid and trade_escrow_id is null for update;' || E'\n' ||
  '  if grade_copy.id is null then raise exception ''This graded card is no longer available to trade'';end if;' || E'\n' ||
  '  select * into c from public.cards where id=grade_copy.card_id and owner_id=uid for update;' || E'\n' ||
  '  if c.id is null then raise exception ''The graded card record is no longer available'';end if;' || E'\n' ||
  '  if exists(select 1 from public.bf_companions where card_id=c.id)' || E'\n' ||
  '    or exists(select 1 from public.bf_care_active where card_id=c.id)' || E'\n' ||
  '    or exists(select 1 from public.bf_care_breeding where card_id=c.id) then' || E'\n' ||
  '   raise exception ''Care Den cards cannot be traded'';end if;' || E'\n' ||
  '  select count(*)::integer into grade_escrow_count from public.bf_card_grades' || E'\n' ||
  '   where card_id=c.id and owner_id=uid and trade_escrow_id is not null;' || E'\n' ||
  '  if c.copies-grade_escrow_count<=1 then raise exception ''Keep at least one copy of every card in your collection'';end if;' || E'\n' ||
  '  insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity,snapshot)' || E'\n' ||
  '   values(p_listing,p_offer,uid,''graded_card'',grade_copy.id::text,1,' ||
  'to_jsonb(c)||jsonb_build_object(''grade_copy_id'',grade_copy.id,''grade'',grade_copy.grade,''grade_created_at'',grade_copy.created_at))' || E'\n' ||
  '   returning id into grade_escrow_id;' || E'\n' ||
  '  update public.bf_card_grades set trade_escrow_id=grade_escrow_id' || E'\n' ||
  '   where id=grade_copy.id and owner_id=uid and trade_escrow_id is null;' || E'\n' ||
  '  if not found then raise exception ''This graded card is already in a trade'';end if;' || E'\n' ||
  '  graded_cards_out:=graded_cards_out||jsonb_build_array(jsonb_build_object(''id'',grade_copy.id,''card_id'',c.id,' ||
  '''name'',coalesce(nullif(c.shared_name,''''),c.name),''grade'',grade_copy.grade,''quantity'',1,' ||
  '''category'',c.category,''rarity'',c.rarity,''element'',c.element,''power'',c.power));' || E'\n' ||
  ' end loop;' || E'\n' ||
  original;
  if position(original in definition)=0 then raise exception 'Card grading migration: trade item loop boundary changed'; end if;
  definition:=replace(definition,original,replacement);

  original:='''cards'',cards_out,''variants'',variants_out';
  replacement:='''cards'',cards_out,''graded_cards'',graded_cards_out,''variants'',variants_out';
  if position(original in definition)=0 then raise exception 'Card grading migration: trade bundle return changed'; end if;
  definition:=replace(definition,original,replacement);
  execute definition;
end
$migration$;

do $migration$
declare
  definition text;
  original text;
  replacement text;
begin
  definition:=pg_get_functiondef('public.bf_trade_settle(uuid,uuid,boolean,uuid)'::regprocedure);
  original:='declare listing public.bf_trade_listings;offer public.bf_trade_offers;e public.bf_trade_escrow;' || E'\n' ||
  ' dest uuid;wkey text;snap jsonb;existing public.cards;newcard public.cards;v_id uuid;target_card uuid;xp_suppressed text;';
  replacement:='declare listing public.bf_trade_listings;offer public.bf_trade_offers;e public.bf_trade_escrow;' || E'\n' ||
  ' grade_copy public.bf_card_grades;source_card public.cards;' || E'\n' ||
  ' dest uuid;wkey text;snap jsonb;existing public.cards;newcard public.cards;v_id uuid;target_card uuid;xp_suppressed text;';
  if position(original in definition)=0 then raise exception 'Card grading migration: settlement declaration changed'; end if;
  definition:=replace(definition,original,replacement);

  original:='  elsif e.asset_type=''variant'' then';
  replacement:=
  '  elsif e.asset_type=''graded_card'' then' || E'\n' ||
  '   select * into grade_copy from public.bf_card_grades' || E'\n' ||
  '    where id=e.asset_id::uuid and owner_id=e.owner_id and trade_escrow_id=e.id for update;' || E'\n' ||
  '   if grade_copy.id is null then raise exception ''A graded card held in escrow is missing'';end if;' || E'\n' ||
  '   if not p_accept or dest=e.owner_id then' || E'\n' ||
  '    update public.bf_card_grades set trade_escrow_id=null where id=grade_copy.id and trade_escrow_id=e.id;' || E'\n' ||
  '   else' || E'\n' ||
  '    select * into source_card from public.cards where id=grade_copy.card_id and owner_id=e.owner_id for update;' || E'\n' ||
  '    if source_card.id is null or source_card.copies<=1 then raise exception ''Keep one copy in your collection before trading a graded card'';end if;' || E'\n' ||
  '    existing:=null;' || E'\n' ||
  '    if source_card.source_catalog_id is not null then' || E'\n' ||
  '     select * into existing from public.cards where owner_id=dest and source_catalog_id=source_card.source_catalog_id' || E'\n' ||
  '      and is_golden=source_card.is_golden and is_monochrome=source_card.is_monochrome for update;' || E'\n' ||
  '    elsif source_card.discovery_identity is not null then' || E'\n' ||
  '     select * into existing from public.cards where owner_id=dest and discovery_identity=source_card.discovery_identity' || E'\n' ||
  '      and category=source_card.category and is_golden=source_card.is_golden and is_monochrome=source_card.is_monochrome for update;' || E'\n' ||
  '    end if;' || E'\n' ||
  '    if existing.id is not null then' || E'\n' ||
  '     if existing.copies+1>99 then raise exception ''Recipient card copy limit would be exceeded'';end if;' || E'\n' ||
  '     update public.cards set copies=copies+1 where id=existing.id;' || E'\n' ||
  '     target_card:=existing.id;' || E'\n' ||
  '    else' || E'\n' ||
  '     insert into public.cards(owner_id,name,image_path,element,power,category,description,recipe,copies,crop_x,crop_y,' || E'\n' ||
  '      secondary_element,rarity,source_catalog_id,species,art_seed,discovery_identity,shared_name,shared_image_path,' || E'\n' ||
  '      fusion_duplicate_confirmed,tertiary_element,is_golden,is_monochrome)' || E'\n' ||
  '     values(dest,source_card.name,source_card.image_path,source_card.element,source_card.power,source_card.category,' || E'\n' ||
  '      source_card.description,source_card.recipe,1,source_card.crop_x,source_card.crop_y,source_card.secondary_element,' || E'\n' ||
  '      source_card.rarity,source_card.source_catalog_id,source_card.species,source_card.art_seed,source_card.discovery_identity,' || E'\n' ||
  '      source_card.shared_name,source_card.shared_image_path,source_card.fusion_duplicate_confirmed,source_card.tertiary_element,' || E'\n' ||
  '      source_card.is_golden,source_card.is_monochrome) returning id into target_card;' || E'\n' ||
  '    end if;' || E'\n' ||
  '    update public.bf_card_grades set owner_id=dest,card_id=target_card,trade_escrow_id=null' || E'\n' ||
  '     where id=grade_copy.id and owner_id=e.owner_id and trade_escrow_id=e.id;' || E'\n' ||
  '    if not found then raise exception ''The graded card ownership could not be transferred'';end if;' || E'\n' ||
  '    update public.cards set copies=copies-1 where id=source_card.id and owner_id=e.owner_id;' || E'\n' ||
  '    if not found then raise exception ''The original graded card copy could not be transferred'';end if;' || E'\n' ||
  '   end if;' || E'\n' ||
  original;
  if position(original in definition)=0 then raise exception 'Card grading migration: settlement item branch changed'; end if;
  definition:=replace(definition,original,replacement);
  execute definition;
end
$migration$;

do $migration$
declare
  definition text;
  original text;
  replacement text;
begin
  definition:=pg_get_functiondef('public.bf_trade_delivery_gifts(uuid,uuid,uuid)'::regprocedure);
  original:='    elsif e.asset_type=''variant'' then';
  replacement:=
  '    elsif e.asset_type=''graded_card'' then' || E'\n' ||
  '      gift:=jsonb_build_object(''kind'',''card'',''key'',nullif(e.snapshot->>''source_catalog_id'',''''),' ||
  '''quantity'',1,''name'',coalesce(nullif(e.snapshot->>''shared_name'',''''),nullif(e.snapshot->>''name'',''Card''))||' ||
  ''' · BFA Grade ''||(e.snapshot->>''grade'')||''/10'',''grade'',(e.snapshot->>''grade'')::integer,' ||
  '''finish'',case when coalesce((e.snapshot->>''is_golden'')::boolean,false) then ''golden''' ||
  ' when coalesce((e.snapshot->>''is_monochrome'')::boolean,false) then ''monochrome'' else ''standard'' end);' || E'\n' ||
  '      gifts:=gifts||jsonb_build_array(gift);' || E'\n' ||
  original;
  if position(original in definition)=0 then raise exception 'Card grading migration: trade delivery item branch changed'; end if;
  definition:=replace(definition,original,replacement);
  execute definition;
end
$migration$;

do $migration$
declare
  definition text;
  original text;
  replacement text;
begin
  definition:=pg_get_functiondef('public.bf_fusion_create(text,text,text,integer,uuid[],text,boolean)'::regprocedure);
  if definition !~ 'if parent\.copies<2 then raise exception' then
    raise exception 'Card grading migration: Fusion ingredient copy check changed';
  end if;
  definition:=regexp_replace(definition,
    'if parent\.copies<2 then raise exception ''[^'']+'';end if;',
    'if parent.copies-(select count(*)::integer from public.bf_card_grades grade_copy where grade_copy.card_id=parent.id and grade_copy.owner_id=uid)<2 then raise exception ''Each ingredient needs two ungraded copies; graded cards cannot be fused'';end if;',
    'g');
  execute definition;

  definition:=pg_get_functiondef('public.bf_fusion_recipe_check(uuid[])'::regprocedure);
  original:='owner_id=auth.uid() and copies>0';
  replacement:='owner_id=auth.uid() and copies-(select count(*)::integer from public.bf_card_grades grade_copy where grade_copy.card_id=public.cards.id and grade_copy.owner_id=auth.uid())>=2';
  if position(original in definition)=0 then raise exception 'Card grading migration: Fusion recipe-check eligibility changed'; end if;
  definition:=replace(definition,original,replacement);
  execute definition;
end
$migration$;
