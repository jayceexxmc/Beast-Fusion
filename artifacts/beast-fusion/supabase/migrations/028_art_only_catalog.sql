begin;
create table public.bf_catalog_presentation(
 singleton boolean primary key default true check(singleton),
 art_only boolean not null default false,
 updated_by uuid references auth.users(id) on delete set null,
 updated_at timestamptz not null default clock_timestamp());
insert into public.bf_catalog_presentation(singleton) values(true);
alter table public.bf_catalog_presentation enable row level security;
revoke all on public.bf_catalog_presentation from public,anon,authenticated;

-- Only globally published art qualifies. Private player art must never unlock a
-- catalog animal for other players. Admin catalog/support remain unfiltered.
create view public.bf_crate_animal_pool as
 select a.* from public.bf_animal_catalog a
 where not (select art_only from public.bf_catalog_presentation where singleton)
  or exists(select 1 from public.bf_shared_defaults s
   where s.identity='animal:'||a.id::text and nullif(trim(s.image_path),'') is not null);
revoke all on public.bf_crate_animal_pool from public,anon,authenticated;

do $patch$
declare d text;
begin
 d:=pg_get_functiondef('public.bf_crate_config(text)'::regprocedure);
 if position('from public.bf_animal_catalog' in d)=0 then raise exception 'Unexpected crate configuration';end if;
 d:=replace(d,'from public.bf_animal_catalog','from public.bf_crate_animal_pool');
 d:=replace(d,'select * into c from public.bf_crate_types',
  'perform pg_advisory_xact_lock_shared(hashtextextended(''bf-catalog-presentation'',0));
 select * into c from public.bf_crate_types');
 execute d;
 d:=pg_get_functiondef('public.bf_crate_draw(text,integer)'::regprocedure);
 if position('from public.bf_animal_catalog' in d)=0 then raise exception 'Unexpected crate drawing';end if;
 d:=replace(d,'from public.bf_animal_catalog','from public.bf_crate_animal_pool');
 execute d;
 d:=pg_get_functiondef('public.bf_bestiary(text,text,text,text,integer)'::regprocedure);
 if position('select * from items where name ilike pattern' in d)=0 then raise exception 'Unexpected Bestiary filtering';end if;
 d:=replace(d,'select * from items where name ilike pattern',
  'select * from items where
   (not (select art_only from public.bf_catalog_presentation where singleton)
    or nullif(trim(shared_image_path),'''') is not null) and name ilike pattern');
 d:=replace(d,'''kind'',p_kind)', '''kind'',p_kind,''art_only'',(select art_only from public.bf_catalog_presentation where singleton))');
 execute d;
 d:=pg_get_functiondef('public.bf_economy_state()'::regprocedure);
 if position('(result->''crate'')' in d)=0 then raise exception 'Unexpected legacy crate offer';end if;
 d:=replace(d,'(result->''crate'')','public.bf_crate_config(''wild'')');
 execute d;
end $patch$;

create function public.bf_admin_catalog_presentation(p_art_only boolean default null) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare setting public.bf_catalog_presentation;total bigint;illustrated bigint;offers jsonb;
begin
 if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 if p_art_only is not null then
  -- Setting changes wait for purchases already being settled; no mid-purchase
  -- change in eligibility or disclosed odds.
  perform pg_advisory_xact_lock(hashtextextended('bf-catalog-presentation',0));
  update public.bf_catalog_presentation set art_only=p_art_only,updated_by=auth.uid(),updated_at=clock_timestamp() where singleton;
 end if;
 select * into setting from public.bf_catalog_presentation where singleton;
 select count(*),count(*) filter(where nullif(trim(s.image_path),'') is not null) into total,illustrated
  from public.bf_animal_catalog a left join public.bf_shared_defaults s on s.identity='animal:'||a.id::text;
 select jsonb_agg(public.bf_crate_config(key) order by key) into offers from public.bf_crate_types;
 return jsonb_build_object('art_only',setting.art_only,'total_animals',total,'illustrated_animals',illustrated,
  'updated_at',setting.updated_at,'crates',offers);
end $$;
revoke all on function public.bf_admin_catalog_presentation(boolean) from public,anon,authenticated;
grant execute on function public.bf_admin_catalog_presentation(boolean) to authenticated;
notify pgrst,'reload schema';
commit;
