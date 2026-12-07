begin;

-- Golden is a finish, independent of the card's actual rarity and Power.
alter table public.cards
  add column if not exists is_golden boolean not null default false;

alter table public.cards drop constraint if exists cards_copies_check;
alter table public.cards
  add constraint cards_copies_check check (copies between 0 and 99);

-- A catalog card may have a regular stack and a Golden stack for the same
-- owner. Zero-copy regular rows are retained as identity anchors for rewards.
drop index if exists public.bf_owned_catalog_animal;
create unique index bf_owned_catalog_animal
  on public.cards(owner_id,source_catalog_id,is_golden)
  where source_catalog_id is not null;

create or replace function public.bf_store_card_finish_copies(p_card public.cards,p_copies integer,p_is_golden boolean)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare target_id uuid;
begin
  if p_copies<=0 then return; end if;
  if p_card.source_catalog_id is not null then
    insert into public.cards
    select (jsonb_populate_record(
      null::public.cards,
      to_jsonb(p_card)||jsonb_build_object(
        'id',gen_random_uuid(),'is_golden',p_is_golden,'copies',p_copies
      )
    )).*
    on conflict(owner_id,source_catalog_id,is_golden) where source_catalog_id is not null
    do update set copies=least(99,public.cards.copies+excluded.copies);
    return;
  end if;

  select c.id into target_id
  from public.cards c
  where c.owner_id=p_card.owner_id
    and c.is_golden=p_is_golden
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
        'id',gen_random_uuid(),'is_golden',p_is_golden,'copies',p_copies
      )
    )).*;
  end if;
end
$$;

create or replace function public.bf_apply_golden_card_pull()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  added integer;
  golden integer:=0;
  i integer;
  previous_internal text:=coalesce(current_setting('bf.golden_roll_internal',true),'off');
begin
  if current_setting('bf.golden_roll_internal',true)='on'
    or current_setting('bf.golden_roll_suppressed',true)='on' then
    return new;
  end if;
  if tg_op='INSERT' then
    if new.is_golden then return new; end if;
    added:=new.copies;
  else
    added:=new.copies-old.copies;
    if added<=0 then return new; end if;
  end if;

  for i in 1..added loop
    if public.bf_random_int(10000)<100 then golden:=golden+1; end if;
  end loop;
  if golden=0 and (tg_op='INSERT' or not new.is_golden) then return new; end if;

  perform set_config('bf.golden_roll_internal','on',true);
  if tg_op='INSERT' then
    update public.cards set copies=new.copies-golden where id=new.id;
  elsif new.is_golden then
    -- Some older reward routines find a card by catalog identity alone. If
    -- they add a pulled copy to the Golden stack, reroll that copy normally.
    update public.cards set copies=old.copies where id=new.id;
    perform public.bf_store_card_finish_copies(new,added-golden,false);
  else
    update public.cards set copies=old.copies+(added-golden) where id=new.id;
  end if;
  perform public.bf_store_card_finish_copies(new,golden,true);
  perform set_config('bf.golden_roll_internal',previous_internal,true);
  return new;
end
$$;

drop trigger if exists bf_golden_card_pull_insert on public.cards;
create trigger bf_golden_card_pull_insert
after insert on public.cards
for each row execute function public.bf_apply_golden_card_pull();

drop trigger if exists bf_golden_card_pull_copies on public.cards;
create trigger bf_golden_card_pull_copies
after update of copies on public.cards
for each row execute function public.bf_apply_golden_card_pull();

revoke all on function public.bf_store_card_finish_copies(public.cards,integer,boolean) from public,anon,authenticated;
revoke all on function public.bf_apply_golden_card_pull() from public,anon,authenticated;

-- Transfers preserve the finish that was escrowed; trading is not a new pull.
do $golden_trade_transfer$
declare
  definition text:=pg_get_functiondef('public.bf_trade_settle(uuid,uuid,boolean,uuid)'::regprocedure);
  old_catalog text:=$old$select * into existing from public.cards where owner_id=dest and source_catalog_id=(snap->>'source_catalog_id')::uuid for update;$old$;
  new_catalog text:=$new$select * into existing from public.cards where owner_id=dest and source_catalog_id=(snap->>'source_catalog_id')::uuid
      and is_golden=coalesce((snap->>'is_golden')::boolean,false) for update;$new$;
  old_insert_columns text:='fusion_duplicate_confirmed,tertiary_element)';
  new_insert_columns text:='fusion_duplicate_confirmed,tertiary_element,is_golden)';
