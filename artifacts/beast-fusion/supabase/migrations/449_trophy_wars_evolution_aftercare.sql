begin;

alter table public.bf_trophy_wars_upgrade_requests
  add column if not exists reverted_at timestamptz,
  add column if not exists revert_result jsonb;

alter table public.bf_coin_events
  drop constraint if exists bf_coin_events_kind_check;
alter table public.bf_coin_events
  add constraint bf_coin_events_kind_check check (kind = any (array[
    'match','level','hourly','daily','crate','minigame','care','admin','paid_store',
    'bible','market','trade','supporter','raffle','trophy_purchase','quest',
    'trophy_upgrade','trophy_upgrade_refund'
  ]::text[]));

create table if not exists public.bf_trophy_wars_evolution_remake_requests (
  id uuid primary key default gen_random_uuid(),
  upgrade_request_id uuid not null references public.bf_trophy_wars_upgrade_requests(request_id),
  user_id uuid not null references public.profiles(id) on delete cascade,
  trophy_id uuid not null references public.bf_trophy_catalog(id),
  reason text not null check (reason in ('prompt_mismatch','visible_art_issues','different_design')),
  status text not null default 'pending'
    check (status in ('pending','in_progress','completed','declined','cancelled')),
  admin_note text,
  handled_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz
);

create index if not exists bf_tw_evolution_remakes_user_idx
  on public.bf_trophy_wars_evolution_remake_requests(user_id,created_at desc);
create index if not exists bf_tw_evolution_remakes_admin_queue_idx
  on public.bf_trophy_wars_evolution_remake_requests(status,created_at)
  where status in ('pending','in_progress');
create unique index if not exists bf_tw_evolution_remakes_one_open_per_evolution_idx
  on public.bf_trophy_wars_evolution_remake_requests(upgrade_request_id)
  where status in ('pending','in_progress');

alter table public.bf_trophy_wars_evolution_remake_requests enable row level security;
revoke all on public.bf_trophy_wars_evolution_remake_requests from public,anon,authenticated;

create or replace function public.bf_trophy_wars_evolution_in_active_match(
  p_user_id uuid,
  p_trophy_id uuid
)
returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
  select exists (
    select 1
    from public.bf_trophy_wars_matches m
    cross join lateral jsonb_array_elements(coalesce(m.state->'pieces','[]'::jsonb)) piece(value)
    where m.status='active'
      and piece.value->>'trophy_id'=p_trophy_id::text
      and (
        (m.user_id=p_user_id and m.co_op_status in ('solo','bot') and piece.value->>'side'='south')
        or piece.value->>'owner_user_id'=p_user_id::text
      )
  )
$$;

create or replace function public.bf_trophy_wars_evolution_aftercare_state()
returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();
begin
  if uid is null then raise exception 'Sign in to manage your trophy evolutions'; end if;
  return (
    select coalesce(jsonb_agg(
      jsonb_build_object(
        'upgrade_request_id',r.request_id,
        'trophy_id',r.new_trophy_id,
        'trophy_name',evolved.name,
        'trophy_image_path',evolved.image_path,
        'source_trophy_name',source.name,
        'source_form',r.source_form,
        'evolved_at',r.completed_at,
        'evolution_fee',coalesce(nullif(r.result->>'coins_spent','')::integer,5000),
        'owned_quantity',coalesce(owned.quantity,0),
        'can_revert',
          coalesce(owned.quantity-owned.invaluable_quantity-owned.monochrome_quantity,0)>0
          and not public.bf_trophy_wars_evolution_in_active_match(uid,r.new_trophy_id),
        'revert_block_reason',case
          when coalesce(owned.quantity,0)<=0 then 'You need to own a copy of this evolved trophy.'
          when coalesce(owned.quantity-owned.invaluable_quantity-owned.monochrome_quantity,0)<=0
            then 'Reverting requires a standard copy of the evolved trophy.'
          when public.bf_trophy_wars_evolution_in_active_match(uid,r.new_trophy_id)
            then 'Finish the active match using this trophy first.'
          else null
        end,
        'remake_request',case when remake.id is null then null else jsonb_build_object(
          'id',remake.id,'reason',remake.reason,'status',remake.status,
          'admin_note',remake.admin_note,'created_at',remake.created_at
        ) end
      ) order by r.completed_at desc,r.request_id
    ),'[]'::jsonb)
    from public.bf_trophy_wars_upgrade_requests r
    join public.bf_trophy_catalog source on source.id=r.source_trophy_id
    join public.bf_trophy_catalog evolved on evolved.id=r.new_trophy_id
    left join public.bf_player_trophies owned
      on owned.user_id=uid and owned.trophy_id=r.new_trophy_id
    left join lateral (
      select q.* from public.bf_trophy_wars_evolution_remake_requests q
      where q.upgrade_request_id=r.request_id
      order by q.created_at desc,q.id desc limit 1
    ) remake on true
    where r.user_id=uid and r.status='completed' and r.reverted_at is null
      and (
        coalesce(owned.quantity,0)>0
        or remake.status in ('pending','in_progress')
      )
  );
