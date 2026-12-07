begin;
set local lock_timeout='5s';

alter table public.bf_fakimal_pack_purchases
  drop constraint bf_fakimal_pack_purchases_currency_check;
alter table public.bf_fakimal_pack_purchases
  add constraint bf_fakimal_pack_purchases_currency_check
  check(currency in ('coins','medals','gems','rp','free'));
create index if not exists bf_fakimal_daily_free_claims_idx
  on public.bf_fakimal_pack_purchases(user_id,created_at desc) where currency='free';

-- Extend the canonical purchase path, preserving its locks, reward selection,
-- unique ownership, receipt replay, roster updates and odds progression.
do $migration$
declare v_definition text; v_anchor text;
begin
  select pg_get_functiondef('public.bf_buy_fakimal_pack(uuid,text)'::regprocedure) into v_definition;
  if position('-- daily_free_fakimal' in v_definition)=0 then
    v_anchor:='p_currency not in (''coins'',''medals'',''gems'',''rp'')';
    if position(v_anchor in v_definition)=0 then raise exception 'Unexpected Fakimal currency validator'; end if;
    v_definition:=replace(v_definition,v_anchor,'p_currency not in (''coins'',''medals'',''gems'',''rp'',''free'')');
    v_anchor:='  if p_currency=''rp'' then'||chr(10)||'    select packs_ready';
    if position(v_anchor in v_definition)=0 then raise exception 'Unexpected Fakimal wallet lock boundary'; end if;
    v_definition:=replace(v_definition,v_anchor,$claim$  -- daily_free_fakimal: wallet lock serializes different requests for this account.
  if p_currency='free' and exists(
    select 1 from public.bf_fakimal_pack_purchases
    where user_id=v_uid and currency='free'
      and created_at>clock_timestamp()-interval '24 hours'
  ) then
    raise exception 'Your free daily Fakimal pack is not ready yet. Come back 24 hours after your last claim.';
  end if;

  if p_currency='rp' then
    select packs_ready$claim$);
    v_anchor:='if p_currency<>''rp'' and not found then';
    if position(v_anchor in v_definition)=0 then raise exception 'Unexpected Fakimal debit validator'; end if;
    v_definition:=replace(v_definition,v_anchor,'if p_currency not in (''rp'',''free'') and not found then');
    execute v_definition;
  end if;

  select pg_get_functiondef('public.bf_fakimal_shop_state()'::regprocedure) into v_definition;
  if position('''daily_free''' in v_definition)=0 then
    v_anchor:='''last_purchase'',';
    if position(v_anchor in v_definition)=0 then raise exception 'Unexpected Fakimal shop state'; end if;
    v_definition:=replace(v_definition,v_anchor,$state$'daily_free',(
      select jsonb_build_object(
        'available',coalesce(max(p.created_at)+interval '24 hours'<=clock_timestamp(),true),
        'ready_at',max(p.created_at)+interval '24 hours')
      from public.bf_fakimal_pack_purchases p where p.user_id=v_uid and p.currency='free'),
    'last_purchase',$state$);
    execute v_definition;
  end if;
end
$migration$;
notify pgrst,'reload schema';
commit;
