begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create or replace function public.bf_graded_card_pack_draw_grade(p_target smallint)
returns smallint
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare
  other_grade integer;
begin
  if p_target is null then
    return (public.bf_random_int(10) + 1)::smallint;
  end if;
  if p_target not between 1 and 10 then
    raise exception 'Choose a target grade from 1 to 10';
  end if;
  if public.bf_random_int(100) < 20 then
    return p_target;
  end if;
  other_grade := public.bf_random_int(9) + 1;
  if other_grade >= p_target then other_grade := other_grade + 1; end if;
  return other_grade::smallint;
end
$$;

create or replace function public.bf_graded_card_pack_snapshot()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  target_grade text;
  card_id uuid;
begin
  if new.crate_key <> 'graded_card' then return new; end if;
  target_grade := nullif(current_setting('bf.graded_card_pack_grade', true), '');
  if target_grade is not null and target_grade::integer not between 1 and 10 then
    raise exception 'The saved target grade for this pack is unavailable';
  end if;
  if jsonb_typeof(new.cards) <> 'array' or jsonb_array_length(new.cards) <> 1 then
    raise exception 'A Graded Card pack must award exactly one card';
  end if;
  card_id := (new.cards->0->>'id')::uuid;
  if card_id is null then raise exception 'The graded card reward could not be identified'; end if;
  new.cards := jsonb_set(new.cards, '{0,bfa_grade}', to_jsonb(
    public.bf_graded_card_pack_draw_grade(target_grade::smallint)
  ), true);
  return new;
end
$$;

do $patch_untargeted_graded_pack_open$
declare
  definition text := pg_get_functiondef(
    'public.bf_open_crate_inventory_item(uuid,text,boolean)'::regprocedure
  );
  old_block text := $old$
    if not found then raise exception 'This pack has no saved target grade. Buy a Graded Card pack from the Shop.'; end if;
    update public.bf_graded_card_pack_inventory
    set remaining_quantity = remaining_quantity - 1
    where purchase_request_id = saved.purchase_request_id;
    perform set_config('bf.graded_card_pack_grade', saved.grade_target::text, true);
$old$;
  new_block text := $new$
    if found then
      update public.bf_graded_card_pack_inventory
      set remaining_quantity = remaining_quantity - 1
      where purchase_request_id = saved.purchase_request_id;
      perform set_config('bf.graded_card_pack_grade', saved.grade_target::text, true);
    else
      -- Gifted and other untargeted packs use generic crate inventory and no grade bonus.
      perform set_config('bf.graded_card_pack_grade', '', true);
    end if;
$new$;
  occurrences integer;
begin
  if position('graded_pack_unselected_reward_847' in definition) > 0 then return; end if;
  occurrences := (length(definition) - length(replace(definition, old_block, ''))) / length(old_block);
  if occurrences <> 1 then
    raise exception 'Could not safely update the graded-pack opener for untargeted rewards';
  end if;
  definition := replace(definition, old_block, new_block);
  definition := replace(
    definition,
    '  previous_grade_setting := coalesce(current_setting(''bf.graded_card_pack_grade'', true), '''');',
    '  -- graded_pack_unselected_reward_847' || chr(10) ||
    '  previous_grade_setting := coalesce(current_setting(''bf.graded_card_pack_grade'', true), '''');'
  );
  if position('graded_pack_unselected_reward_847' in definition) = 0
    or position('This pack has no saved target grade' in definition) > 0 then
    raise exception 'The untargeted graded-pack fallback was incomplete';
  end if;
  execute definition;
end
$patch_untargeted_graded_pack_open$;

notify pgrst, 'reload schema';
commit;
