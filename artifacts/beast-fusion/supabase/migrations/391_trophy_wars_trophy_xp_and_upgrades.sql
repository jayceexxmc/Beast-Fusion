alter table public.bf_trophy_wars_trophy_progress
  add column if not exists xp_total integer not null default 0,
  add column if not exists upgrades_used integer not null default 0;

create table if not exists public.bf_trophy_wars_upgrade_requests (
  request_id uuid primary key,
  user_id uuid not null,
  source_trophy_id uuid not null references public.bf_trophy_catalog(id),
  source_form text not null check (source_form in ('normal','monochrome','invaluable')),
  name text not null,
  custom_prompt text not null,
  status text not null default 'pending' check (status in ('pending','completed','cancelled')),
  new_trophy_id uuid references public.bf_trophy_catalog(id),
  result jsonb,
  created_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz
);
create index if not exists bf_trophy_wars_upgrade_requests_user_status_idx
  on public.bf_trophy_wars_upgrade_requests(user_id,status,created_at desc);
alter table public.bf_trophy_wars_upgrade_requests enable row level security;
revoke all on public.bf_trophy_wars_upgrade_requests from public,anon,authenticated;

create or replace function public.bf_trophy_wars_upgrade_begin(
  p_request_id uuid,
  p_source_trophy_id uuid,
  p_source_form text,
  p_name text,
  p_custom_prompt text
)
returns jsonb language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  existing public.bf_trophy_wars_upgrade_requests;
  pending public.bf_trophy_wars_upgrade_requests;
  source public.bf_trophy_catalog;
  stock public.bf_player_trophies;
  progress public.bf_trophy_wars_trophy_progress;
  balance_now bigint;
begin
  if uid is null then raise exception 'Sign in to upgrade a Trophy Wars trophy'; end if;
  if p_request_id is null or p_source_trophy_id is null then raise exception 'Choose a trophy to upgrade'; end if;
  if p_source_form is null or p_source_form not in ('normal','monochrome','invaluable') then
    raise exception 'Choose a valid trophy copy'; end if;
  if length(trim(coalesce(p_name,''))) not between 1 and 80 then raise exception 'Trophy name must be 1–80 characters'; end if;
  if length(trim(coalesce(p_custom_prompt,''))) not between 8 and 500 then raise exception 'Upgrade prompt must be 8–500 characters'; end if;

  perform pg_advisory_xact_lock(hashtextextended('trophy-wars-upgrade:'||uid::text,0));
  select * into existing from public.bf_trophy_wars_upgrade_requests
    where request_id=p_request_id and user_id=uid for update;
  if found then
    if existing.status='completed' then
      return jsonb_build_object('status','completed','result',existing.result);
    elsif existing.status='cancelled' then
      raise exception 'This upgrade was cancelled. Start a new request';
    end if;
    if existing.source_trophy_id<>p_source_trophy_id or existing.source_form<>p_source_form
      or existing.name<>trim(p_name) or existing.custom_prompt<>trim(p_custom_prompt) then
      raise exception 'Retry this upgrade with the same name and prompt';
    end if;
    select c.* into source from public.bf_trophy_catalog c where c.id=existing.source_trophy_id;
    return jsonb_build_object(
      'status','pending','request_id',existing.request_id,'source_trophy_id',existing.source_trophy_id,
      'source_form',existing.source_form,'source_name',source.name,'source_image_path',source.image_path,
      'name',existing.name,'custom_prompt',existing.custom_prompt
    );
  end if;

  select * into pending from public.bf_trophy_wars_upgrade_requests
    where user_id=uid and status='pending' order by created_at desc limit 1 for update;
  if found then raise exception 'Finish or cancel your pending trophy upgrade first'; end if;

  select * into source from public.bf_trophy_catalog where id=p_source_trophy_id;
  if not found then raise exception 'Trophy not found'; end if;
  select * into stock from public.bf_player_trophies
    where user_id=uid and trophy_id=p_source_trophy_id for update;
  if not found or stock.quantity<=0 then raise exception 'You no longer own this trophy'; end if;
  if p_source_form='normal' and stock.quantity-stock.invaluable_quantity-stock.monochrome_quantity<=0 then
    raise exception 'You do not have a normal copy of this trophy'; end if;
  if p_source_form='monochrome' and stock.monochrome_quantity<=0 then
    raise exception 'You do not have a Monochrome copy of this trophy'; end if;
  if p_source_form='invaluable' and stock.invaluable_quantity<=0 then
    raise exception 'You do not have an Invaluable copy of this trophy'; end if;

  select * into progress from public.bf_trophy_wars_trophy_progress
    where user_id=uid and trophy_id=p_source_trophy_id;
  if not found or progress.xp_total < (progress.upgrades_used+1)*1000 then
    raise exception 'This trophy needs 10 more levels before it can be upgraded'; end if;
  select balance into balance_now from public.bf_wallets where user_id=uid;
  if coalesce(balance_now,0)<1000 then raise exception 'You need 1,000 coins to upgrade this trophy'; end if;

  insert into public.bf_trophy_wars_upgrade_requests(
    request_id,user_id,source_trophy_id,source_form,name,custom_prompt
  ) values (
    p_request_id,uid,p_source_trophy_id,p_source_form,trim(p_name),trim(p_custom_prompt)
  );
  return jsonb_build_object(
    'status','pending','request_id',p_request_id,'source_trophy_id',p_source_trophy_id,
    'source_form',p_source_form,'source_name',source.name,'source_image_path',source.image_path,
    'name',trim(p_name),'custom_prompt',trim(p_custom_prompt)
  );
