begin;
set local lock_timeout='5s';

-- Weekend medal rewards are twice the standard Decathlon payout.
alter table public.bf_care_decathlon_medal_ledger
  drop constraint if exists bf_care_decathlon_medal_ledger_medals_check;
alter table public.bf_care_decathlon_medal_ledger
  add constraint bf_care_decathlon_medal_ledger_medals_check
  check (medals between 10 and 200 and medals % 10 = 0);

do $patch_decathlon$
declare
  definition text:=pg_get_functiondef('public.bf_care_decathlon_finish_event(uuid)'::regprocedure);
  anchor text:=$anchor$medals_awarded=case when r.is_bot then 0 else greatest(10,(11-ranked.placement)*10) end$anchor$;
begin
  if position('bf_is_double_reward_weekend' in definition)=0 then
    if position(anchor in definition)=0 then
      raise exception 'Could not locate the Decathlon medal award expression';
    end if;
    definition:=replace(
      definition,
      anchor,
      $replacement$medals_awarded=case
        when r.is_bot then 0
        else greatest(10,(11-ranked.placement)*10)
          * case when public.bf_is_double_reward_weekend(clock_timestamp()) then 2 else 1 end
      end$replacement$
    );
    execute definition||';';
  end if;
end
$patch_decathlon$;

do $patch_trophy_wars$
declare
  definition text;
  anchor text;
begin
  definition:=pg_get_functiondef('public.bf_trophy_wars_finish(uuid,jsonb,text,boolean)'::regprocedure);
  if position('gem_amount:=gem_amount*2' in definition)=0 then
    anchor:=$anchor$    end loop;
    insert into public.bf_trophy_wars_gem_events(user_id,event_key,amount,details)$anchor$;
    if position(anchor in definition)=0 then
      raise exception 'Could not locate the solo Trophy Wars gem reward';
    end if;
    definition:=replace(definition,anchor,
      $replacement$    end loop;
    if public.bf_is_double_reward_weekend(clock_timestamp()) then
      gem_amount:=gem_amount*2;
    end if;
    insert into public.bf_trophy_wars_gem_events(user_id,event_key,amount,details)$replacement$);
    execute definition||';';
  end if;

  definition:=pg_get_functiondef('public.bf_trophy_wars_reward_coop_player(uuid,uuid,boolean,jsonb,boolean)'::regprocedure);
  if position('gem_amount:=gem_amount*2' in definition)=0 then
    anchor:=$anchor$    end loop;
    insert into public.bf_trophy_wars_gem_events(user_id,event_key,amount,details)$anchor$;
    if position(anchor in definition)=0 then
      raise exception 'Could not locate the co-op Trophy Wars gem reward';
    end if;
    definition:=replace(definition,anchor,
      $replacement$    end loop;
    if public.bf_is_double_reward_weekend(clock_timestamp()) then
      gem_amount:=gem_amount*2;
    end if;
    insert into public.bf_trophy_wars_gem_events(user_id,event_key,amount,details)$replacement$);
    execute definition||';';
  end if;
end
$patch_trophy_wars$;

do $patch_inbox_send$
declare
  definition text:=pg_get_functiondef('public.bf_inbox_send(jsonb)'::regprocedure);
  anchor text;
begin
  if position('when ''medals'' then 1000000' in definition)=0 then
    anchor:=$anchor$when 'fusion_cells' then 10000$anchor$;
    if position(anchor in definition)=0 then
      raise exception 'Could not locate the Inbox gift quantity allowlist';
    end if;
    definition:=replace(definition,anchor,
      $replacement$when 'fusion_cells' then 10000 when 'medals' then 1000000 when 'gems' then 1000000$replacement$);
  end if;
  if position('when ''medals'' then ''Decathlon Medals''' in definition)=0 then
    anchor:=$anchor$when 'fusion_cells' then 'Fusion Cells' when 'shop_item' then public.bf_admin_shop_item_label(g->>'key') end;$anchor$;
    if position(anchor in definition)=0 then
      raise exception 'Could not locate the Inbox gift display names';
    end if;
    definition:=replace(definition,anchor,
      $replacement$when 'fusion_cells' then 'Fusion Cells' when 'medals' then 'Decathlon Medals'
        when 'gems' then 'Trophy Wars Gems' when 'shop_item' then public.bf_admin_shop_item_label(g->>'key') end;$replacement$);
  end if;
  execute definition||';';
end
$patch_inbox_send$;

do $patch_inbox_claim$
declare
  definition text:=pg_get_functiondef('public.bf_inbox_claim(uuid)'::regprocedure);
  anchor text;
begin
  if position('g->>''kind''=''medals''' in definition)=0 then
    anchor:=$anchor$  elsif g->>'kind'='fusion_cells' then
   update public.bf_care_wallets set fusion_cells=fusion_cells+qty where user_id=uid and fusion_cells<=1000000000-qty;
   if not found then raise exception 'Fusion Cell inventory is full';end if;
  elsif g->>'kind'='card' then$anchor$;
    if position(anchor in definition)=0 then
      raise exception 'Could not locate the Inbox reward claim branches';
    end if;
    definition:=replace(definition,anchor,
      $replacement$  elsif g->>'kind'='fusion_cells' then
   update public.bf_care_wallets set fusion_cells=fusion_cells+qty where user_id=uid and fusion_cells<=1000000000-qty;
   if not found then raise exception 'Fusion Cell inventory is full';end if;
  elsif g->>'kind'='medals' then
   if qty is null or qty not between 1 and 1000000 then raise exception 'Invalid Decathlon Medal gift quantity';end if;
   insert into public.bf_care_decathlon_medals(user_id,balance)
    values(uid,qty)
    on conflict(user_id) do update
     set balance=public.bf_care_decathlon_medals.balance+excluded.balance,
       updated_at=clock_timestamp()
     where public.bf_care_decathlon_medals.balance<=9223372036854775807-excluded.balance;
   if not found then raise exception 'Decathlon Medal balance limit reached';end if;
  elsif g->>'kind'='gems' then
   if qty is null or qty not between 1 and 1000000 then raise exception 'Invalid Trophy Wars Gem gift quantity';end if;
   insert into public.bf_trophy_wars_gems(user_id,balance,updated_at)
    values(uid,qty,clock_timestamp())
    on conflict(user_id) do update
     set balance=public.bf_trophy_wars_gems.balance+excluded.balance,
       updated_at=clock_timestamp()
     where public.bf_trophy_wars_gems.balance<=9223372036854775807-excluded.balance;
   if not found then raise exception 'Trophy Wars Gem balance limit reached';end if;
  elsif g->>'kind'='card' then$replacement$);
  end if;
  execute definition||';';
end
$patch_inbox_claim$;

notify pgrst,'reload schema';
commit;
