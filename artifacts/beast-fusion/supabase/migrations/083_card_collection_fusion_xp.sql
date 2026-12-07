begin;

create table if not exists public.bf_card_xp_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  card_id uuid references public.cards(id) on delete set null,
  event_kind text not null check (event_kind in ('collection','fusion_lab')),
  copies_awarded integer not null check (copies_awarded > 0),
  xp_awarded integer not null check (xp_awarded > 0),
  first_copy boolean not null,
  created_at timestamptz not null default clock_timestamp()
);
alter table public.bf_card_xp_events enable row level security;
revoke all on public.bf_card_xp_events from public,anon,authenticated;

create or replace function public.bf_award_card_collection_xp() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  recipient uuid;
  copies_added integer:=0;
  first_copy boolean:=false;
  identity_key text;
  existing boolean:=false;
  override_xp integer;
  award integer;
  before_total integer;
  after_level integer;
  kind text:='collection';
begin
  if coalesce(current_setting('bf.card_xp_suppressed',true),'')='true' then return new;end if;

  recipient:=new.owner_id;
  if recipient is null then return new;end if;
  if tg_op='INSERT' then
    copies_added:=greatest(coalesce(new.copies,0),0);
  elsif new.owner_id is distinct from old.owner_id then
    copies_added:=greatest(coalesce(new.copies,0),0);
  elsif new.copies>old.copies then
    copies_added:=new.copies-old.copies;
  else
    return new;
  end if;
  if copies_added<=0 then return new;end if;

  identity_key:=coalesce(new.discovery_identity,
    case when new.source_catalog_id is not null then 'animal:'||new.source_catalog_id::text end,
    'card:'||new.id::text);
  if tg_op='UPDATE' and new.owner_id is not distinct from old.owner_id and old.copies>0 then
    first_copy:=false;
  else
    select exists(
      select 1 from public.cards c
      where c.owner_id=recipient and c.id<>new.id and c.copies>0
        and (c.discovery_identity=identity_key
          or (new.source_catalog_id is not null and c.source_catalog_id=new.source_catalog_id))
    ) into existing;
    first_copy:=not existing;
  end if;
  award:=copies_added*5+case when first_copy then 20 else 0 end;

  if tg_op='INSERT' and new.category='Fusion'
    and coalesce(current_setting('bf.card_xp_override_user',true),'')=recipient::text
    and coalesce(current_setting('bf.card_xp_override',true),'')~'^[0-9]{1,6}$' then
    override_xp:=current_setting('bf.card_xp_override',true)::integer;
    if override_xp>0 then
      award:=override_xp;
      kind:='fusion_lab';
    end if;
  end if;

  update public.profiles
    set total_xp=total_xp+award,
        level=public.level_for_xp(total_xp+award)
    where id=recipient
    returning total_xp,level into before_total,after_level;
  if not found then raise exception 'Card XP recipient profile is unavailable';end if;
  insert into public.bf_card_xp_events(user_id,card_id,event_kind,copies_awarded,xp_awarded,first_copy)
    values(recipient,new.id,kind,copies_added,award,first_copy);
  return new;
end $$;

drop trigger if exists zz_bf_card_collection_xp on public.cards;
create trigger zz_bf_card_collection_xp
  after insert or update of copies,owner_id on public.cards
  for each row execute function public.bf_award_card_collection_xp();
revoke all on function public.bf_award_card_collection_xp() from public,anon,authenticated;

-- The first account cards are a starting loadout, not a collectible reward.
create or replace function public.seed_starter_cards(p_owner_id uuid) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare previous text:=coalesce(current_setting('bf.card_xp_suppressed',true),'');
begin
  perform set_config('bf.card_xp_suppressed','true',true);
  insert into public.cards(owner_id,name,element,power,category,description,discovery_identity)
  select p_owner_id,s.name,s.element,s.power,'Animal',s.description,s.identity
    from public.bf_starter_species s
    where not exists(select 1 from public.cards where owner_id=p_owner_id);
  perform set_config('bf.card_xp_suppressed',previous,true);
end $$;

