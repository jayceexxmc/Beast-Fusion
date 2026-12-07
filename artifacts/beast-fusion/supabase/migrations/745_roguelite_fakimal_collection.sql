begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $roguelite_fakimal_roster_745$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_start(uuid)'::regprocedure);
  if strpos(v_definition,'roguelite_fakimal_roster_745')=0 then
    v_old:=$old$  ids uuid[]:='{}';$old$;
    v_new:=$new$  ids uuid[]:='{}';
  roster_ids uuid[]:='{}';$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Roguelite start declarations changed; refusing to add persistent Fakimal roster cards.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$  update public.bf_complex_roguelite_runs
  set deck_card_ids=ids,obtained_card_ids=ids,updated_at=clock_timestamp()
  where id=new_run.id returning * into new_run;$old$;
    v_new:=$new$  -- roguelite_fakimal_roster_745: owned Fakimals are selectable in every run.
  select ids||coalesce(array_agg(c.id order by c.name,c.id,copy_series.copy_number),'{}'::uuid[])
    into roster_ids
  from public.cards c
  cross join lateral generate_series(1,least(c.copies,99)) copy_series(copy_number)
  where c.owner_id=uid and c.category='Fakimal' and c.copies>0;

  update public.bf_complex_roguelite_runs
  set deck_card_ids=ids,obtained_card_ids=roster_ids,updated_at=clock_timestamp()
  where id=new_run.id returning * into new_run;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Roguelite start draft changed; refusing to add Fakimals outside the starting deck.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$roguelite_fakimal_roster_745$;

do $fakimal_pack_run_roster_745$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_buy_fakimal_pack(uuid,text)'::regprocedure);
  if strpos(v_definition,'roguelite_fakimal_pack_roster_745')=0 then
    v_old:=$old$  if p_currency='rp' then
    select * into v_run from public.bf_complex_roguelite_runs
      where user_id=v_uid and status='active' order by created_at desc limit 1 for update;
    if v_run.id is not null and exists(select 1 from public.bf_complex_matches m
      where m.roguelite_run_id=v_run.id and m.status not in ('complete','completed','cancelled')) then
      raise exception 'Finish your current battle before claiming this pack.';
    end if;
  end if;$old$;
    v_new:=$new$  -- Lock a live run before the wallet so Fakimal purchases join its roster atomically.
  select * into v_run from public.bf_complex_roguelite_runs
    where user_id=v_uid and status in ('active','awaiting_life')
    order by created_at desc limit 1 for update;
  if p_currency='rp' and v_run.id is not null and exists(
    select 1 from public.bf_complex_matches m
    where m.roguelite_run_id=v_run.id and m.status not in ('complete','completed','cancelled')
  ) then
    raise exception 'Finish your current battle before claiming this pack.';
  end if;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Fakimal pack run locking changed; refusing to alter its purchase order.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$  if p_currency='rp' and v_run.id is not null then
    update public.bf_complex_roguelite_runs set obtained_card_ids=array_append(obtained_card_ids,v_card.id),
      updated_at=clock_timestamp() where id=v_run.id;
    perform public.bf_roguelite_sync_card_copies(v_run.id);
  elsif p_currency='coins' then
    insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(v_uid,'fakimal-pack:'||p_request::text,'crate',-v_cost,
      jsonb_build_object('source','fakimal_pack','card_name',v_card.name,'card_id',v_card.id));
  end if;$old$;
    v_new:=$new$  -- roguelite_fakimal_pack_roster_745: keep the current run's collected cards current.
  if v_run.id is not null then
    update public.bf_complex_roguelite_runs
      set obtained_card_ids=array_append(obtained_card_ids,v_card.id),updated_at=clock_timestamp()
      where id=v_run.id;
    perform public.bf_roguelite_sync_card_copies(v_run.id);
  end if;
  if p_currency='coins' then
    insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(v_uid,'fakimal-pack:'||p_request::text,'crate',-v_cost,
      jsonb_build_object('source','fakimal_pack','card_name',v_card.name,'card_id',v_card.id));
  end if;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Fakimal pack award changed; refusing to add the reward to the active run.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$fakimal_pack_run_roster_745$;

-- Make already-owned Fakimals available in current runs without changing their decks.
do $backfill_current_roguelite_fakimals_745$
declare
  v_run record;
  v_missing_copies uuid[];
begin
  for v_run in
    select r.id,r.user_id,r.obtained_card_ids
    from public.bf_complex_roguelite_runs r
    where r.status in ('active','awaiting_life')
    for update
  loop
    select coalesce(array_agg(c.id order by c.name,c.id,copy_series.copy_number),'{}'::uuid[])
      into v_missing_copies
    from public.cards c
    cross join lateral generate_series(1,least(c.copies,99)) copy_series(copy_number)
    where c.owner_id=v_run.user_id and c.category='Fakimal' and c.copies>0
      and copy_series.copy_number>(
        select count(*) from unnest(coalesce(v_run.obtained_card_ids,'{}'::uuid[])) existing(card_id)
        where existing.card_id=c.id
      );
    if cardinality(v_missing_copies)>0 then
      update public.bf_complex_roguelite_runs
        set obtained_card_ids=coalesce(obtained_card_ids,'{}'::uuid[])||v_missing_copies,
          updated_at=clock_timestamp()
        where id=v_run.id;
      perform public.bf_roguelite_sync_card_copies(v_run.id);
    end if;
  end loop;
end
$backfill_current_roguelite_fakimals_745$;

notify pgrst,'reload schema';
commit;