begin
  if position('bf.golden_roll_suppressed' in definition)=0 then
    if position(E'begin\n' in definition)=0 then
      raise exception 'Could not locate trade settlement body for Golden transfer guard';
    end if;
    definition:=substring(definition from 1 for position(E'begin\n' in definition)+length(E'begin\n')-1)
      ||E' perform set_config(''bf.golden_roll_suppressed'',''on'',true);\n'
      ||substring(definition from position(E'begin\n' in definition)+length(E'begin\n'));
  end if;
  if position(old_catalog in definition)>0 then definition:=replace(definition,old_catalog,new_catalog);
  elsif position(new_catalog in definition)=0 then raise exception 'Trade catalog-card transfer query changed'; end if;
  definition:=regexp_replace(
    definition,
    'and category=snap->>''category''[[:space:]]+for update',
    'and category=snap->>''category'' and is_golden=coalesce((snap->>''is_golden'')::boolean,false) for update'
  );
  if position('is_golden=coalesce((snap->>''is_golden'')::boolean,false) for update' in definition)=0 then
    raise exception 'Trade discovery-card transfer query changed';
  end if;
  if position(old_insert_columns in definition)>0 then definition:=replace(definition,old_insert_columns,new_insert_columns);
  elsif position(new_insert_columns in definition)=0 then raise exception 'Trade card snapshot insert columns changed'; end if;
  if position('snap->>''tertiary_element'') returning * into newcard;' in definition)>0 then
    definition:=replace(
      definition,
      'snap->>''tertiary_element'') returning * into newcard;',
      'snap->>''tertiary_element'',coalesce((snap->>''is_golden'')::boolean,false)) returning * into newcard;'
    );
  elsif position('snap->>''tertiary_element'',coalesce((snap->>''is_golden'')::boolean,false))' in definition)=0 then
    raise exception 'Trade card snapshot insert values changed';
  end if;
  execute definition;
end
$golden_trade_transfer$;

-- Gold cards can be bred for coins without being consumed. The reward formula
-- guarantees each 10-food milestone; between milestones the next tier chance
-- rises by 10 percentage points per additional food.
create or replace function public.bf_golden_breed_coin_payout(p_food integer,p_roll integer)
returns integer
language plpgsql
immutable
set search_path=public,pg_temp
as $$
declare base_tier integer;next_tier_chance integer;
begin
  if p_food not between 1 and 100 then raise exception 'Golden breeding food must be between 1 and 100'; end if;
  if p_roll not between 0 and 99 then raise exception 'Golden breeding roll must be between 0 and 99'; end if;
  base_tier:=greatest(1,p_food/10);
  next_tier_chance:=case when p_food>10 and p_food%10<>0 then (p_food%10)*10 else 0 end;
  return (base_tier+case when p_roll<next_tier_chance then 1 else 0 end)*1000;
end
$$;
revoke all on function public.bf_golden_breed_coin_payout(integer,integer) from public,anon,authenticated;

alter table public.bf_care_breeding
  add column if not exists is_golden boolean not null default false;
alter table public.bf_care_breeding
  drop constraint if exists bf_care_breeding_food_required_check;
alter table public.bf_care_breeding
  add constraint bf_care_breeding_food_required_check
  check(food_required between 1 and 500);

alter function public.bf_care_state() rename to bf_care_state_before_golden;
alter function public.bf_care_action(text,jsonb) rename to bf_care_action_before_golden;

create or replace function public.bf_care_state()
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare state_value jsonb;golden_value jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to use the Care Den'; end if;
  state_value:=public.bf_care_state_before_golden();
  select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at desc,c.id),'[]'::jsonb)
    into golden_value
  from public.cards c
  where c.owner_id=auth.uid() and c.is_golden and c.copies>0;
  return state_value||jsonb_build_object('golden_cards',golden_value);
end
$$;

