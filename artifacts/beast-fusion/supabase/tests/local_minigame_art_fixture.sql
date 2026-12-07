-- Migrations 138 and 140 require a pool of published Bestiary images. Supply
-- deterministic placeholder paths only in the disposable local regression DB.
with current_art as (
  select count(*)::integer as count
  from public.bf_active_animal_catalog a
  left join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
  where coalesce(s.rarity,a.rarity)<>'mythical'
    and coalesce(s.retired,false)=false
    and nullif(trim(s.image_path),'') is not null
), missing as (
  select a.id,a.name
  from public.bf_active_animal_catalog a
  cross join current_art c
  where c.count<174
    and coalesce(a.rarity,'')<>'mythical'
    and not exists (
      select 1 from public.bf_shared_defaults s
      where s.identity='animal:'||a.id::text
        and nullif(trim(s.image_path),'') is not null
    )
  order by a.id
  limit (select greatest(0,174-count) from current_art)
)
insert into public.bf_shared_defaults(identity,name,image_path)
select 'animal:'||id::text,name,'test/minigame-art/'||id::text||'.png'
from missing
on conflict(identity) do update
set name=coalesce(public.bf_shared_defaults.name,excluded.name),
    image_path=excluded.image_path;

do $$
begin
  if (select count(*) from public.bf_active_animal_catalog a
      left join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
      where coalesce(s.rarity,a.rarity)<>'mythical'
        and coalesce(s.retired,false)=false
        and nullif(trim(s.image_path),'') is not null)<174 then
    raise exception 'Could not prepare the local minigame artwork fixture';
  end if;
end
$$;
