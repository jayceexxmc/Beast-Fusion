begin;

do $care_breeding_variant_token_cap$
declare
  definition text;
  old_roll_block text;
  new_roll_block text;
begin
  definition:=pg_get_functiondef('public.bf_care_action_before_pet_slots(text,jsonb)'::regprocedure);
  old_roll_block:=$old$
     for i in 1..b.food_required loop
      if public.bf_random_int(100)<33 then duplicates:=duplicates+1;end if;
      if public.bf_random_int(100)<1 then tokens:=tokens+1;end if;
     end loop;
    end if;

   if false then
$old$;
  new_roll_block:=$new$
     for i in 1..b.food_required loop
      if public.bf_random_int(100)<33 then duplicates:=duplicates+1;end if;
      if public.bf_random_int(100)<1 then tokens:=tokens+1;end if;
     end loop;
    end if;
   tokens:=least(tokens,5);

   if false then
$new$;

  if position(old_roll_block in definition)>0 then
    definition:=replace(definition,old_roll_block,new_roll_block);
  elsif position('tokens:=least(tokens,5);' in definition)=0 then
    raise exception 'Could not locate the Care Den breeding token rolls; inspect bf_care_action_before_pet_slots';
  end if;
  execute definition;
end
$care_breeding_variant_token_cap$;

notify pgrst,'reload schema';
commit;
