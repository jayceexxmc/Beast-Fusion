\set ON_ERROR_STOP on
begin;
do $test$
declare
  bot_count integer;
  boss_count integer;
  unique_animals integer;
begin
  if current_database()<>'beast_fusion_test' then raise exception 'Disposable test DB required'; end if;
  select count(*) filter(where avatar_role='bot'),
    count(*) filter(where avatar_role='boss'),
    count(distinct animal_id)
  into bot_count,boss_count,unique_animals
  from public.bf_complex_roguelite_avatar_catalog;
  if bot_count<>100 or boss_count<>20 or unique_animals<>120 then
    raise exception 'Expected 100 bot and 20 Boss portraits with unique animals; got %, %, %',
      bot_count,boss_count,unique_animals;
  end if;
  if exists (
    select 1
    from public.bf_complex_roguelite_avatar_catalog mapped
    join public.bf_animal_catalog animal on animal.id=mapped.animal_id
    where mapped.avatar_role='boss'
      and (animal.rarity<>'mythical' or nullif(mapped.image_path,'') is null)
  ) then
    raise exception 'A Boss portrait is not a Mythical catalog animal with artwork';
  end if;
  if exists (
    select 1 from public.bf_complex_roguelite_avatar_catalog
    where avatar_role='bot' and nullif(image_path,'') is null
  ) then
    raise exception 'A bot portrait is missing its catalog artwork path';
  end if;
end
$test$;
rollback;
