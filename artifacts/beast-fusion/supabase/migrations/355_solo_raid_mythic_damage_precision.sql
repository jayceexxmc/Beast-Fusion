begin;

alter table public.bf_solo_raid_pets
  add column if not exists manual_damage_remainder numeric not null default 0;

do $constraint$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.bf_solo_raid_pets'::regclass
      and conname='bf_solo_raid_pets_manual_damage_remainder_check'
  ) then
    alter table public.bf_solo_raid_pets
      add constraint bf_solo_raid_pets_manual_damage_remainder_check
      check (manual_damage_remainder >= 0 and manual_damage_remainder < 1);
  end if;
end
$constraint$;

do $patch$
declare
  body text;
  old_text text;
  new_text text;
  occurrences integer;
begin
  body:=pg_get_functiondef('public.bf_solo_raid_manual_tap(jsonb)'::regprocedure);

  old_text:='per_tap_damage bigint:=0;';
  if position(old_text in body)=0 then raise exception 'Unexpected Solo Raid damage preview declaration'; end if;
  body:=replace(body,old_text,'per_tap_damage numeric:=0;');

  old_text:='floored_total bigint:=0;';
  if position(old_text in body)=0 then raise exception 'Unexpected Solo Raid damage remainder declaration'; end if;
  body:=replace(body,old_text,'');

  old_text:='fractional_bonus bigint:=0;';
  if position(old_text in body)=0 then raise exception 'Unexpected Solo Raid fractional bonus declaration'; end if;
  body:=replace(body,old_text,'');

  old_text:=$old$  raw_damage:=coalesce(nullif(member.pet->>'level','')::numeric,0)
   *coalesce(nullif(member.pet->>'damage_multiplier','')::numeric,1);
  if raw_damage<=0 then continue;end if;
  pet_damage:=floor(raw_damage)::bigint;
  -- Allocate any fractional Mythical damage once per tap, consistently
  -- across batches, so retry and batch size cannot alter total damage.
  if fractional_bonus>0 and raw_damage>floor(raw_damage) then
   pet_damage:=pet_damage+1;
   fractional_bonus:=fractional_bonus-1;
  end if;
  desired_damage:=pet_damage*tap_count;$old$;
  if position(old_text in body)=0 then raise exception 'Unexpected Solo Raid manual damage calculation'; end if;
  new_text:=$new$  raw_damage:=(coalesce(nullif(member.pet->>'level','')::numeric,0)
   *case when member.pet->>'category'='Animal'
      and lower(coalesce(member.pet->>'rarity','')) in ('mythical','mythic') then 1.5
      else coalesce(nullif(member.pet->>'damage_multiplier','')::numeric,1) end
   *tap_count)+coalesce(member.manual_damage_remainder,0);
  if raw_damage<=0 then continue;end if;
  pet_damage:=floor(raw_damage)::bigint;
  desired_damage:=pet_damage;$new$;
  body:=replace(body,old_text,new_text);

  old_text:=$old$*coalesce(nullif(member.pet->>'damage_multiplier','')::numeric,1);$old$;
  occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
  if occurrences<>1 then raise exception 'Unexpected Solo Raid preview multiplier count: %',occurrences; end if;
  new_text:=$new$*case when member.pet->>'category'='Animal'
      and lower(coalesce(member.pet->>'rarity','')) in ('mythical','mythic') then 1.5
      else coalesce(nullif(member.pet->>'damage_multiplier','')::numeric,1) end;$new$;
  body:=replace(body,old_text,new_text);

  old_text:='floored_total:=floored_total+floor(raw_damage)::bigint;';
  if position(old_text in body)=0 then raise exception 'Unexpected Solo Raid floor accumulator'; end if;
  body:=replace(body,old_text,'');

  old_text:='per_tap_damage:=floor(raw_total)::bigint;';
  if position(old_text in body)=0 then raise exception 'Unexpected Solo Raid damage preview rounding'; end if;
  body:=replace(body,old_text,'per_tap_damage:=raw_total;');

  old_text:='fractional_bonus:=per_tap_damage-floored_total;';
  if position(old_text in body)=0 then raise exception 'Unexpected Solo Raid fractional assignment'; end if;
  body:=replace(body,old_text,'');

  old_text:='update public.bf_solo_raid_pets set damage=damage+actual_damage';
  if position(old_text in body)=0 then raise exception 'Unexpected Solo Raid pet damage update'; end if;
  new_text:='update public.bf_solo_raid_pets set damage=damage+actual_damage,manual_damage_remainder=raw_damage-pet_damage';
  body:=replace(body,old_text,new_text);

  if position('floored_total' in body)>0 or position('fractional_bonus' in body)>0 then
    raise exception 'Obsolete Solo Raid rounding logic remains';
  end if;
  if position('manual_damage_remainder=raw_damage-pet_damage' in body)=0 then
    raise exception 'Solo Raid manual damage remainder was not installed';
  end if;

  execute body;
end
$patch$;

notify pgrst, 'reload schema';
commit;
