begin;

-- quantity remains the total number of copies; invaluable_quantity is its rare subset.
alter table public.bf_player_trophies add column if not exists invaluable_quantity integer not null default 0;
alter table public.bf_player_trophies drop constraint if exists bf_player_trophies_invaluable_quantity_check;
alter table public.bf_player_trophies add constraint bf_player_trophies_invaluable_quantity_check
  check (invaluable_quantity >= 0 and invaluable_quantity <= quantity);

do $migration$
declare
  definition text;
  patch record;
begin
  definition := pg_get_functiondef('public.bf_trophy_state()'::regprocedure);
  for patch in select * from (values
    ($old$'created_at',c.created_at,'quantity',p.quantity$old$,
     $new$'created_at',c.created_at,'quantity',p.quantity,'invaluable_quantity',p.invaluable_quantity$new$)
  ) changes(old_text,new_text) loop
    if position(patch.new_text in definition)=0 then
      if position(patch.old_text in definition)=0 then raise exception 'Trophy state inventory patch anchor missing'; end if;
      definition := replace(definition,patch.old_text,patch.new_text);
    end if;
  end loop;
  execute definition;

  definition := pg_get_functiondef('public.bf_trophy_buy(uuid)'::regprocedure);
  for patch in select * from (values
    ($old$spotlight_id uuid;$old$,
     $new$spotlight_id uuid;
  invaluable boolean := false;
  old_invaluable_quantity integer := 0;
  new_invaluable_quantity integer;$new$),
    ($old$if prize.id is null then raise exception 'The Trophy Machine has no active prizes yet'; end if;$old$,
     $new$if prize.id is null then raise exception 'The Trophy Machine has no active prizes yet'; end if;
  -- Independent of the trophy-selection / spotlight draw; replay returns its saved outcome.
  invaluable := random() < 0.05;$new$),
    ($old$select coalesce(quantity,0) into old_quantity$old$,
     $new$select coalesce(quantity,0),coalesce(invaluable_quantity,0) into old_quantity,old_invaluable_quantity$new$),
    ($old$if not found then old_quantity := 0; end if;$old$,
     $new$if not found then old_quantity := 0; old_invaluable_quantity := 0; end if;$new$),
    ($old$insert into public.bf_player_trophies(user_id,trophy_id,quantity)$old$,
     $new$insert into public.bf_player_trophies(user_id,trophy_id,quantity,invaluable_quantity)$new$),
    ($old$values(uid,prize.id,1)$old$,
     $new$values(uid,prize.id,1,case when invaluable then 1 else 0 end)$new$),
    ($old$set quantity=bf_player_trophies.quantity+1,acquired_at=clock_timestamp()$old$,
     $new$set quantity=bf_player_trophies.quantity+1,
        invaluable_quantity=bf_player_trophies.invaluable_quantity+excluded.invaluable_quantity,
        acquired_at=clock_timestamp()$new$),
    ($old$returning quantity into new_quantity;$old$,
     $new$returning quantity,invaluable_quantity into new_quantity,new_invaluable_quantity;$new$),
    ($old$'duplicate',old_quantity>0,'quantity',new_quantity$old$,
     $new$'duplicate',case when invaluable then old_invaluable_quantity>0 else old_quantity>old_invaluable_quantity end,
    'invaluable',invaluable,'invaluable_quantity',new_invaluable_quantity,'quantity',new_quantity$new$)
  ) changes(old_text,new_text) loop
    if position(patch.new_text in definition)=0 then
      if position(patch.old_text in definition)=0 then raise exception 'Trophy roll patch anchor missing: %',left(patch.old_text,90); end if;
      definition := replace(definition,patch.old_text,patch.new_text);
    end if;
  end loop;
  execute definition;

  definition := pg_get_functiondef('public.bf_trophy_profile_showcase(uuid)'::regprocedure);
  for patch in select * from (values
    ($old$'active',c.active,'created_at',c.created_at)$old$,
     $new$'active',c.active,'created_at',c.created_at,'invaluable',p.invaluable_quantity>0)$new$)
  ) changes(old_text,new_text) loop
    if position(patch.new_text in definition)=0 then
      if position(patch.old_text in definition)=0 then raise exception 'Trophy showcase patch anchor missing'; end if;
      definition := replace(definition,patch.old_text,patch.new_text);
    end if;
  end loop;
  execute definition;

  -- Preserve the exact selected form in trade escrow, including refunds and declined offers.
  definition := pg_get_functiondef('public.bf_trade_hold_bundle(uuid,jsonb,uuid,uuid,boolean)'::regprocedure);
  for patch in select * from (values
    ($old$prior text;available integer;$old$,
     $new$prior text;available integer;available_invaluable integer;invaluable_q integer;$new$),
    ($old$q:=(item->>'quantity')::integer;v_id:=(item->>'id')::uuid;$old$,
     $new$q:=(item->>'quantity')::integer;v_id:=(item->>'id')::uuid;
  if coalesce(item->>'invaluable_quantity','0')!~'^[0-9]{1,9}$' then raise exception 'Invaluable trophy quantities must be whole numbers';end if;
  invaluable_q:=coalesce((item->>'invaluable_quantity')::integer,0);
  if invaluable_q>q then raise exception 'Invaluable copies cannot exceed the total trophy quantity';end if;$new$),
    ($old$select quantity into available from public.bf_player_trophies$old$,
     $new$select quantity,invaluable_quantity into available,available_invaluable from public.bf_player_trophies$new$),
    ($old$if available is null or available<q then raise exception 'You no longer own that many copies of this trophy';end if;$old$,
     $new$if available is null or available<q or available_invaluable<invaluable_q
    or available-available_invaluable<q-invaluable_q then
   raise exception 'You no longer own that many copies of the selected trophy form';end if;$new$),
    ($old$update public.bf_player_trophies set quantity=quantity-q where user_id=uid and trophy_id=v_id;$old$,
     $new$if available=q then
   delete from public.bf_player_trophies where user_id=uid and trophy_id=v_id;
  else
   update public.bf_player_trophies set quantity=quantity-q,invaluable_quantity=invaluable_quantity-invaluable_q
    where user_id=uid and trophy_id=v_id;
  end if;$new$),
    ($old$jsonb_build_object('id',c.id,'name',c.name,'image_path',c.image_path) into item
   from public.bf_trophy_catalog c where c.id=v_id;$old$,
     $new$jsonb_build_object('id',tc.id,'name',tc.name,'image_path',tc.image_path) into item
   from public.bf_trophy_catalog tc where tc.id=v_id;$new$),
    ($old$insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity)
   values(p_listing,p_offer,uid,'trophy',v_id::text,q);$old$,
     $new$insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity,snapshot)
   values(p_listing,p_offer,uid,'trophy',v_id::text,q,jsonb_build_object('invaluable_quantity',invaluable_q));$new$),
    ($old$trophies_out:=trophies_out||jsonb_build_array(item||jsonb_build_object('quantity',q));$old$,
     $new$trophies_out:=trophies_out||jsonb_build_array(item||jsonb_build_object('quantity',q,'invaluable_quantity',invaluable_q));$new$)
  ) changes(old_text,new_text) loop
    if position(patch.new_text in definition)=0 then
      if position(patch.old_text in definition)=0 then raise exception 'Trophy trade hold patch anchor missing: %',left(patch.old_text,90); end if;
      definition := replace(definition,patch.old_text,patch.new_text);
    end if;
  end loop;
  execute definition;

  definition := pg_get_functiondef('public.bf_trade_settle(uuid,uuid,boolean,uuid)'::regprocedure);
  for patch in select * from (values
    ($old$insert into public.bf_player_trophies(user_id,trophy_id,quantity)
     values(dest,e.asset_id::uuid,e.quantity)
     on conflict(user_id,trophy_id) do update
      set quantity=bf_player_trophies.quantity+excluded.quantity,acquired_at=clock_timestamp();$old$,
     $new$insert into public.bf_player_trophies(user_id,trophy_id,quantity,invaluable_quantity)
     values(dest,e.asset_id::uuid,e.quantity,coalesce((e.snapshot->>'invaluable_quantity')::integer,0))
     on conflict(user_id,trophy_id) do update
      set quantity=bf_player_trophies.quantity+excluded.quantity,
          invaluable_quantity=bf_player_trophies.invaluable_quantity+excluded.invaluable_quantity,
          acquired_at=clock_timestamp();$new$)
  ) changes(old_text,new_text) loop
    if position(patch.new_text in definition)=0 then
      if position(patch.old_text in definition)=0 then raise exception 'Trophy trade settlement patch anchor missing'; end if;
      definition := replace(definition,patch.old_text,patch.new_text);
    end if;
  end loop;
  execute definition;

  definition := pg_get_functiondef('public.bf_trade_market_state_unchecked()'::regprocedure);
  for patch in select * from (values
    ($old$'active',c.active,'created_at',c.created_at,'quantity',p.quantity)$old$,
     $new$'active',c.active,'created_at',c.created_at,'quantity',p.quantity,'invaluable_quantity',p.invaluable_quantity)$new$)
  ) changes(old_text,new_text) loop
    if position(patch.new_text in definition)=0 then
      if position(patch.old_text in definition)=0 then raise exception 'Trophy trade inventory patch anchor missing'; end if;
      definition := replace(definition,patch.old_text,patch.new_text);
    end if;
  end loop;
  execute definition;
end
$migration$;

notify pgrst, 'reload schema';
commit;
