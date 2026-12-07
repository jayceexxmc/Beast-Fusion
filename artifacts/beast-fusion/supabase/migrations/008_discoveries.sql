-- First successful discoveries are server-owned, append-only and recipe based.
begin;
alter table public.cards add column discovery_identity text;
alter table public.cards add column shared_name text;
alter table public.cards add column shared_image_path text;

create table public.bf_starter_species (
  identity text primary key, name text not null, element text not null,
  power integer not null, description text not null
);
insert into public.bf_starter_species values
('starter:Breeze Hare','Breeze Hare','Air',4,'A quick-footed hare that rides the high currents.'),
('starter:Cloud Kestrel','Cloud Kestrel','Air',7,'A sharp-eyed hunter that circles above the canopy.'),
('starter:Mistral Fox','Mistral Fox','Air',6,'A clever fox whose tail stirs a clean wind.'),
('starter:Gale Owl','Gale Owl','Air',8,'A night flyer that listens for distant storms.'),
('starter:Tide Otter','Tide Otter','Water',5,'A curious otter, at home in every river bend.'),
('starter:Reef Turtle','Reef Turtle','Water',3,'An old traveler with a shell patterned by the sea.'),
('starter:Moon Heron','Moon Heron','Water',7,'A patient fisher that hunts beneath moonlit waves.'),
('starter:Pearl Seal','Pearl Seal','Water',4,'A playful seal that dives through foaming surf.'),
('starter:Moss Bear','Moss Bear','Earth',0,'A gentle giant that guards the oldest groves.'),
('starter:Cinder Lynx','Cinder Lynx','Earth',8,'A quiet lynx with ember-bright eyes.'),
('starter:Quartz Ram','Quartz Ram','Earth',6,'A sure-footed climber with crystal horns.'),
('starter:Thorn Badger','Thorn Badger','Earth',5,'A stubborn burrower who stands its ground.');
create table public.bf_shared_defaults (
  identity text primary key, name text check(length(name) between 1 and 80),
  image_path text, updated_at timestamptz not null default now()
);
create table public.bf_discoveries (
  id uuid primary key default gen_random_uuid(), kind text not null check(kind in('fusion','mythical')),
  identity text not null, animal_id uuid references public.bf_animal_catalog(id),
  name text not null, element text not null, secondary_element text, power integer not null check(power between 0 and 10),
  rarity text not null, species text, art_seed integer, recipe jsonb,
  founder_id uuid references auth.users(id) on delete set null,
  founder_username text not null, discovered_at timestamptz not null,
  unique(kind,identity)
);
create index bf_discoveries_animal on public.bf_discoveries(animal_id);
create index bf_cards_discovery_identity on public.cards(discovery_identity);
alter table public.bf_starter_species enable row level security;
alter table public.bf_shared_defaults enable row level security;
alter table public.bf_discoveries enable row level security;
revoke all on public.bf_starter_species,public.bf_shared_defaults,public.bf_discoveries from public,anon,authenticated;

create function public.bf_recipe_identity(p_recipe jsonb)
returns text language sql stable security definer set search_path=public,pg_temp as $$
  select 'fusion:'||public.bf_hash_token(jsonb_agg(
    coalesce(c.discovery_identity,'unknown:'||public.bf_hash_token(x.id::text)) order by
    coalesce(c.discovery_identity,'unknown:'||public.bf_hash_token(x.id::text)))::text)
  from (select value::uuid id from jsonb_array_elements_text(p_recipe->'parents')) x
  left join public.cards c on c.id=x.id
$$;

-- Stable species identities: order, custom names, Power and art never enter a recipe key.
update public.cards c set discovery_identity='animal:'||source_catalog_id::text
  where category='Animal' and source_catalog_id is not null;
update public.cards c set discovery_identity=s.identity
  from public.bf_starter_species s where c.category='Animal' and c.discovery_identity is null
    and (c.description=s.description or
      (c.name=s.name and c.created_at<=(select created_at+interval '1 second' from public.profiles where id=c.owner_id)));
update public.cards set discovery_identity='custom:'||public.bf_hash_token(id::text)
  where category='Animal' and discovery_identity is null;
do $$ declare n integer; begin
  -- Resolve older fusions from their retained parent records, including nested recipes.
  loop
    update public.cards c set discovery_identity=public.bf_recipe_identity(c.recipe)
      where c.category='Fusion' and c.discovery_identity is null
        and not exists(select 1 from jsonb_array_elements_text(c.recipe->'parents') x
          join public.cards p on p.id=x.value::uuid where p.discovery_identity is null);
    get diagnostics n=row_count;
    exit when n=0;
  end loop;
end $$;
update public.cards set discovery_identity='fusion:'||public.bf_hash_token(id::text)
  where discovery_identity is null;

create or replace function public.seed_starter_cards(p_owner_id uuid)
returns void language sql security definer set search_path=public,pg_temp as $$
  insert into public.cards(owner_id,name,element,power,category,description,discovery_identity)
  select p_owner_id,s.name,s.element,s.power,'Animal',s.description,s.identity
    from public.bf_starter_species s
    where not exists(select 1 from public.cards where owner_id=p_owner_id)
$$;

