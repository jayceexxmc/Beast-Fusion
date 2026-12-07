begin;
alter table public.bf_coin_events drop constraint bf_coin_events_kind_check;
alter table public.bf_coin_events add constraint bf_coin_events_kind_check
 check(kind in('match','level','hourly','daily','crate','minigame','care','admin'));
create table public.bf_admin_adjustments (
 id uuid primary key default gen_random_uuid(),
 actor_id uuid references auth.users(id) on delete set null,actor_username text not null,
 target_id uuid references auth.users(id) on delete set null,
 request_id uuid not null,action text not null check(action in('grant_resources','grant_card','rename')),
 reason text not null check(length(reason) between 3 and 240),payload jsonb not null,
 "before" jsonb not null,"after" jsonb not null,created_at timestamptz not null default now(),
 unique(actor_id,request_id)
);
create index bf_admin_adjustments_target on public.bf_admin_adjustments(target_id,created_at desc);
alter table public.bf_admin_adjustments enable row level security;
revoke all on public.bf_admin_adjustments from public,anon,authenticated;

-- Only this checked server RPC can authorize a no-cost fusion restoration.
-- Ordinary fusion creation, including by admins, continues to spend a cell.
do $$ declare definition text;anchor text;begin
 definition:=pg_get_functiondef('public.bf_spend_fusion_cell()'::regprocedure);
 anchor:='if new.category=''Fusion'' and auth.uid() is not null then';
 if position(anchor in definition)=0 then raise exception 'Unexpected fusion cell guard'; end if;
 execute replace(definition,anchor,'if new.category=''Fusion'' and auth.uid() is not null
  and not (public.bf_is_admin() and coalesce(current_setting(''bf.admin_restore_target'',true),'''')=new.owner_id::text) then');
end $$;

create function public.bf_admin_player_summary(p_uid uuid) returns jsonb
language sql security definer set search_path=public,pg_temp as $$
 select to_jsonb(p)||jsonb_build_object('coins',coalesce(w.balance,0),
  'food',coalesce(c.food,5),'fusion_cells',coalesce(c.fusion_cells,0),
  'collection_size',(select count(*) from public.cards where owner_id=p.id),
  'copies',(select coalesce(sum(copies),0) from public.cards where owner_id=p.id))
 from public.profiles p left join public.bf_wallets w on w.user_id=p.id
 left join public.bf_care_wallets c on c.user_id=p.id where p.id=p_uid
$$;
create function public.bf_admin_players(p_search text default '',p_page integer default 0) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare results jsonb;n integer;q text:=left(trim(coalesce(p_search,'')),100);pg integer:=greatest(coalesce(p_page,0),0);
begin
 if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
 select count(*) into n from public.profiles where q='' or position(lower(q) in lower(username))>0 or id::text=q;
 select coalesce(jsonb_agg(public.bf_admin_player_summary(id) order by lower(username),id),'[]') into results
 from (select id,username from public.profiles where q='' or position(lower(q) in lower(username))>0 or id::text=q
  order by lower(username),id limit 20 offset pg*20) players;
 return jsonb_build_object('players',results,'total',n,'page',pg+1,'page_size',20);
end $$;
create function public.bf_admin_player_detail(p_uid uuid,p_search text default '',p_page integer default 0) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare player jsonb;inventory jsonb;history jsonb;n integer;q text:=left(trim(coalesce(p_search,'')),100);pg integer:=greatest(coalesce(p_page,0),0);
begin
 if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
 player:=public.bf_admin_player_summary(p_uid);
 if player is null then raise exception 'Player not found'; end if;
 select count(*) into n from public.cards where owner_id=p_uid and
  (q='' or position(lower(q) in lower(coalesce(shared_name,name)))>0);
 select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('name',coalesce(c.shared_name,c.name)) order by c.created_at desc,c.id),'[]')
 into inventory from (select * from public.cards where owner_id=p_uid and
  (q='' or position(lower(q) in lower(coalesce(shared_name,name)))>0) order by created_at desc,id limit 40 offset pg*40) c;
 select coalesce(jsonb_agg(to_jsonb(a) order by created_at desc,id),'[]') into history
 from (select * from public.bf_admin_adjustments where target_id=p_uid order by created_at desc,id limit 30) a;
 return jsonb_build_object('player',player,'cards',inventory,'cards_total',n,'page',pg+1,'page_size',40,'audit',history);
end $$;

create function public.bf_admin_player_adjust(p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare actor uuid:=auth.uid();target uuid;req uuid;why text;old_state jsonb;new_state jsonb;
 receipt public.bf_admin_adjustments;coin_amount integer;food_amount integer;cell_amount integer;qty integer;
 template jsonb;key text;owned public.cards;parent_ids jsonb:='[]';ingredient jsonb;parent uuid;uname text;room record;
begin
 if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
 if p_action not in('grant_resources','grant_card','rename') or p_action is null then raise exception 'Unknown support action'; end if;
 target:=(p_payload->>'target_id')::uuid;req:=(p_payload->>'request_id')::uuid;why:=trim(coalesce(p_payload->>'reason',''));
 if target is null or req is null or length(why) not between 3 and 240 then raise exception 'Player, receipt and a 3–240 character reason are required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('admin-receipt:'||actor||':'||req,0));
 select * into receipt from public.bf_admin_adjustments where actor_id=actor and request_id=req;
 if receipt.id is not null then
  if receipt.action<>p_action or receipt.payload<>(p_payload-'request_id') then raise exception 'This receipt belongs to a different adjustment'; end if;
  return jsonb_build_object('player',public.bf_admin_player_summary(target),'adjustment',to_jsonb(receipt),'already_applied',true);
 end if;
 if not exists(select 1 from public.profiles where id=target) then raise exception 'Player not found'; end if;
 if p_action='grant_card' and p_payload->>'source'='catalog' and p_payload->>'identity' like 'fusion:%' then
  perform pg_advisory_xact_lock(hashtextextended('fusion-recipe:'||(p_payload->>'identity'),0));
 end if;
 -- Never hold a profile/wallet lock while waiting for an active game's locks.
 if p_action='rename' then
  perform 1 from public.bf_matches where room_id in(select room_id from public.bf_seats where user_id=target)
   and state<>'completed' order by id for update;
  perform 1 from public.bf_rooms where id in(select room_id from public.bf_seats where user_id=target)
   and status in('waiting','active') order by id for update;
  perform 1 from public.bf_mini_rooms where id in(select room_id from public.bf_mini_seats where user_id=target)
   order by id for update;
 else
  perform pg_advisory_xact_lock(hashtextextended('economy:'||target,0));
  insert into public.bf_wallets(user_id) values(target) on conflict do nothing;
  perform 1 from public.bf_wallets where user_id=target for update;
  insert into public.bf_care_wallets(user_id) values(target) on conflict do nothing;
  perform 1 from public.bf_care_wallets where user_id=target for update;
 end if;
 old_state:=public.bf_admin_player_summary(target);
 if p_action='grant_resources' then
  if coalesce(p_payload->>'coins','0')!~'^[0-9]{1,7}$' or coalesce(p_payload->>'food','0')!~'^[0-9]{1,7}$'
   or coalesce(p_payload->>'fusion_cells','0')!~'^[0-9]{1,7}$' then raise exception 'Resource grants must be whole nonnegative numbers'; end if;
  coin_amount:=coalesce((p_payload->>'coins')::integer,0);food_amount:=coalesce((p_payload->>'food')::integer,0);
  cell_amount:=coalesce((p_payload->>'fusion_cells')::integer,0);
  if coin_amount>1000000 or food_amount>100000 or cell_amount>100000 or coin_amount+food_amount+cell_amount=0 then
   raise exception 'Grant at least one resource; maximum 1,000,000 coins or 100,000 food/cells per adjustment'; end if;
  if coin_amount>0 then perform public.bf_credit_coins(target,'admin:'||actor||':'||req,'admin',coin_amount,
   jsonb_build_object('admin_id',actor,'reason',why)); end if;
  update public.bf_care_wallets set food=food+food_amount,fusion_cells=fusion_cells+cell_amount where user_id=target;
 elsif p_action='grant_card' then
  if coalesce(p_payload->>'copies','')!~'^[0-9]{1,2}$' then raise exception 'Choose 1 to 99 copies'; end if;
  qty:=(p_payload->>'copies')::integer;
  if qty not between 1 and 99 then raise exception 'Choose 1 to 99 copies'; end if;
  if p_payload->>'source'='owned' then
   select * into owned from public.cards where id=(p_payload->>'card_id')::uuid and owner_id=target for update;
   if owned.id is null then raise exception 'That card does not belong to this player'; end if;
  elsif p_payload->>'source'='catalog' then
   key:=p_payload->>'identity';
   if key like 'animal:%' then
    select to_jsonb(a) into template from public.bf_animal_catalog a where 'animal:'||a.id::text=key;
   else
    select to_jsonb(s) into template from public.bf_starter_species s where identity=key;
    if template is null then select to_jsonb(d) into template from public.bf_discoveries d where identity=key and kind='fusion'; end if;
   end if;
   if template is null then raise exception 'Catalog card not found'; end if;
   select * into owned from public.cards where owner_id=target and discovery_identity=key order by created_at,id limit 1 for update;
  else raise exception 'Choose a catalog card or this player''s own card'; end if;
  if owned.id is not null then
   if owned.copies+qty>99 then raise exception 'A card can hold at most 99 owned copies'; end if;
   update public.cards set copies=copies+qty where id=owned.id;
  else
   if template->>'kind'='fusion' then
    for ingredient in select value from jsonb_array_elements(template->'recipe'->'ingredients') loop
     select id into parent from public.cards where owner_id=target and discovery_identity=ingredient->>'identity' order by created_at,id limit 1;
     if parent is null then raise exception 'Restore missing ingredient "%" before granting this fusion',ingredient->>'name'; end if;
     parent_ids:=parent_ids||jsonb_build_array(parent::text);
    end loop;
   end if;
   perform set_config('bf.admin_restore_target',target::text,true);
   insert into public.cards(owner_id,name,element,secondary_element,power,category,rarity,source_catalog_id,discovery_identity,
    species,art_seed,description,recipe,copies,fusion_duplicate_confirmed)
    values(target,template->>'name',template->>'element',template->>'secondary_element',(template->>'power')::integer,
     case when template->>'kind'='fusion' then 'Fusion' else 'Animal' end,coalesce(template->>'rarity','common'),
     case when key like 'animal:%' then (template->>'id')::uuid else null end,key,
     coalesce(template->>'species',template->>'name'),coalesce((template->>'art_seed')::integer,public.bf_random_int(2147483647)),
     coalesce(template->>'description','Restored by player support. Power and rarity are unchanged.'),
     case when template->>'kind'='fusion' then jsonb_build_object('parents',parent_ids) else null end,qty,true);
   perform set_config('bf.admin_restore_target','',true);
  end if;
 else
  uname:=trim(coalesce(p_payload->>'username',''));
  if length(uname) not between 3 and 24 or uname!~'^[A-Za-z0-9_ -]+$' then raise exception 'Use 3–24 letters, numbers, spaces, underscores or hyphens'; end if;
  begin update public.profiles set username=uname where id=target;
  exception when unique_violation then raise exception 'That username is already in use'; end;
  update public.bf_discoveries set founder_username=uname where founder_id=target;
  update public.bf_seats set username=uname where user_id=target;
  update public.bf_mini_seats set username=uname where user_id=target;
  for room in select r.id from public.bf_mini_rooms r where exists(select 1 from public.bf_mini_seats s where s.room_id=r.id and s.user_id=target)
   order by r.id loop
   update public.bf_mini_rooms r set state=case when jsonb_typeof(r.state->'players')='array' then
    jsonb_set(r.state,'{players}',(select jsonb_agg(case when exists(select 1 from public.bf_mini_seats s
     where s.room_id=r.id and s.user_id=target and s.seat=(p.value->>'seat')::integer)
     then p.value||jsonb_build_object('name',uname) else p.value end order by p.n)
     from jsonb_array_elements(r.state->'players') with ordinality p(value,n))) else r.state end,
    version=version+1,updated_at=clock_timestamp() where r.id=room.id;
   insert into public.bf_mini_events(room_id,version) select id,version from public.bf_mini_rooms where id=room.id;
  end loop;
  update public.bf_rooms set version=version+1 where id in(select room_id from public.bf_seats where user_id=target)
   and status in('waiting','active');
 end if;
 new_state:=public.bf_admin_player_summary(target);
 insert into public.bf_admin_adjustments(actor_id,actor_username,target_id,request_id,action,reason,payload,"before","after")
 values(actor,(select username from public.profiles where id=actor),target,req,p_action,why,p_payload-'request_id',old_state,new_state)
 returning * into receipt;
 return jsonb_build_object('player',new_state,'adjustment',to_jsonb(receipt),'already_applied',false);
end $$;
revoke all on function public.bf_admin_player_summary(uuid),public.bf_admin_players(text,integer),
 public.bf_admin_player_detail(uuid,text,integer),public.bf_admin_player_adjust(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_admin_players(text,integer),public.bf_admin_player_detail(uuid,text,integer),
 public.bf_admin_player_adjust(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