end $$;

create or replace function public.bf_trophy_wars_evolution_remake_submit(
  p_upgrade_request_id uuid,
  p_reason text
)
returns jsonb
language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  upgrade_row public.bf_trophy_wars_upgrade_requests;
  existing public.bf_trophy_wars_evolution_remake_requests;
  created public.bf_trophy_wars_evolution_remake_requests;
begin
  if uid is null then raise exception 'Sign in to ask for a trophy remake'; end if;
  if p_reason is null or p_reason not in ('prompt_mismatch','visible_art_issues','different_design') then
    raise exception 'Choose a reason for the remake request';
  end if;
  select * into upgrade_row from public.bf_trophy_wars_upgrade_requests
    where request_id=p_upgrade_request_id and user_id=uid for update;
  if not found or upgrade_row.status<>'completed' or upgrade_row.reverted_at is not null
    or upgrade_row.new_trophy_id is null then
    raise exception 'This trophy evolution is no longer available for a remake request';
  end if;
  if not exists(select 1 from public.bf_player_trophies
      where user_id=uid and trophy_id=upgrade_row.new_trophy_id and quantity>0) then
    raise exception 'You need to own a copy of this evolved trophy to request a remake';
  end if;
  select * into existing from public.bf_trophy_wars_evolution_remake_requests
    where upgrade_request_id=p_upgrade_request_id and status in ('pending','in_progress')
    order by created_at desc limit 1 for update;
  if found then
    return jsonb_build_object('id',existing.id,'status',existing.status,'already_open',true);
  end if;
  insert into public.bf_trophy_wars_evolution_remake_requests(
    upgrade_request_id,user_id,trophy_id,reason
  ) values (
    p_upgrade_request_id,uid,upgrade_row.new_trophy_id,p_reason
  ) returning * into created;
  return jsonb_build_object('id',created.id,'status',created.status,'already_open',false);
end $$;

create or replace function public.bf_trophy_wars_evolution_revert(
  p_upgrade_request_id uuid
)
returns jsonb
language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  upgrade_row public.bf_trophy_wars_upgrade_requests;
  evolved_stock public.bf_player_trophies;
  source_progress public.bf_trophy_wars_trophy_progress;
  evolved_progress public.bf_trophy_wars_trophy_progress;
  has_source_progress boolean;
  has_evolved_progress boolean;
  refunded integer;
  remaining bigint;
  source_row public.bf_trophy_catalog;
  v_receipt jsonb;