create function public.bf_card_identity()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare defaults public.bf_shared_defaults;
begin
  if new.category='Fusion' then
    if exists(select 1 from jsonb_array_elements_text(new.recipe->'parents') x where x.value=new.id::text) then
      raise exception 'A fusion cannot use itself as an ingredient';
    end if;
    new.discovery_identity:=public.bf_recipe_identity(new.recipe);
  elsif new.source_catalog_id is not null then
    new.discovery_identity:='animal:'||new.source_catalog_id::text;
  elsif new.discovery_identity is null then
    new.discovery_identity:='custom:'||public.bf_hash_token(new.id::text);
  end if;
  select * into defaults from public.bf_shared_defaults where identity=new.discovery_identity;
  new.shared_name:=defaults.name; new.shared_image_path:=defaults.image_path;
  return new;
end $$;
-- Alphabetical ordering places this after the existing bf_fusion_traits validation.
create trigger bf_identity_traits before insert or update of recipe on public.cards
  for each row execute function public.bf_card_identity();

create function public.bf_record_discovery(p_card public.cards,p_at timestamptz)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare username text; safe_recipe jsonb; kind text;
begin
  select p.username into username from public.profiles p where p.id=p_card.owner_id;
  if username is null then return; end if;
  if p_card.category='Fusion' then
    select jsonb_build_object('ingredients',jsonb_agg(jsonb_build_object(
      'identity',coalesce(c.discovery_identity,'unknown:'||public.bf_hash_token(x.value::text)),
      'name',coalesce(s.name,a.name,c.name,'Historical ingredient')) order by x.value))
      into safe_recipe from jsonb_array_elements_text(p_card.recipe->'parents') x
      left join public.cards c on c.id=x.value::uuid
      left join public.bf_animal_catalog a on a.id=c.source_catalog_id
      left join public.bf_starter_species s on s.identity=c.discovery_identity;
  end if;
  foreach kind in array case when p_card.category='Fusion' and p_card.rarity='mythical' then array['fusion','mythical']
    when p_card.category='Fusion' then array['fusion']
    when p_card.rarity='mythical' then array['mythical'] else array[]::text[] end loop
    insert into public.bf_discoveries(kind,identity,animal_id,name,element,secondary_element,power,
      rarity,species,art_seed,recipe,founder_id,founder_username,discovered_at)
    values(kind,p_card.discovery_identity,p_card.source_catalog_id,p_card.name,p_card.element,
      p_card.secondary_element,p_card.power,p_card.rarity,p_card.species,p_card.art_seed,safe_recipe,
      p_card.owner_id,username,p_at) on conflict on constraint bf_discoveries_kind_identity_key do nothing;
  end loop;
end $$;
-- Historical credit uses the earliest retained server creation record, not migration time.
do $$ declare c public.cards; begin
  for c in select * from public.cards where category='Fusion' or rarity='mythical' order by created_at,id loop
    perform public.bf_record_discovery(c,c.created_at);
  end loop;
end $$;
create function public.bf_discovery_trigger()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  perform public.bf_record_discovery(new,clock_timestamp()); return new;
end $$;
create trigger bf_record_discovery after insert or update of copies,recipe,rarity on public.cards
  for each row execute function public.bf_discovery_trigger();

create function public.bf_bestiary(p_kind text default 'animal',p_search text default '',
  p_element text default null,p_rarity text default null,p_page integer default 0)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare entries jsonb; total bigint; pattern text;
begin
  if auth.uid() is null then raise exception 'Sign in to view the Bestiary'; end if;
  if p_kind not in('animal','fusion') or p_page<0 or p_page>100000 or length(p_search)>100 then
    raise exception 'Invalid Bestiary filter';
  end if;
  pattern:='%'||replace(replace(coalesce(p_search,''),'%',''),'_','')||'%';
  with items as (
    select a.id::text id,'animal:'||a.id::text identity,coalesce(s.name,a.name) name,a.element,null::text secondary_element,
      a.power,a.rarity,a.species,a.art_seed,'Animal'::text category,null::jsonb recipe,
      null::text fusion_founder_username,null::timestamptz fusion_discovered_at,
      m.founder_username mythical_founder_username,m.discovered_at mythical_discovered_at,s.image_path shared_image_path
      from public.bf_animal_catalog a left join public.bf_discoveries m on m.kind='mythical' and m.animal_id=a.id
      left join public.bf_shared_defaults s on s.identity='animal:'||a.id::text where p_kind='animal'
    union all
    select f.identity,f.identity,coalesce(s.name,f.name),f.element,f.secondary_element,
      f.power,f.rarity,f.species,f.art_seed,'Fusion',f.recipe,
      f.founder_username,f.discovered_at,m.founder_username,m.discovered_at,s.image_path
      from public.bf_discoveries f left join public.bf_discoveries m on m.kind='mythical' and m.identity=f.identity
      left join public.bf_shared_defaults s on s.identity=f.identity where p_kind='fusion' and f.kind='fusion'
  ), filtered as (
    select * from items where name ilike pattern and (p_element is null or element=p_element or secondary_element=p_element)
      and (p_rarity is null or rarity=p_rarity)
  ), page as (select * from filtered order by name,id limit 40 offset p_page*40)
  select (select count(*) from filtered),coalesce((select jsonb_agg(to_jsonb(page)) from page),'[]')
    into total,entries;
  return jsonb_build_object('entries',entries,'total',total,'kind',p_kind);
end $$;
revoke all on function public.bf_recipe_identity(jsonb),public.bf_card_identity(),
  public.bf_record_discovery(public.cards,timestamptz),public.bf_discovery_trigger() from public,anon,authenticated;
revoke all on function public.bf_bestiary(text,text,text,text,integer) from public,anon;
grant execute on function public.bf_bestiary(text,text,text,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