end $$;

create or replace function public.bf_trophy_wars_upgrade_complete(
  p_request_id uuid,
  p_image_path text
)
returns jsonb language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  request_row public.bf_trophy_wars_upgrade_requests;
  source_stock public.bf_player_trophies;
  progress public.bf_trophy_wars_trophy_progress;
  new_id uuid;
  remaining bigint;
  trophy_result jsonb;
begin
  if uid is null then raise exception 'Sign in to complete a Trophy Wars upgrade'; end if;
  select * into request_row from public.bf_trophy_wars_upgrade_requests
    where request_id=p_request_id and user_id=uid for update;
  if not found then raise exception 'Trophy upgrade request not found'; end if;
  if request_row.status='completed' then return request_row.result; end if;
  if request_row.status<>'pending' then raise exception 'This trophy upgrade is no longer active'; end if;
  if p_image_path <> 'custom-trophies/'||uid::text||'/trophy-upgrade-'||p_request_id::text||'.jpg'
    or not exists(select 1 from storage.objects where bucket_id='catalog-art' and name=p_image_path) then
    raise exception 'Generated trophy art is missing; retry the upgrade';
  end if;

  perform 1 from public.bf_wallets where user_id=uid and balance>=1000 for update;
  if not found then raise exception 'You need 1,000 coins to finish this trophy upgrade'; end if;
  select * into source_stock from public.bf_player_trophies
    where user_id=uid and trophy_id=request_row.source_trophy_id for update;
  if not found or source_stock.quantity<=0 then raise exception 'You no longer own this trophy'; end if;
  if request_row.source_form='normal'
    and source_stock.quantity-source_stock.invaluable_quantity-source_stock.monochrome_quantity<=0 then
    raise exception 'You no longer have a normal copy of this trophy'; end if;
  if request_row.source_form='monochrome' and source_stock.monochrome_quantity<=0 then
    raise exception 'You no longer have a Monochrome copy of this trophy'; end if;
  if request_row.source_form='invaluable' and source_stock.invaluable_quantity<=0 then
    raise exception 'You no longer have an Invaluable copy of this trophy'; end if;
  select * into progress from public.bf_trophy_wars_trophy_progress
    where user_id=uid and trophy_id=request_row.source_trophy_id for update;
  if not found or progress.xp_total < (progress.upgrades_used+1)*1000 then
    raise exception 'This trophy needs 10 more levels before it can be upgraded'; end if;

  update public.bf_wallets set balance=balance-1000,updated_at=clock_timestamp()
    where user_id=uid and balance>=1000 returning balance into remaining;
  if not found then raise exception 'You need 1,000 coins to finish this trophy upgrade'; end if;
  insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(uid,'trophy-wars-upgrade:'||p_request_id::text,'trophy_upgrade',-1000,
      jsonb_build_object('source_trophy_id',request_row.source_trophy_id,'name',request_row.name));

  if request_row.source_form='normal' then
    update public.bf_player_trophies set quantity=quantity-1
      where user_id=uid and trophy_id=request_row.source_trophy_id;
  elsif request_row.source_form='monochrome' then
    update public.bf_player_trophies set quantity=quantity-1,monochrome_quantity=monochrome_quantity-1
      where user_id=uid and trophy_id=request_row.source_trophy_id;
  else
    update public.bf_player_trophies set quantity=quantity-1,invaluable_quantity=invaluable_quantity-1
      where user_id=uid and trophy_id=request_row.source_trophy_id;
  end if;
  delete from public.bf_player_trophies
    where user_id=uid and trophy_id=request_row.source_trophy_id and quantity<=0;

  insert into public.bf_trophy_catalog(name,image_path,active,is_public,owner_id,created_by)
    values(request_row.name,p_image_path,true,true,null,uid)
    returning id into new_id;
  insert into public.bf_player_trophies(user_id,trophy_id,quantity)
    values(uid,new_id,1);
  insert into public.bf_trophy_wars_trophy_progress(user_id,trophy_id,wins,xp_total,upgrades_used)
    values(uid,new_id,0,progress.xp_total,progress.upgrades_used+1);
  if not exists(select 1 from public.bf_player_trophies
      where user_id=uid and trophy_id=request_row.source_trophy_id and quantity>0) then
    delete from public.bf_trophy_wars_trophy_progress
      where user_id=uid and trophy_id=request_row.source_trophy_id;
  end if;

  trophy_result:=jsonb_build_object(
    'trophy',jsonb_build_object('id',new_id,'name',request_row.name,'image_path',p_image_path,
      'xp_total',progress.xp_total,'level',1+(progress.xp_total/100),'upgrades_used',progress.upgrades_used+1),
    'coins_spent',1000,'coins_remaining',remaining
  );
  update public.bf_trophy_wars_upgrade_requests
    set status='completed',new_trophy_id=new_id,result=trophy_result,completed_at=clock_timestamp()
    where request_id=p_request_id and user_id=uid;
  return trophy_result;
