begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

alter table public.bf_fakimal_pack_purchases
  drop constraint if exists bf_fakimal_pack_purchases_cost_check;
alter table public.bf_fakimal_pack_purchases
  add constraint bf_fakimal_pack_purchases_cost_check check(cost>=0);

create table public.bf_fakimal_rogue_progress (
  user_id uuid primary key references auth.users(id) on delete cascade,
  total_rp_earned bigint not null default 0 check(total_rp_earned>=0),
  rp_toward_pack integer not null default 0 check(rp_toward_pack between 0 and 999),
  packs_ready bigint not null default 0 check(packs_ready>=0),
  updated_at timestamptz not null default clock_timestamp()
);
create table public.bf_fakimal_rogue_progress_events (
  user_id uuid not null references auth.users(id) on delete cascade,
  event_key text not null,
  amount bigint not null check(amount>0),
  created_at timestamptz not null default clock_timestamp(),
  primary key(user_id,event_key)
);
alter table public.bf_fakimal_rogue_progress enable row level security;
alter table public.bf_fakimal_rogue_progress_events enable row level security;
revoke all on public.bf_fakimal_rogue_progress,public.bf_fakimal_rogue_progress_events
  from public,anon,authenticated;

-- Carry forward net RP earnings from completed Rogue Runs. Point spending is
-- intentionally absent from the RP reward ledger, so it does not erase progress.
-- Ignore turn rewards for unfinished or forfeited battles.
with earned as (
  select r.user_id,greatest(0,sum(e.amount))::bigint total
  from public.bf_complex_roguelite_runs r
  join public.bf_complex_roguelite_rp_events e on e.run_id=r.id
  where e.event_key not like 'forfeit:%'
    and (
      e.event_key not like 'turn:%'
      or exists(
        select 1 from public.bf_complex_matches m
        where m.id::text=split_part(e.event_key,':',2)
          and m.status='complete'
      )
    )
  group by r.user_id
)
insert into public.bf_fakimal_rogue_progress(user_id,total_rp_earned,rp_toward_pack,packs_ready)
select user_id,total,(total%1000)::integer,(total/1000)::bigint
from earned where total>0
on conflict(user_id) do nothing;
insert into public.bf_fakimal_rogue_progress_events(user_id,event_key,amount)
select user_id,'historical-backfill:723',total_rp_earned
from public.bf_fakimal_rogue_progress
where total_rp_earned>0
on conflict(user_id,event_key) do nothing;

create function public.bf_fakimal_record_rogue_rp(p_user uuid,p_event text,p_amount integer)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_current integer; v_total bigint;
begin
  if p_user is null or p_event is null or length(p_event)>240 or p_amount is null or p_amount<=0 then
    return;
  end if;
  insert into public.bf_fakimal_rogue_progress(user_id) values(p_user) on conflict do nothing;
  select rp_toward_pack into v_current
    from public.bf_fakimal_rogue_progress where user_id=p_user for update;
  insert into public.bf_fakimal_rogue_progress_events(user_id,event_key,amount)
    values(p_user,p_event,p_amount) on conflict do nothing;
  if not found then return; end if;
  v_total:=v_current::bigint+p_amount;
  update public.bf_fakimal_rogue_progress set
    total_rp_earned=total_rp_earned+p_amount,
    rp_toward_pack=(v_total%1000)::integer,
    packs_ready=packs_ready+(v_total/1000),
    updated_at=clock_timestamp()
  where user_id=p_user;
end $$;

do $award_points_progress_723$
declare v_definition text; v_old text; v_new text; v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_award_points(uuid,integer,text)'::regprocedure)
    into v_definition;
  if v_definition is null then raise exception 'The Rogue Run RP award function was not found.'; end if;
  if strpos(v_definition,'fakimal_progress_award_723')=0 then
    v_old:='declare current_rp integer;';
    v_new:=v_old||' v_user uuid;';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely add Fakimal progress to Rogue Run RP awards.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$anchor$  update public.bf_complex_roguelite_runs set rogue_points=greatest(0,rogue_points+p_amount),
    updated_at=clock_timestamp() where id=p_run returning rogue_points into current_rp;$anchor$;
    v_new:=v_old||chr(10)||
      '  -- fakimal_progress_award_723: count settled, non-turn RP awards across runs.'||chr(10)||
      '  if p_amount>0 and p_reason not like ''turn:%'' then'||chr(10)||
      '    select user_id into v_user from public.bf_complex_roguelite_runs where id=p_run;'||chr(10)||
      '    perform public.bf_fakimal_record_rogue_rp(v_user,''award:''||p_run::text||'':''||p_reason,p_amount);'||chr(10)||
      '  end if;';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely connect settled Rogue Run RP awards to Fakimal progress.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  end if;
end
$award_points_progress_723$;