-- Cards returned from escrow were already owned before the offer and must not
-- count as a new acquisition. Accepted transfers still earn collection XP.
do $$
declare d text;
begin
  d:=pg_get_functiondef('public.bf_trade_settle(uuid,uuid,boolean,uuid)'::regprocedure);
  if position('xp_suppressed text' in d)=0 then
    if position('target_card uuid;' in d)=0 then raise exception 'Unexpected bf_trade_settle declaration';end if;
    d:=replace(d,'target_card uuid;','target_card uuid;xp_suppressed text;');
  end if;
  if position('bf.card_xp_suppressed' in d)=0 then
    if position('if not p_accept or dest=e.owner_id then' in d)=0 then raise exception 'Unexpected bf_trade_settle card-return branch';end if;
    d:=replace(d,
      'if not p_accept or dest=e.owner_id then',
      'if not p_accept or dest=e.owner_id then '||
      'xp_suppressed:=coalesce(current_setting(''bf.card_xp_suppressed'',true),''''); '||
      'perform set_config(''bf.card_xp_suppressed'',''true'',true);');
    d:=replace(d,
      'if not found then raise exception ''A card held in escrow is missing'';end if;',
      'if not found then raise exception ''A card held in escrow is missing'';end if; '||
      'perform set_config(''bf.card_xp_suppressed'',xp_suppressed,true);');
  end if;
  execute d;
end $$;

create or replace function public.bf_fusion_create(
  p_name text,
  p_element text,
  p_secondary_element text,
  p_power integer,
  p_parent_cards uuid[],
  p_image_path text,
  p_confirmed_duplicate boolean
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  parent public.cards;
  parents jsonb;
  recipe jsonb;
  recipe_identity text;
  parent_names text;
  ingredient_count integer;
  mythical_count integer;
  elements text[];
  xp integer;
  card public.cards;
  prior_override text:=coalesce(current_setting('bf.card_xp_override',true),'');
  prior_user text:=coalesce(current_setting('bf.card_xp_override_user',true),'');
begin
  if uid is null then raise exception 'Sign in to create a fusion';end if;
  if p_parent_cards is null or cardinality(p_parent_cards) not between 2 and 3
    or cardinality(p_parent_cards)<>(select count(distinct u.id) from unnest(p_parent_cards) as u(id)) then
    raise exception 'Choose two or three different owned ingredients';
  end if;
  if trim(coalesce(p_name,''))='' or length(trim(p_name))>80 then raise exception 'Creature name must be 1–80 characters';end if;
  if p_element is null or p_element not in('Air','Water','Earth')
    or (p_secondary_element is not null and p_secondary_element not in('Air','Water','Earth')) then
    raise exception 'Choose valid fusion elements';
  end if;
  if p_secondary_element=p_element then p_secondary_element:=null;end if;
  if p_power is null or p_power not between 0 and 10 then raise exception 'Power must be an integer from 0 to 10';end if;
  if p_image_path is not null then
    if p_image_path not like (uid::text||'/fusions/%')
      or not exists(select 1 from storage.objects where bucket_id='card-art' and name=p_image_path) then
      raise exception 'Fusion artwork must be uploaded to your own card-art folder first';
    end if;
  end if;

  for parent in
    select * from public.cards where id=any(p_parent_cards) and owner_id=uid order by id for update
  loop
    if parent.copies<2 then raise exception 'Each ingredient needs a spare copy; your last copy is protected';end if;
  end loop;
  select count(*),count(*) filter(where rarity='mythical'),array_agg(distinct element order by element)
    into ingredient_count,mythical_count,elements
    from public.cards where id=any(p_parent_cards) and owner_id=uid and category in('Animal','Fusion');
  if ingredient_count<>cardinality(p_parent_cards) then raise exception 'Every ingredient must be an Animal or Fusion you own';end if;

  parents:=to_jsonb(p_parent_cards);
  recipe:=jsonb_build_object('parents',parents,'special',cardinality(p_parent_cards)=3);
  recipe_identity:=public.bf_recipe_identity(recipe);
  perform pg_advisory_xact_lock(hashtextextended('fusion-recipe:'||recipe_identity,0));
  if not p_confirmed_duplicate and exists(select 1 from public.bf_discoveries d where d.kind='fusion' and d.identity=recipe_identity) then
    raise exception using errcode='P0001',message='FUSION_ALREADY_CREATED: This recipe already exists. Confirm before spending a Fusion Cell.';
  end if;

  if cardinality(p_parent_cards)=3 and mythical_count=3 and cardinality(elements)=3 then
    xp:=500;
  elsif exists(select 1 from public.bf_discoveries d where d.kind='fusion' and d.identity=recipe_identity) then
    xp:=25;
  elsif cardinality(p_parent_cards)=2 then
    xp:=80;
  else
    xp:=200;
  end if;

  select string_agg(c.name,', ' order by array_position(p_parent_cards,c.id))
    into parent_names from public.cards c where c.id=any(p_parent_cards) and c.owner_id=uid;
  perform set_config('bf.card_xp_override',xp::text,true);
  perform set_config('bf.card_xp_override_user',uid::text,true);
  insert into public.cards(owner_id,name,image_path,element,secondary_element,power,category,description,recipe,
    fusion_duplicate_confirmed,crop_x,crop_y)
  values(uid,trim(p_name),p_image_path,p_element,p_secondary_element,p_power,'Fusion',
    'A new form from '||parent_names||'.',recipe,p_confirmed_duplicate,50,50)
  returning * into card;
  perform set_config('bf.card_xp_override',prior_override,true);
  perform set_config('bf.card_xp_override_user',prior_user,true);
  return jsonb_build_object('card',to_jsonb(card),'account_xp',xp);
end $$;

revoke all on function public.bf_fusion_create(text,text,text,integer,uuid[],text,boolean) from public,anon;
grant execute on function public.bf_fusion_create(text,text,text,integer,uuid[],text,boolean) to authenticated;

-- Remove the former direct card-create/stat-edit path while retaining the art
-- editor's owner-only image and crop updates.
revoke insert,update on public.cards from anon,authenticated;
do $$
declare all_columns text;mutable_columns text;
begin
  select string_agg(format('%I',column_name),',') into all_columns
    from information_schema.columns where table_schema='public' and table_name='cards';
  select string_agg(format('%I',column_name),',') into mutable_columns
    from information_schema.columns where table_schema='public' and table_name='cards'
      and column_name not in('image_path','crop_x','crop_y');
  execute format('revoke insert (%s) on public.cards from anon,authenticated',all_columns);
  execute format('revoke update (%s) on public.cards from anon,authenticated',mutable_columns);
end $$;
grant update(image_path,crop_x,crop_y) on public.cards to authenticated;

notify pgrst,'reload schema';
commit;
