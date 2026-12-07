begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- The exploration receipt and global claim ledger are the only path that may
-- award a one-of-one treasure. Rogue Run rewards must never bypass that ledger.
create or replace function public.bf_roguelite_grant_treasure(
  p_user_id uuid,
  p_reward jsonb
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $function$
declare
  v_treasure public.bf_treasure_catalog;
begin
  if p_user_id is null or jsonb_typeof(p_reward) is distinct from 'object'
    or length(coalesce(p_reward->>'id', '')) <> 36
    or coalesce(p_reward->>'id', '') !~ '^[0-9a-f-]+$' then
    raise exception 'The Rogue Run treasure reward is invalid';
  end if;

  select * into v_treasure
  from public.bf_treasure_catalog treasure
  where treasure.id = (p_reward->>'id')::uuid
  for share;
  if not found then raise exception 'The selected treasure is unavailable'; end if;
  if v_treasure.rarity = 'one_of_one' then
    raise exception '1/1 treasures are exclusive to Care Den exploration';
  end if;

  insert into public.bf_treasure_inventory(user_id, treasure_id, quantity)
  values (p_user_id, v_treasure.id, 1)
  on conflict (user_id, treasure_id) do update
    set quantity = public.bf_treasure_inventory.quantity + 1,
        acquired_at = clock_timestamp();

  return jsonb_build_object(
    'id', v_treasure.id,
    'name', v_treasure.name,
    'rarity', v_treasure.rarity,
    'image_path', v_treasure.image_path,
    'quantity', 1
  );
end
$function$;

notify pgrst, 'reload schema';
commit;
