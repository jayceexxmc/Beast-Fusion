begin;

alter table public.bf_player_trophies
  add column if not exists monochrome_quantity integer not null default 0;

alter table public.bf_player_trophies
  drop constraint if exists bf_player_trophies_monochrome_quantity_check;
alter table public.bf_player_trophies
  add constraint bf_player_trophies_monochrome_quantity_check
  check (
    monochrome_quantity >= 0
    and invaluable_quantity + monochrome_quantity <= quantity
  );

do $migration$
declare
  definition text;
  patch record;
begin
  definition := pg_get_functiondef('public.bf_trophy_state()'::regprocedure);
  for patch in select * from (values
    ($old$'created_at',c.created_at,'quantity',p.quantity,'invaluable_quantity',p.invaluable_quantity$old$,
     $new$'created_at',c.created_at,'quantity',p.quantity,'invaluable_quantity',p.invaluable_quantity,
       'monochrome_quantity',p.monochrome_quantity$new$)
  ) changes(old_text,new_text) loop
    if position(patch.new_text in definition)=0 then
      if position(patch.old_text in definition)=0 then raise exception 'Trophy state inventory patch anchor missing'; end if;
      definition := replace(definition,patch.old_text,patch.new_text);
    end if;
  end loop;
  execute definition;

  definition := pg_get_functiondef('public.bf_trophy_buy(uuid)'::regprocedure);
  for patch in select * from (values
    ($old$spotlight_id uuid;
  invaluable boolean := false;
  old_invaluable_quantity integer := 0;
  new_invaluable_quantity integer;$old$,
     $new$spotlight_id uuid;
  invaluable boolean := false;
  monochrome boolean := false;
  form_roll double precision := 0;
  old_invaluable_quantity integer := 0;
  new_invaluable_quantity integer;
  old_monochrome_quantity integer := 0;
  new_monochrome_quantity integer;$new$),
    ($old$invaluable := random() < 0.05;$old$,
     $new$form_roll := random();
   invaluable := form_roll < 0.05;
   monochrome := form_roll >= 0.05 and form_roll < 0.15;$new$),
    ($old$select coalesce(quantity,0),coalesce(invaluable_quantity,0) into old_quantity,old_invaluable_quantity$old$,
     $new$select coalesce(quantity,0),coalesce(invaluable_quantity,0),coalesce(monochrome_quantity,0)
     into old_quantity,old_invaluable_quantity,old_monochrome_quantity$new$),
    ($old$if not found then old_quantity := 0; old_invaluable_quantity := 0; end if;$old$,
     $new$if not found then old_quantity := 0; old_invaluable_quantity := 0; old_monochrome_quantity := 0; end if;$new$),
    ($old$insert into public.bf_player_trophies(user_id,trophy_id,quantity,invaluable_quantity)$old$,
     $new$insert into public.bf_player_trophies(user_id,trophy_id,quantity,invaluable_quantity,monochrome_quantity)$new$),
    ($old$values(uid,prize.id,1,case when invaluable then 1 else 0 end)$old$,
     $new$values(uid,prize.id,1,case when invaluable then 1 else 0 end,case when monochrome then 1 else 0 end)$new$),
    ($old$invaluable_quantity=bf_player_trophies.invaluable_quantity+excluded.invaluable_quantity,$old$,
     $new$invaluable_quantity=bf_player_trophies.invaluable_quantity+excluded.invaluable_quantity,
        monochrome_quantity=bf_player_trophies.monochrome_quantity+excluded.monochrome_quantity,$new$),
    ($old$returning quantity,invaluable_quantity into new_quantity,new_invaluable_quantity;$old$,
     $new$returning quantity,invaluable_quantity,monochrome_quantity
     into new_quantity,new_invaluable_quantity,new_monochrome_quantity;$new$),
    ($old$'duplicate',case when invaluable then old_invaluable_quantity>0 else old_quantity>old_invaluable_quantity end,$old$,
     $new$'duplicate',case when invaluable then old_invaluable_quantity>0
       when monochrome then old_monochrome_quantity>0
       else old_quantity-old_invaluable_quantity-old_monochrome_quantity>0 end,$new$),
    ($old$'invaluable',invaluable,'invaluable_quantity',new_invaluable_quantity,'quantity',new_quantity$old$,
     $new$'invaluable',invaluable,'invaluable_quantity',new_invaluable_quantity,
       'monochrome',monochrome,'monochrome_quantity',new_monochrome_quantity,'quantity',new_quantity$new$)
  ) changes(old_text,new_text) loop
    if position(patch.new_text in definition)=0 then
      if position(patch.old_text in definition)=0 then raise exception 'Trophy roll patch anchor missing: %',left(patch.old_text,90); end if;
      definition := replace(definition,patch.old_text,patch.new_text);
    end if;
  end loop;
  execute definition;

  definition := pg_get_functiondef('public.bf_trophy_profile_showcase(uuid)'::regprocedure);
  for patch in select * from (values
    ($old$'active',c.active,'created_at',c.created_at,'invaluable',p.invaluable_quantity>0$old$,
     $new$'active',c.active,'created_at',c.created_at,
       'invaluable',p.invaluable_quantity>0 and p.monochrome_quantity=0,
       'monochrome',p.monochrome_quantity>0$new$)
  ) changes(old_text,new_text) loop
    if position(patch.new_text in definition)=0 then
      if position(patch.old_text in definition)=0 then raise exception 'Trophy showcase patch anchor missing'; end if;
      definition := replace(definition,patch.old_text,patch.new_text);
    end if;
  end loop;
  execute definition;

  definition := pg_get_functiondef('public.bf_trophy_craft_invaluable(uuid,uuid)'::regprocedure);
  for patch in select * from (values
    ($old$next_invaluable integer;$old$,
     $new$next_invaluable integer;
  next_monochrome integer;$new$),
    ($old$if owned.quantity-owned.invaluable_quantity-1 < 10 then$old$,
     $new$if owned.quantity-owned.invaluable_quantity-owned.monochrome_quantity-1 < 10 then$new$),
    ($old$returning quantity,invaluable_quantity into next_quantity,next_invaluable;$old$,
     $new$returning quantity,invaluable_quantity,monochrome_quantity into next_quantity,next_invaluable,next_monochrome;$new$),
    ($old$'invaluable_quantity',next_invaluable,
    'standard_quantity',next_quantity-next_invaluable,$old$,
     $new$'invaluable_quantity',next_invaluable,
    'monochrome_quantity',next_monochrome,
    'standard_quantity',next_quantity-next_invaluable-next_monochrome,$new$)
  ) changes(old_text,new_text) loop
    if position(patch.new_text in definition)=0 then
      if position(patch.old_text in definition)=0 then raise exception 'Invaluable craft patch anchor missing'; end if;
      definition := replace(definition,patch.old_text,patch.new_text);
    end if;
  end loop;
  execute definition;

  definition := pg_get_functiondef('public.bf_trade_hold_bundle(uuid,jsonb,uuid,uuid,boolean)'::regprocedure);
  for patch in select * from (values
    ($old$prior text;available integer;available_invaluable integer;invaluable_q integer;$old$,
     $new$prior text;available integer;available_invaluable integer;available_monochrome integer;invaluable_q integer;monochrome_q integer;$new$),
    ($old$q:=(item->>'quantity')::integer;v_id:=(item->>'id')::uuid;
  if coalesce(item->>'invaluable_quantity','0')!~'^[0-9]{1,9}$' then raise exception 'Invaluable trophy quantities must be whole numbers';end if;
  invaluable_q:=coalesce((item->>'invaluable_quantity')::integer,0);
  if invaluable_q>q then raise exception 'Invaluable copies cannot exceed the total trophy quantity';end if;$old$,
     $new$q:=(item->>'quantity')::integer;v_id:=(item->>'id')::uuid;
  if coalesce(item->>'invaluable_quantity','0')!~'^[0-9]{1,9}$' then raise exception 'Invaluable trophy quantities must be whole numbers';end if;
  invaluable_q:=coalesce((item->>'invaluable_quantity')::integer,0);
  if coalesce(item->>'monochrome_quantity','0')!~'^[0-9]{1,9}$' then raise exception 'Monochrome trophy quantities must be whole numbers';end if;
  monochrome_q:=coalesce((item->>'monochrome_quantity')::integer,0);
  if invaluable_q+monochrome_q>q then raise exception 'Rare trophy forms cannot exceed the total quantity';end if;$new$),
    ($old$select quantity,invaluable_quantity into available,available_invaluable from public.bf_player_trophies$old$,
     $new$select quantity,invaluable_quantity,monochrome_quantity
    into available,available_invaluable,available_monochrome from public.bf_player_trophies$new$),
    ($old$if available is null or available<q or available_invaluable<invaluable_q
    or available-available_invaluable<q-invaluable_q then
   raise exception 'You no longer own that many copies of the selected trophy form';end if;$old$,
     $new$if available is null or available<q or available_invaluable<invaluable_q
    or available_monochrome<monochrome_q
    or available-available_invaluable-available_monochrome<q-invaluable_q-monochrome_q then
   raise exception 'You no longer own that many copies of the selected trophy form';end if;$new$),
    ($old$if available=q then
   delete from public.bf_player_trophies where user_id=uid and trophy_id=v_id;
  else
   update public.bf_player_trophies set quantity=quantity-q,invaluable_quantity=invaluable_quantity-invaluable_q
    where user_id=uid and trophy_id=v_id;
  end if;$old$,
     $new$if available=q then
   delete from public.bf_player_trophies where user_id=uid and trophy_id=v_id;
  else
   update public.bf_player_trophies set quantity=quantity-q,
     invaluable_quantity=invaluable_quantity-invaluable_q,
     monochrome_quantity=monochrome_quantity-monochrome_q
    where user_id=uid and trophy_id=v_id;
  end if;$new$),
    ($old$values(p_listing,p_offer,uid,'trophy',v_id::text,q,jsonb_build_object('invaluable_quantity',invaluable_q));$old$,
     $new$values(p_listing,p_offer,uid,'trophy',v_id::text,q,jsonb_build_object('invaluable_quantity',invaluable_q,'monochrome_quantity',monochrome_q));$new$),
    ($old$trophies_out:=trophies_out||jsonb_build_array(item||jsonb_build_object('quantity',q,'invaluable_quantity',invaluable_q));$old$,
     $new$trophies_out:=trophies_out||jsonb_build_array(item||jsonb_build_object('quantity',q,'invaluable_quantity',invaluable_q,'monochrome_quantity',monochrome_q));$new$)
  ) changes(old_text,new_text) loop
    if position(patch.new_text in definition)=0 then
      if position(patch.old_text in definition)=0 then raise exception 'Trophy trade hold patch anchor missing: %',left(patch.old_text,90); end if;
      definition := replace(definition,patch.old_text,patch.new_text);
    end if;
  end loop;
  execute definition;

  definition := pg_get_functiondef('public.bf_trade_settle(uuid,uuid,boolean,uuid)'::regprocedure);
  for patch in select * from (values
    ($old$insert into public.bf_player_trophies(user_id,trophy_id,quantity,invaluable_quantity)
     values(dest,e.asset_id::uuid,e.quantity,coalesce((e.snapshot->>'invaluable_quantity')::integer,0))
     on conflict(user_id,trophy_id) do update
      set quantity=bf_player_trophies.quantity+excluded.quantity,
          invaluable_quantity=bf_player_trophies.invaluable_quantity+excluded.invaluable_quantity,
          acquired_at=clock_timestamp();$old$,
     $new$insert into public.bf_player_trophies(user_id,trophy_id,quantity,invaluable_quantity,monochrome_quantity)
     values(dest,e.asset_id::uuid,e.quantity,
       coalesce((e.snapshot->>'invaluable_quantity')::integer,0),
       coalesce((e.snapshot->>'monochrome_quantity')::integer,0))
     on conflict(user_id,trophy_id) do update
      set quantity=bf_player_trophies.quantity+excluded.quantity,
          invaluable_quantity=bf_player_trophies.invaluable_quantity+excluded.invaluable_quantity,
          monochrome_quantity=bf_player_trophies.monochrome_quantity+excluded.monochrome_quantity,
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
    ($old$'active',c.active,'created_at',c.created_at,'quantity',p.quantity,'invaluable_quantity',p.invaluable_quantity$old$,
     $new$'active',c.active,'created_at',c.created_at,'quantity',p.quantity,
       'invaluable_quantity',p.invaluable_quantity,'monochrome_quantity',p.monochrome_quantity$new$)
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
