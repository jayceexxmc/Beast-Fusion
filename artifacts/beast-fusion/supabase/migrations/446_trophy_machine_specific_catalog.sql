alter table public.bf_trophy_catalog
  add column if not exists machine_id uuid references public.bf_trophy_machines(id) on delete set null;

create index if not exists bf_trophy_catalog_machine_public_active_idx
  on public.bf_trophy_catalog(machine_id, active, name)
  where is_public;

do $$
declare
  main_machine_id uuid;
begin
  select id into main_machine_id
  from public.bf_trophy_machines
  order by case when lower(name)='trophy machine' then 0 else 1 end, sort_order, created_at, id
  limit 1;

  if main_machine_id is null then
    raise exception 'Create a Trophy Machine before assigning the existing trophy catalog';
  end if;

  update public.bf_trophy_catalog
  set machine_id=main_machine_id
  where machine_id is null and is_public;
end;
$$;

create or replace function public.bf_trophy_catalog_default_machine()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.is_public and new.machine_id is null then
    select id into new.machine_id
    from public.bf_trophy_machines
    order by case when lower(name)='trophy machine' then 0 else 1 end, sort_order, created_at, id
    limit 1;
  end if;
  return new;
end;
$$;

drop trigger if exists bf_trophy_catalog_default_machine on public.bf_trophy_catalog;
create trigger bf_trophy_catalog_default_machine
  before insert on public.bf_trophy_catalog
  for each row execute function public.bf_trophy_catalog_default_machine();

do $$
declare
  definition text;
  old_fragment text;
begin
  definition := pg_get_functiondef('public.bf_trophy_state()'::regprocedure);
  old_fragment := '''is_public'',is_public,''owner_id'',owner_id';
  if position(old_fragment in definition)=0 then
    raise exception 'Could not safely locate the trophy catalog JSON in bf_trophy_state';
  end if;
  definition := replace(definition, old_fragment,
    '''is_public'',is_public,''owner_id'',owner_id,''machine_id'',machine_id');
  execute definition;

  definition := pg_get_functiondef('public.bf_trophy_buy(uuid,uuid)'::regprocedure);
  if position('where id=spotlight_id and active and is_public;' in definition)=0
     or position('where active and is_public and id<>spotlight_id' in definition)=0
     or position('where active and is_public order by random(),id limit 1;' in definition)=0 then
    raise exception 'Could not safely locate machine prize selection in bf_trophy_buy';
  end if;
  definition := replace(definition,
    'where id=spotlight_id and active and is_public;',
    'where id=spotlight_id and active and is_public and machine_id=machine.id;');
  definition := replace(definition,
    'where active and is_public and id<>spotlight_id',
    'where active and is_public and machine_id=machine.id and id<>spotlight_id');
  definition := replace(definition,
    'where active and is_public order by random(),id limit 1;',
    'where active and is_public and machine_id=machine.id order by random(),id limit 1;');
  execute definition;

  definition := pg_get_functiondef('public.bf_trophy_free_roll(uuid,uuid)'::regprocedure);
  if position('where id=spotlight_id and active and is_public;' in definition)=0
     or position('where active and is_public and id<>spotlight_id' in definition)=0
     or position('where active and is_public order by random(),id limit 1;' in definition)=0 then
    raise exception 'Could not safely locate machine prize selection in bf_trophy_free_roll';
  end if;
  definition := replace(definition,
    'where id=spotlight_id and active and is_public;',
    'where id=spotlight_id and active and is_public and machine_id=machine.id;');
  definition := replace(definition,
    'where active and is_public and id<>spotlight_id',
    'where active and is_public and machine_id=machine.id and id<>spotlight_id');
  definition := replace(definition,
    'where active and is_public order by random(),id limit 1;',
    'where active and is_public and machine_id=machine.id order by random(),id limit 1;');
  execute definition;
end;
$$;

create or replace function public.bf_admin_trophy_machine_catalog(p_machine_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.bf_is_admin() then
    raise exception 'Administrator access required';
  end if;
  if p_machine_id is null or not exists (
    select 1 from public.bf_trophy_machines where id=p_machine_id
  ) then
    raise exception 'Choose a valid Trophy Machine';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',id,'name',name,'image_path',image_path,'active',active,
      'created_at',created_at,'is_public',is_public,'owner_id',owner_id,'machine_id',machine_id
    ) order by created_at desc,id), '[]'::jsonb)
    from public.bf_trophy_catalog
    where machine_id=p_machine_id and is_public
  );
end;
$$;

create or replace function public.bf_admin_trophy_machine_trophy_save(
  p_machine_id uuid,
  p_trophy_id uuid,
  p_name text,
  p_image_path text,
  p_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  saved public.bf_trophy_catalog;
begin
  if not public.bf_is_admin() then
    raise exception 'Administrator access required';
  end if;
  if p_machine_id is null or not exists (
    select 1 from public.bf_trophy_machines where id=p_machine_id
  ) then
    raise exception 'Choose a valid Trophy Machine';
  end if;
  if length(trim(coalesce(p_name,''))) not between 1 and 80 then
    raise exception 'Trophy name must be 1–80 characters';
  end if;
  if p_image_path is null
     or p_image_path !~ '^catalog/[A-Za-z0-9-]+\.(png|jpg|jpeg|webp)$'
     or not exists(select 1 from storage.objects where bucket_id='catalog-art' and name=p_image_path) then
    raise exception 'Upload a valid trophy image before saving';
  end if;

  if p_trophy_id is null then
    insert into public.bf_trophy_catalog(name,image_path,active,created_by,is_public,owner_id,machine_id)
    values(trim(p_name),p_image_path,coalesce(p_active,true),auth.uid(),true,null,p_machine_id)
    returning * into saved;
  else
    update public.bf_trophy_catalog
    set name=trim(p_name),image_path=p_image_path,active=coalesce(p_active,true),updated_at=clock_timestamp()
    where id=p_trophy_id and machine_id=p_machine_id and is_public
    returning * into saved;
    if saved.id is null then
      raise exception 'That trophy is not in the selected machine catalog';
    end if;
  end if;

  return jsonb_build_object(
    'id',saved.id,'name',saved.name,'image_path',saved.image_path,'active',saved.active,
    'created_at',saved.created_at,'is_public',saved.is_public,'owner_id',saved.owner_id,
    'machine_id',saved.machine_id
  );
end;
$$;

revoke all on function public.bf_trophy_catalog_default_machine() from public, anon, authenticated;
revoke all on function public.bf_admin_trophy_machine_catalog(uuid) from public, anon, authenticated;
revoke all on function public.bf_admin_trophy_machine_trophy_save(uuid,uuid,text,text,boolean) from public, anon, authenticated;
grant execute on function public.bf_admin_trophy_machine_catalog(uuid) to authenticated;
grant execute on function public.bf_admin_trophy_machine_trophy_save(uuid,uuid,text,text,boolean) to authenticated;

notify pgrst, 'reload schema';