do $settled_turn_progress_723$
declare v_definition text; v_old text; v_new text; v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then raise exception 'The Rogue Run settlement function was not found.'; end if;
  if strpos(v_definition,'fakimal_progress_turn_settlement_723')=0 then
    v_old:=$anchor$  if points_earned>0 then summary:=summary||' +'||points_earned::text||' RP.'; end if;$anchor$;
    v_new:=$replacement$  -- fakimal_progress_turn_settlement_723: count battle RP only after a completed match.
  perform public.bf_fakimal_record_rogue_rp(
    r.user_id,'settled-turn-rp:'||p_match::text,
    coalesce((select sum(e.amount)::integer from public.bf_complex_roguelite_rp_events e
      where e.run_id=r.id and e.event_key like 'turn:'||p_match::text||':%' and e.amount>0),0));
  if points_earned>0 then summary:=summary||' +'||points_earned::text||' RP.'; end if;$replacement$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely defer battle RP progress until settlement.'; end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$settled_turn_progress_723$;

create or replace function public.bf_fakimal_shop_state()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_uid uuid:=auth.uid();
begin
  if v_uid is null then raise exception 'Sign in to view Fakimal packs.'; end if;
  return jsonb_build_object(
    'denominator',coalesce((select denominator from public.bf_fakimal_pack_odds where user_id=v_uid),7777),
    'regular_available',(select count(*) from public.bf_fakimal_catalog f
      where f.rarity<>'one_of_one' and f.complex_ability_id is not null
        and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
        and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id)),
    'unique_available',(select count(*) from public.bf_fakimal_catalog f
      where f.rarity='one_of_one' and f.complex_ability_id is not null
        and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
        and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id)),
    'balances',jsonb_build_object(
      'coins',coalesce((select balance from public.bf_wallets where user_id=v_uid),0),
      'medals',coalesce((select balance from public.bf_care_decathlon_medals where user_id=v_uid),0),
      'gems',coalesce((select balance from public.bf_trophy_wars_gems where user_id=v_uid),0),
      'rp',coalesce((select rogue_points from public.bf_complex_roguelite_runs
        where user_id=v_uid and status='active' order by created_at desc limit 1),0)),
    'prices',jsonb_build_object('coins',10000,'medals',500,'gems',100,'rp',0),
    'roguelite_progress',jsonb_build_object(
      'total_rp_earned',coalesce((select total_rp_earned from public.bf_fakimal_rogue_progress where user_id=v_uid),0),
      'rp_toward_pack',coalesce((select rp_toward_pack from public.bf_fakimal_rogue_progress where user_id=v_uid),0),
      'packs_ready',coalesce((select packs_ready from public.bf_fakimal_rogue_progress where user_id=v_uid),0)),
    'last_purchase',(select to_jsonb(p)-'user_id' from public.bf_fakimal_pack_purchases p
      where p.user_id=v_uid order by p.created_at desc,p.request_id desc limit 1)
  );
end $$;