end $$;

create or replace function public.bf_trophy_wars_upgrade_cancel(p_request_id uuid)
returns boolean language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid(); changed integer;
begin
  if uid is null then raise exception 'Sign in to cancel a Trophy Wars upgrade'; end if;
  update public.bf_trophy_wars_upgrade_requests set status='cancelled'
    where request_id=p_request_id and user_id=uid and status='pending';
  get diagnostics changed=row_count;
  return changed=1;
end $$;

do $migration$
declare
  definition text;
  old_progress text;
  new_progress text;
  old_match text;
  new_match text;
  old_attack text;
  new_attack text;
begin
  definition:=pg_get_functiondef('public.bf_trophy_wars_state()'::regprocedure);
  old_progress:=$old$'trophy_id',trophy_id,'wins',wins,'gold_unlocked_at',gold_unlocked_at$old$;
  new_progress:=$new$'trophy_id',trophy_id,'wins',wins,'gold_unlocked_at',gold_unlocked_at,
      'xp_total',xp_total,'upgrades_used',upgrades_used$new$;
  if position(new_progress in definition)=0 then
    if position(old_progress in definition)=0 then raise exception 'Unexpected Trophy Wars progress projection'; end if;
    definition:=replace(definition,old_progress,new_progress);
  end if;
  old_match:=$old$    'match',case when match_row.id is null then null else jsonb_build_object($old$;
  new_match:=$new$    'pending_upgrade',(select jsonb_build_object(
      'request_id',request_id,'source_trophy_id',source_trophy_id,'source_form',source_form,
      'name',name,'custom_prompt',custom_prompt,'status',status)
      from public.bf_trophy_wars_upgrade_requests
      where user_id=uid and status='pending' order by created_at desc limit 1),
    'match',case when match_row.id is null then null else jsonb_build_object($new$;
  if position(new_match in definition)=0 then
    if position(old_match in definition)=0 then raise exception 'Unexpected Trophy Wars state response'; end if;
    definition:=replace(definition,old_match,new_match);
  end if;
  execute definition;

  definition:=pg_get_functiondef('public.bf_trophy_wars_apply_attack(jsonb,text,text,text)'::regprocedure);
  old_attack:=$old$      if side='south' then
        stats_value:=jsonb_set(stats_value,'{south,base_hits}',
          to_jsonb(coalesce((stats_value->'south'->>'base_hits')::integer,0)+1),true);
      end if;$old$;
  new_attack:=$new$      if side='south' then
        stats_value:=jsonb_set(stats_value,'{south,base_hits}',
          to_jsonb(coalesce((stats_value->'south'->>'base_hits')::integer,0)+1),true);
        select coalesce(jsonb_agg(
          case when value->>'id'=p_attacker_id
            then value||jsonb_build_object('base_hits',coalesce((value->>'base_hits')::integer,0)+1)
            else value end order by ordinal
        ),'[]'::jsonb) into piece_list
        from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) with ordinality as items(value,ordinal);
        p_state:=jsonb_set(p_state,'{pieces}',piece_list,true);
      end if;$new$;
  if position(new_attack in definition)=0 then
    if position(old_attack in definition)=0 then raise exception 'Unexpected Trophy Wars base attack implementation'; end if;
    definition:=replace(definition,old_attack,new_attack);
  end if;
  execute definition;
end $migration$;

create or replace function public.bf_trophy_wars_award_piece_xp()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare
  piece jsonb;
  owner_id uuid;
  match_owner uuid:=new.user_id;
  left_user uuid:=nullif(new.state->>'co_op_left_user_id','')::uuid;
  won boolean;
  earned integer;
  trophy_id uuid;
begin
  if old.status='completed' or new.status<>'completed' then return new; end if;
  for piece in select item from jsonb_array_elements(coalesce(new.state->'pieces','[]'::jsonb)) as items(item)
    where item->>'side'='south'
  loop
    trophy_id:=nullif(piece->>'trophy_id','')::uuid;
    owner_id:=coalesce(nullif(piece->>'owner_user_id','')::uuid,match_owner);
    if trophy_id is null then continue; end if;
    won:=(new.state->>'winner'='south' and (left_user is null or owner_id<>left_user));
    earned:=(case when won then 30 else 10 end)
      +5*greatest(0,coalesce((piece->>'knockouts')::integer,0))
      +10*greatest(0,coalesce((piece->>'base_hits')::integer,0));
    insert into public.bf_trophy_wars_trophy_progress(user_id,trophy_id,wins,xp_total)
      values(owner_id,trophy_id,0,earned)
      on conflict(user_id,trophy_id) do update set
        xp_total=public.bf_trophy_wars_trophy_progress.xp_total+excluded.xp_total,
        updated_at=clock_timestamp();
  end loop;
  return new;
end $$;
drop trigger if exists bf_trophy_wars_award_piece_xp on public.bf_trophy_wars_matches;
create trigger bf_trophy_wars_award_piece_xp
  after update of status on public.bf_trophy_wars_matches
  for each row execute function public.bf_trophy_wars_award_piece_xp();

revoke all on function public.bf_trophy_wars_upgrade_begin(uuid,uuid,text,text,text),
  public.bf_trophy_wars_upgrade_complete(uuid,text),public.bf_trophy_wars_upgrade_cancel(uuid),
  public.bf_trophy_wars_award_piece_xp() from public,anon,authenticated;
grant execute on function public.bf_trophy_wars_upgrade_begin(uuid,uuid,text,text,text),
  public.bf_trophy_wars_upgrade_complete(uuid,text),public.bf_trophy_wars_upgrade_cancel(uuid)
  to authenticated;