begin
  if uid is null then raise exception 'Sign in to revert a trophy evolution'; end if;
  select * into upgrade_row from public.bf_trophy_wars_upgrade_requests
    where request_id=p_upgrade_request_id and user_id=uid for update;
  if not found then raise exception 'Trophy evolution not found'; end if;
  if upgrade_row.reverted_at is not null then
    return coalesce(upgrade_row.revert_result,jsonb_build_object(
      'status','reverted','already_applied',true
    )) || jsonb_build_object('already_applied',true);
  end if;
  if upgrade_row.status<>'completed' or upgrade_row.new_trophy_id is null then
    raise exception 'Only a completed trophy evolution can be reverted';
  end if;
  if public.bf_trophy_wars_evolution_in_active_match(uid,upgrade_row.new_trophy_id) then
    raise exception 'Finish the active match using this trophy before reverting it';
  end if;

  select * into evolved_stock from public.bf_player_trophies
    where user_id=uid and trophy_id=upgrade_row.new_trophy_id for update;
  if not found or evolved_stock.quantity-evolved_stock.invaluable_quantity-evolved_stock.monochrome_quantity<=0 then
    raise exception 'You need a standard copy of the evolved trophy to revert it';
  end if;
  select * into source_row from public.bf_trophy_catalog where id=upgrade_row.source_trophy_id;
  if not found then raise exception 'The original trophy is no longer available'; end if;

  refunded:=coalesce(nullif(upgrade_row.result->>'coins_spent','')::integer,5000);
  if refunded not in (1000,5000) then refunded:=5000; end if;

  select * into source_progress from public.bf_trophy_wars_trophy_progress
    where user_id=uid and trophy_id=upgrade_row.source_trophy_id for update;
  has_source_progress:=found;
  select * into evolved_progress from public.bf_trophy_wars_trophy_progress
    where user_id=uid and trophy_id=upgrade_row.new_trophy_id for update;
  has_evolved_progress:=found;

  if upgrade_row.source_form='normal' then
    insert into public.bf_player_trophies(user_id,trophy_id,quantity)
      values(uid,upgrade_row.source_trophy_id,1)
      on conflict(user_id,trophy_id) do update set
        quantity=bf_player_trophies.quantity+1,acquired_at=clock_timestamp();
  elsif upgrade_row.source_form='monochrome' then
    insert into public.bf_player_trophies(user_id,trophy_id,quantity,monochrome_quantity)
      values(uid,upgrade_row.source_trophy_id,1,1)
      on conflict(user_id,trophy_id) do update set
        quantity=bf_player_trophies.quantity+1,
        monochrome_quantity=bf_player_trophies.monochrome_quantity+1,
        acquired_at=clock_timestamp();
  else
    insert into public.bf_player_trophies(user_id,trophy_id,quantity,invaluable_quantity)
      values(uid,upgrade_row.source_trophy_id,1,1)
      on conflict(user_id,trophy_id) do update set
        quantity=bf_player_trophies.quantity+1,
        invaluable_quantity=bf_player_trophies.invaluable_quantity+1,
        acquired_at=clock_timestamp();
  end if;

  if evolved_stock.quantity=1 then
    delete from public.bf_player_trophies
      where user_id=uid and trophy_id=upgrade_row.new_trophy_id;
  else
    update public.bf_player_trophies set quantity=quantity-1,acquired_at=clock_timestamp()
      where user_id=uid and trophy_id=upgrade_row.new_trophy_id;
  end if;

  if has_evolved_progress then
    if has_source_progress then
      update public.bf_trophy_wars_trophy_progress set
        wins=greatest(source_progress.wins,evolved_progress.wins),
        gold_unlocked_at=coalesce(source_progress.gold_unlocked_at,evolved_progress.gold_unlocked_at),
        xp_total=greatest(source_progress.xp_total,evolved_progress.xp_total),
        upgrades_used=greatest(source_progress.upgrades_used,evolved_progress.upgrades_used),
        updated_at=clock_timestamp()
      where user_id=uid and trophy_id=upgrade_row.source_trophy_id;
    else
      insert into public.bf_trophy_wars_trophy_progress(
        user_id,trophy_id,wins,gold_unlocked_at,xp_total,upgrades_used
      ) values (
        uid,upgrade_row.source_trophy_id,evolved_progress.wins,evolved_progress.gold_unlocked_at,
        evolved_progress.xp_total,evolved_progress.upgrades_used
      );
    end if;
  end if;
  if not exists(select 1 from public.bf_player_trophies
      where user_id=uid and trophy_id=upgrade_row.new_trophy_id and quantity>0) then
    delete from public.bf_trophy_wars_trophy_progress
      where user_id=uid and trophy_id=upgrade_row.new_trophy_id;
  end if;

  insert into public.bf_wallets(user_id,balance)
    values(uid,refunded)
    on conflict(user_id) do update set
      balance=bf_wallets.balance+refunded,updated_at=clock_timestamp()
    returning balance into remaining;
  insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(uid,'trophy-wars-evolution-revert:'||p_upgrade_request_id::text,
      'trophy_upgrade_refund',refunded,
      jsonb_build_object('upgrade_request_id',p_upgrade_request_id,
        'source_trophy_id',upgrade_row.source_trophy_id,
        'evolved_trophy_id',upgrade_row.new_trophy_id))
    on conflict(user_id,event_key) do nothing;

  update public.bf_trophy_wars_evolution_remake_requests set
    status='cancelled',
    admin_note=coalesce(admin_note,'Evolution reverted before the remake was completed.'),
    updated_at=clock_timestamp()
    where upgrade_request_id=p_upgrade_request_id and status in ('pending','in_progress');

  v_receipt:=jsonb_build_object(
    'status','reverted','already_applied',false,
    'trophy_id',upgrade_row.source_trophy_id,'trophy_name',source_row.name,
    'source_form',upgrade_row.source_form,'coins_refunded',refunded,'coins_remaining',remaining
  );
  update public.bf_trophy_wars_upgrade_requests set
    reverted_at=clock_timestamp(),revert_result=v_receipt
    where request_id=p_upgrade_request_id and user_id=uid and reverted_at is null;
  return v_receipt;
end $$;

create or replace function public.bf_admin_trophy_wars_evolution_remake_requests()
returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',q.id,'upgrade_request_id',q.upgrade_request_id,'user_id',q.user_id,
      'username',p.username,'trophy_id',q.trophy_id,'trophy_name',t.name,
      'trophy_image_path',t.image_path,'source_trophy_name',source.name,
      'custom_prompt',u.custom_prompt,'reason',q.reason,'status',q.status,
      'admin_note',q.admin_note,'created_at',q.created_at
    ) order by q.created_at,q.id),'[]'::jsonb)
    from public.bf_trophy_wars_evolution_remake_requests q
    join public.profiles p on p.id=q.user_id
    join public.bf_trophy_wars_upgrade_requests u on u.request_id=q.upgrade_request_id
    join public.bf_trophy_catalog t on t.id=q.trophy_id
    join public.bf_trophy_catalog source on source.id=u.source_trophy_id
    where q.status in ('pending','in_progress')
  );