create or replace function public.bf_buy_fakimal_pack(p_request uuid,p_currency text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_uid uuid:=auth.uid(); v_purchase public.bf_fakimal_pack_purchases;
  v_run public.bf_complex_roguelite_runs; v_fakimal public.bf_fakimal_catalog;
  v_card public.cards; v_cost integer; v_denominator integer; v_next integer;
  v_packs_ready bigint;
  v_jackpot boolean:=false; v_card_json jsonb;
begin
  if v_uid is null then raise exception 'Sign in to buy a Fakimal pack.'; end if;
  if p_request is null or p_currency is null or p_currency not in ('coins','medals','gems','rp') then
    raise exception 'Choose a valid Fakimal pack payment.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fakimal-request:'||v_uid::text||':'||p_request::text,704));
  select * into v_purchase from public.bf_fakimal_pack_purchases
    where user_id=v_uid and request_id=p_request;
  if found then
    if v_purchase.currency<>p_currency then raise exception 'This purchase used a different currency.'; end if;
    return jsonb_build_object('state',public.bf_fakimal_shop_state(),'purchase',to_jsonb(v_purchase)-'user_id');
  end if;

  -- Keep the existing run -> wallet -> account-state lock order. A ready pack
  -- can be claimed between battles or after a run, but not during a live battle.
  if p_currency='rp' then
    select * into v_run from public.bf_complex_roguelite_runs
      where user_id=v_uid and status='active' order by created_at desc limit 1 for update;
    if v_run.id is not null and exists(select 1 from public.bf_complex_matches m
      where m.roguelite_run_id=v_run.id and m.status not in ('complete','completed','cancelled')) then
      raise exception 'Finish your current battle before claiming this pack.';
    end if;
  end if;
  insert into public.bf_wallets(user_id) values(v_uid) on conflict do nothing;
  perform 1 from public.bf_wallets where user_id=v_uid for update;

  if p_currency='rp' then
    select packs_ready into v_packs_ready from public.bf_fakimal_rogue_progress
      where user_id=v_uid for update;
    if not found or v_packs_ready<1 then
      raise exception 'Earn 1,000 Rogue Points across Rogue Runs to unlock a Fakimal pack.';
    end if;
    update public.bf_fakimal_rogue_progress
      set packs_ready=packs_ready-1,updated_at=clock_timestamp() where user_id=v_uid;
  end if;

  insert into public.bf_fakimal_pack_odds(user_id) values(v_uid) on conflict do nothing;
  select denominator into v_denominator from public.bf_fakimal_pack_odds where user_id=v_uid for update;
  select * into v_fakimal from public.bf_fakimal_catalog f
  where f.rarity<>'one_of_one' and f.complex_ability_id is not null
    and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
    and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id)
  order by random() limit 1 for update of f;
  if not found then raise exception 'Ordinary-rarity Fakimals have not been added yet. You have not been charged.'; end if;

  v_cost:=case p_currency when 'coins' then 10000 when 'medals' then 500 when 'gems' then 100 else 0 end;
  if p_currency='coins' then
    update public.bf_wallets set balance=balance-v_cost,updated_at=clock_timestamp()
      where user_id=v_uid and balance>=v_cost;
  elsif p_currency='medals' then
    update public.bf_care_decathlon_medals set balance=balance-v_cost,updated_at=clock_timestamp()
      where user_id=v_uid and balance>=v_cost;
  elsif p_currency='gems' then
    update public.bf_trophy_wars_gems set balance=balance-v_cost,updated_at=clock_timestamp()
      where user_id=v_uid and balance>=v_cost;
  end if;
  if p_currency<>'rp' and not found then raise exception 'You do not have enough % for this pack.',p_currency; end if;

  if public.bf_random_int(v_denominator)=0 then
    for v_card_json in
      select jsonb_build_object('id',f.id) from public.bf_fakimal_catalog f
      where f.rarity='one_of_one' and f.complex_ability_id is not null
        and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
        and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id)
      order by random()
    loop
      perform 1 from public.bf_fakimal_catalog where id=(v_card_json->>'id')::uuid for update;
      if not exists(select 1 from public.bf_fakimal_unique_claims where catalog_id=(v_card_json->>'id')::uuid) then
        select * into v_fakimal from public.bf_fakimal_catalog where id=(v_card_json->>'id')::uuid;
        v_jackpot:=true;
        exit;
      end if;
    end loop;
  end if;
  select * into v_card from public.cards
    where owner_id=v_uid and fakimal_catalog_id=v_fakimal.id and category='Fakimal' and rarity<>'one_of_one'
    order by created_at,id limit 1 for update;
  if found then
    update public.cards set copies=copies+1 where id=v_card.id returning * into v_card;
  else
    insert into public.cards(owner_id,name,element,power,category,rarity,fakimal_catalog_id,
      complex_ability_id,image_path,copies,description)
    values(v_uid,v_fakimal.name,v_fakimal.element,v_fakimal.power,'Fakimal',v_fakimal.rarity,v_fakimal.id,
      v_fakimal.complex_ability_id,
      'shared:'||coalesce(v_fakimal.animated_image_path,v_fakimal.still_image_path,v_fakimal.image_path),
      1,'Awarded from a Fakimal pack.')
    returning * into v_card;
  end if;
  if p_currency='rp' and v_run.id is not null then
    update public.bf_complex_roguelite_runs set obtained_card_ids=array_append(obtained_card_ids,v_card.id),
      updated_at=clock_timestamp() where id=v_run.id;
    perform public.bf_roguelite_sync_card_copies(v_run.id);
  elsif p_currency='coins' then
    insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(v_uid,'fakimal-pack:'||p_request::text,'crate',-v_cost,
      jsonb_build_object('source','fakimal_pack','card_name',v_card.name,'card_id',v_card.id));
  end if;
  if v_jackpot then
    v_next:=7777;
    update public.bf_fakimal_pack_odds set denominator=v_next,updated_at=clock_timestamp() where user_id=v_uid;
  else
    perform public.bf_fakimal_reduce_odds(v_uid,'fakimal:'||p_request::text,
      case when p_currency='rp' then 100 else 10 end);
    select denominator into v_next from public.bf_fakimal_pack_odds where user_id=v_uid;
  end if;
  v_card_json:=to_jsonb(v_card)||jsonb_build_object('shared_image_path',
    coalesce(v_fakimal.animated_image_path,v_fakimal.still_image_path,v_fakimal.image_path));
  insert into public.bf_fakimal_pack_purchases(user_id,request_id,currency,cost,denominator,next_denominator,jackpot,card)
  values(v_uid,p_request,p_currency,v_cost,v_denominator,v_next,v_jackpot,v_card_json)
  returning * into v_purchase;
  return jsonb_build_object('state',public.bf_fakimal_shop_state(),'purchase',to_jsonb(v_purchase)-'user_id');
end $$;

revoke all on function public.bf_fakimal_record_rogue_rp(uuid,text,integer) from public,anon,authenticated;
revoke all on function public.bf_fakimal_shop_state(),public.bf_buy_fakimal_pack(uuid,text) from public,anon,authenticated;
grant execute on function public.bf_fakimal_shop_state(),public.bf_buy_fakimal_pack(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