create or replace function public.bf_care_golden_breed_action(p_action text,p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  uid uuid:=auth.uid();
  req uuid:=nullif(p_payload->>'request_id','')::uuid;
  breeding public.bf_care_breeding;
  card_row public.cards;
  prior_event jsonb;
  event_value jsonb;
  food_amount integer;
  coin_amount integer;
  stamp timestamptz;
begin
  if uid is null then raise exception 'Sign in to use Golden breeding'; end if;
  if p_action not in ('prepare_golden_breed','start_golden_breed','claim_golden_breed') then
    raise exception 'Unknown Golden breeding action';
  end if;
  if req is null then raise exception 'Request identity required'; end if;

  -- Follow the same account/wallet/task order as other Care Den actions.
  perform 1 from public.profiles where id=uid for update;
  perform public.bf_care_tick();
  select r.event into prior_event from public.bf_care_receipts r
   where r.user_id=uid and r.request_id=req;
  if found then return jsonb_build_object('state',public.bf_care_state(),'event',prior_event); end if;
  select * into breeding from public.bf_care_breeding where user_id=uid for update;

  if p_action='prepare_golden_breed' then
    if breeding.id is not null then raise exception 'Finish the current breeding task first'; end if;
    if coalesce(p_payload->>'food_required','')!~'^[0-9]{1,3}$' then
      raise exception 'Choose 1 to 100 food for Golden breeding';
    end if;
    food_amount:=(p_payload->>'food_required')::integer;
    if food_amount not between 1 and 100 then raise exception 'Choose 1 to 100 food for Golden breeding'; end if;
    select * into card_row from public.cards
     where id=nullif(p_payload->>'card_id','')::uuid
       and owner_id=uid and copies>0 and is_golden
     for update;
    if card_row.id is null then raise exception 'Choose a Golden card you own'; end if;
    insert into public.bf_care_breeding(user_id,card_id,card_name,food_required,is_golden)
    values(uid,card_row.id,coalesce(card_row.shared_name,card_row.name),food_amount,true)
    returning * into breeding;
    event_value:=jsonb_build_object(
      'kind','golden_breeding_prepared',
      'message','Golden breeding is prepared. Your card stays in your collection; no food has been spent.',
      'food_required',food_amount,'card_id',card_row.id
    );
  else
    if breeding.id is null or not breeding.is_golden
      or breeding.id::text<>coalesce(p_payload->>'task_id','') then
      raise exception 'This Golden breeding task is no longer active';
    end if;
    select * into card_row from public.cards
     where id=breeding.card_id and owner_id=uid and copies>0 and is_golden
     for update;
    if card_row.id is null then raise exception 'The Golden card must remain in your collection'; end if;

    if p_action='start_golden_breed' then
      if breeding.started_at is not null then raise exception 'Golden breeding is already underway'; end if;
      update public.bf_care_wallets set food=food-breeding.food_required
       where user_id=uid and food>=breeding.food_required;
      if not found then raise exception 'You need % food to start Golden breeding',breeding.food_required; end if;
      stamp:=clock_timestamp();
      update public.bf_care_breeding set started_at=stamp,ends_at=stamp+interval '6 hours'
       where user_id=uid;
      event_value:=jsonb_build_object(
        'kind','golden_breeding_started','food',-breeding.food_required,
        'message',breeding.card_name||' is breeding for coins. The card stays in your collection and may be bred again.'
      );
    else
      if breeding.ends_at is null or clock_timestamp()<breeding.ends_at then
        raise exception 'Golden breeding needs six hours after feeding';
      end if;
      coin_amount:=public.bf_golden_breed_coin_payout(breeding.food_required,public.bf_random_int(100));
      perform public.bf_credit_coins(
        uid,'care:golden-breed:'||breeding.id::text,'care',coin_amount,
        jsonb_build_object('card_id',card_row.id,'food',breeding.food_required,'is_golden',true)
      );
      delete from public.bf_care_breeding where user_id=uid;
      event_value:=jsonb_build_object(
        'kind','golden_breeding','message','Golden breeding complete: '||breeding.card_name||' earned '||coin_amount||' coins.',
        'coins',coin_amount,'food_rolls',breeding.food_required,'card',to_jsonb(card_row),'card_retained',true
      );
    end if;
  end if;

  insert into public.bf_care_receipts(user_id,request_id,event)
  values(uid,req,event_value);
  return jsonb_build_object('state',public.bf_care_state(),'event',event_value);
end
$$;

create or replace function public.bf_care_action(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
begin
  if p_action in ('prepare_golden_breed','start_golden_breed','claim_golden_breed') then
    return public.bf_care_golden_breed_action(p_action,p_payload);
  end if;
  return public.bf_care_action_before_golden(p_action,p_payload);
end
$$;

revoke all on function public.bf_care_state_before_golden(),public.bf_care_state(),
  public.bf_care_action_before_golden(text,jsonb),public.bf_care_action(text,jsonb),
  public.bf_care_golden_breed_action(text,jsonb)
from public,anon,authenticated;
grant execute on function public.bf_care_state(),public.bf_care_action(text,jsonb) to authenticated;

notify pgrst,'reload schema';
commit;
