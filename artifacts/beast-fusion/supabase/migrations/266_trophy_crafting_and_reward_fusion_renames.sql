begin;

-- Ten extra standard copies can be exchanged for one Invaluable copy.
-- One standard copy is deliberately retained so a player never loses the trophy itself.
create table if not exists public.bf_trophy_craft_receipts (
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  trophy_id uuid not null references public.bf_trophy_catalog(id) on delete cascade,
  result jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, request_id)
);
alter table public.bf_trophy_craft_receipts enable row level security;
revoke all on public.bf_trophy_craft_receipts from public, anon, authenticated;

create or replace function public.bf_trophy_craft_invaluable(p_trophy_id uuid, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  old_receipt public.bf_trophy_craft_receipts;
  prize public.bf_trophy_catalog;
  owned public.bf_player_trophies;
  next_quantity integer;
  next_invaluable integer;
  response jsonb;
begin
  if uid is null then raise exception 'Sign in to combine trophies'; end if;
  if p_trophy_id is null or p_request_id is null then raise exception 'Choose a trophy and request identity'; end if;
  perform 1 from public.profiles where id=uid for update;

  select * into old_receipt
    from public.bf_trophy_craft_receipts
    where user_id=uid and request_id=p_request_id
    for update;
  if found then
    if old_receipt.trophy_id is distinct from p_trophy_id then
      raise exception 'This request was already used to combine a different trophy';
    end if;
    return old_receipt.result || jsonb_build_object('already_applied',true);
  end if;

  select * into prize from public.bf_trophy_catalog where id=p_trophy_id;
  if prize.id is null then raise exception 'That trophy is no longer available'; end if;
  select * into owned from public.bf_player_trophies
    where user_id=uid and trophy_id=p_trophy_id
    for update;
  if owned.trophy_id is null then raise exception 'You do not own this trophy'; end if;
  if owned.quantity-owned.invaluable_quantity-1 < 10 then
    raise exception 'Keep one standard copy; 10 additional standard duplicates are required';
  end if;

  update public.bf_player_trophies
    set quantity=quantity-9,
        invaluable_quantity=invaluable_quantity+1,
        acquired_at=clock_timestamp()
    where user_id=uid and trophy_id=p_trophy_id
    returning quantity,invaluable_quantity into next_quantity,next_invaluable;

  response:=jsonb_build_object(
    'trophy',jsonb_build_object(
      'id',prize.id,'name',prize.name,'image_path',prize.image_path,
      'active',prize.active,'created_at',prize.created_at,'invaluable',true
    ),
    'quantity',next_quantity,
    'invaluable_quantity',next_invaluable,
    'standard_quantity',next_quantity-next_invaluable,
    'already_applied',false
  );
  insert into public.bf_trophy_craft_receipts(user_id,request_id,trophy_id,result)
    values(uid,p_request_id,p_trophy_id,response);
  return response;
end
$function$;
revoke all on function public.bf_trophy_craft_invaluable(uuid,uuid) from public,anon;
grant execute on function public.bf_trophy_craft_invaluable(uuid,uuid) to authenticated;

-- A renamed reward card is still a personal card: its global discovery and recipe
-- remain unchanged. The unique card id keeps the one-time allowance across trades.
create table if not exists public.bf_reward_fusion_name_changes (
  card_id uuid primary key references public.cards(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  previous_name text not null,
  new_name text not null,
  created_at timestamptz not null default clock_timestamp(),
  unique (user_id, request_id)
);
alter table public.bf_reward_fusion_name_changes enable row level security;
revoke all on public.bf_reward_fusion_name_changes from public, anon, authenticated;

create or replace function public.bf_reward_fusion_rename_state(p_card_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  c public.cards;
  used boolean;
begin
  if uid is null then raise exception 'Sign in to view your fusion name-change option'; end if;
  select * into c
    from public.cards
    where id=p_card_id and owner_id=uid and category='Fusion' and lower(rarity)='mythical'
      and recipe->>'reward' in ('blessed','mythic_triad');
  if c.id is null then return jsonb_build_object('eligible',false,'available',false); end if;
  select exists(select 1 from public.bf_reward_fusion_name_changes where card_id=c.id) into used;
  return jsonb_build_object(
    'eligible',true,'available',not used,
    'name',coalesce(c.shared_name,c.name)
  );
end
$function$;

create or replace function public.bf_reward_fusion_rename(p_card_id uuid, p_name text, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  old_request public.bf_reward_fusion_name_changes;
  c public.cards;
  requested_name text := btrim(coalesce(p_name,''));
  response jsonb;
begin
  if uid is null then raise exception 'Sign in to rename your fusion'; end if;
  if p_card_id is null or p_request_id is null then raise exception 'Choose a fusion and request identity'; end if;
  if requested_name='' or length(requested_name)>48 or requested_name ~ '[[:cntrl:]]' then
    raise exception 'Fusion names must contain 1–48 printable characters';
  end if;
  perform 1 from public.profiles where id=uid for update;

  select * into old_request
    from public.bf_reward_fusion_name_changes
    where user_id=uid and request_id=p_request_id;
  if found then
    if old_request.card_id is distinct from p_card_id or old_request.new_name is distinct from requested_name then
      raise exception 'This request was already used for a different fusion name';
    end if;
    return jsonb_build_object(
      'card_id',old_request.card_id,'name',old_request.new_name,
      'already_applied',true,'name_change_used',true
    );
  end if;

  select * into c
    from public.cards
    where id=p_card_id and owner_id=uid and category='Fusion' and lower(rarity)='mythical'
      and recipe->>'reward' in ('blessed','mythic_triad')
    for update;
  if c.id is null then raise exception 'Only your Blessed Crate or random Mythic reward fusion can be renamed'; end if;
  if exists(select 1 from public.bf_reward_fusion_name_changes where card_id=c.id) then
    raise exception 'This reward fusion has already used its one-time name change';
  end if;
  if lower(requested_name)=lower(coalesce(c.shared_name,c.name)) then
    raise exception 'Enter a different name for this fusion';
  end if;

  update public.cards
    set name=requested_name,shared_name=null
    where id=c.id and owner_id=uid;
  insert into public.bf_reward_fusion_name_changes(card_id,user_id,request_id,previous_name,new_name)
    values(c.id,uid,p_request_id,coalesce(c.shared_name,c.name),requested_name);
  response:=jsonb_build_object(
    'card_id',c.id,'name',requested_name,
    'already_applied',false,'name_change_used',true
  );
  return response;
end
$function$;

revoke all on function public.bf_reward_fusion_rename_state(uuid) from public, anon;
revoke all on function public.bf_reward_fusion_rename(uuid,text,uuid) from public, anon;
grant execute on function public.bf_reward_fusion_rename_state(uuid) to authenticated;
grant execute on function public.bf_reward_fusion_rename(uuid,text,uuid) to authenticated;

commit;