end $$;

create or replace function public.bf_admin_trophy_wars_evolution_remake_review(
  p_request_id uuid,
  p_action text,
  p_note text default null
)
returns jsonb
language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare request_row public.bf_trophy_wars_evolution_remake_requests;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  if p_action is null or p_action not in ('start','decline') then raise exception 'Choose a valid remake review action'; end if;
  select * into request_row from public.bf_trophy_wars_evolution_remake_requests
    where id=p_request_id for update;
  if not found then raise exception 'Trophy remake request not found'; end if;
  if request_row.status not in ('pending','in_progress') then
    raise exception 'This remake request is no longer open';
  end if;
  if p_action='decline' and length(trim(coalesce(p_note,'')))<3 then
    raise exception 'Add a short note explaining why the remake was declined';
  end if;
  update public.bf_trophy_wars_evolution_remake_requests set
    status=case when p_action='start' then 'in_progress' else 'declined' end,
    admin_note=case when p_action='decline' then left(trim(p_note),1000)
      else nullif(left(trim(coalesce(p_note,'')),1000),'') end,
    handled_by=auth.uid(),
    updated_at=clock_timestamp()
    where id=p_request_id
    returning * into request_row;
  return jsonb_build_object('id',request_row.id,'status',request_row.status,
    'admin_note',request_row.admin_note);
end $$;

create or replace function public.bf_admin_trophy_wars_evolution_remake_complete(
  p_request_id uuid,
  p_image_path text,
  p_note text default null
)
returns jsonb
language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare
  request_row public.bf_trophy_wars_evolution_remake_requests;
  trophy_row public.bf_trophy_catalog;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  if p_image_path is null or p_image_path !~ '^catalog/[A-Za-z0-9-]+\.(png|jpg|jpeg|webp)$'
    or not exists(select 1 from storage.objects where bucket_id='catalog-art' and name=p_image_path) then
    raise exception 'Upload a valid replacement image before completing this remake';
  end if;
  select * into request_row from public.bf_trophy_wars_evolution_remake_requests
    where id=p_request_id for update;
  if not found then raise exception 'Trophy remake request not found'; end if;
  if request_row.status='completed' then
    select * into trophy_row from public.bf_trophy_catalog where id=request_row.trophy_id;
    if trophy_row.image_path=p_image_path then
      return jsonb_build_object('id',request_row.id,'status','completed','already_applied',true);
    end if;
    raise exception 'This remake request has already been completed';
  end if;
  if request_row.status not in ('pending','in_progress') then
    raise exception 'This remake request is no longer open';
  end if;
  update public.bf_trophy_catalog set image_path=p_image_path,updated_at=clock_timestamp()
    where id=request_row.trophy_id and is_public
      and created_by=request_row.user_id
    returning * into trophy_row;
  if not found then raise exception 'The shared evolved trophy is no longer available'; end if;
  update public.bf_trophy_wars_evolution_remake_requests set
    status='completed',
    admin_note=nullif(left(trim(coalesce(p_note,'')),1000),''),
    handled_by=auth.uid(),
    updated_at=clock_timestamp(),
    completed_at=clock_timestamp()
    where id=p_request_id
    returning * into request_row;
  return jsonb_build_object('id',request_row.id,'status',request_row.status,
    'trophy_id',trophy_row.id,'image_path',trophy_row.image_path);
end $$;

revoke all on function public.bf_trophy_wars_evolution_in_active_match(uuid,uuid),
  public.bf_trophy_wars_evolution_aftercare_state(),
  public.bf_trophy_wars_evolution_remake_submit(uuid,text),
  public.bf_trophy_wars_evolution_revert(uuid),
  public.bf_admin_trophy_wars_evolution_remake_requests(),
  public.bf_admin_trophy_wars_evolution_remake_review(uuid,text,text),
  public.bf_admin_trophy_wars_evolution_remake_complete(uuid,text,text)
  from public,anon,authenticated;
grant execute on function public.bf_trophy_wars_evolution_aftercare_state(),
  public.bf_trophy_wars_evolution_remake_submit(uuid,text),
  public.bf_trophy_wars_evolution_revert(uuid),
  public.bf_admin_trophy_wars_evolution_remake_requests(),
  public.bf_admin_trophy_wars_evolution_remake_review(uuid,text,text),
  public.bf_admin_trophy_wars_evolution_remake_complete(uuid,text,text)
  to authenticated;

commit;
