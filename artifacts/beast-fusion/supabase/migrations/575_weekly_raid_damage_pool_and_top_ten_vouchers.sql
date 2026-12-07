begin;
set local lock_timeout = '5s';

do $policy_version$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='bf_raid_events'
      and column_name='reward_policy_version'
  ) then
    alter table public.bf_raid_events
      add column reward_policy_version smallint not null default 2
      check (reward_policy_version in (1, 2));
    update public.bf_raid_events set reward_policy_version=1 where status='settled';
  end if;
end;
$policy_version$;

alter table public.bf_raid_awards
  add column if not exists voucher_id uuid references public.bf_ranked_custom_requests(id);

alter table public.bf_ranked_custom_requests
  drop constraint if exists bf_ranked_custom_requests_source_check,
  drop constraint if exists bf_ranked_custom_requests_month_source_check;
alter table public.bf_ranked_custom_requests
  add constraint bf_ranked_custom_requests_source_check
    check (source = any (array['ranked', 'paid', 'level', 'raffle', 'coin_shop', 'raid'])),
  add constraint bf_ranked_custom_requests_month_source_check
    check (
      (source = 'ranked' and month is not null)
      or (source = any (array['paid', 'level', 'raffle', 'coin_shop', 'raid']) and month is null)
    );

do $patch_raid_event_info$
declare
  body text := pg_get_functiondef('public.bf_raid_event_info(uuid)'::regprocedure);
  old_text text := $old$'settled_at',e.settled_at,$old$;
  new_text text := $new$'settled_at',e.settled_at,'reward_policy_version',e.reward_policy_version,$new$;
begin
  if position('reward_policy_version' in body)=0 then
    if position(old_text in body)=0 then
      raise exception 'Weekly raid event projection changed; refusing to omit its reward policy';
    end if;
    body:=replace(body,old_text,new_text);
    execute body;
  end if;
end;
$patch_raid_event_info$;

do $patch_raid_advance$
declare
  body text := pg_get_functiondef('public.bf_raid_advance()'::regprocedure);
  old_text text;
  new_text text;
begin
  if position('10% damage coin pool:' in body)=0 then
    old_text:=$old$share bigint;bonus integer;registered_players integer;v_weekly_rewards_active boolean;$old$;
    new_text:=$new$share bigint;bonus integer;coin_pool bigint;voucher_id uuid;registered_players integer;v_weekly_rewards_active boolean;$new$;
    if position(old_text in body)=0 then
      raise exception 'Weekly raid settlement variables changed';
    end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$v_weekly_rewards_active:=true;
   for entry in$old$;
    new_text:=$new$v_weekly_rewards_active:=true;
   coin_pool:=e.total_damage/10;
   for entry in$new$;
    if position(old_text in body)=0 then
      raise exception 'Weekly raid coin-pool calculation anchor changed';
    end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$share:=e.total_damage/n+case when entry.place<=mod(e.total_damage,n) then 1 else 0 end;$old$;
    new_text:=$new$share:=coin_pool/n+case when entry.place<=mod(coin_pool,n) then 1 else 0 end;$new$;
    if position(old_text in body)=0 then
      raise exception 'Weekly raid coin split anchor changed';
    end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$bonus:=case when entry.place<=100 then 5000 else 0 end;m:=gen_random_uuid();$old$;
    new_text:=$new$bonus:=0;voucher_id:=null;
    if entry.place<=10 then
     insert into public.bf_ranked_custom_requests(user_id,month,source)
      values(entry.user_id,null,'raid') returning id into voucher_id;
    end if;
    m:=gen_random_uuid();$new$;
    if position(old_text in body)=0 then
      raise exception 'Weekly raid top-10 reward anchor changed';
    end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$'Your hourly damage: '||entry.damage||'. Shared coin pool: '||e.total_damage||' divided among '||n||
      ' qualified players. Your share: '||share||' coins. Top-100 bonus: '||bonus||' coins'||
      '.'||
      ' Your event-exclusive variant: '||v.label||'. Remainders and tied ranks use damage, earlier enrollment, then player ID.'$old$;
    new_text:=$new$'Your hourly damage: '||entry.damage||'. 10% damage coin pool: '||coin_pool||' coins divided among '||n||
      ' qualified players. Your share: '||share||' coins.'||
      case when voucher_id is not null then ' Top 10 reward: one Custom-card voucher, added to your account.' else '' end||
      ' Your event-exclusive variant: '||v.label||'. Coin remainders and tied ranks use damage, earlier enrollment, then player ID.'$new$;
    if position(old_text in body)=0 then
      raise exception 'Weekly raid reward message anchor changed';
    end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$jsonb_build_array(jsonb_build_object('kind','coins','quantity',share+bonus,'name','Raid coins'),
       jsonb_build_object('kind','raid_variant','quantity',1,'key',v.id,'name',v.label))$old$;
    new_text:=$new$(case when share>0 then jsonb_build_array(jsonb_build_object('kind','coins','quantity',share,'name','Raid coins'))
       else '[]'::jsonb end)||
       jsonb_build_array(jsonb_build_object('kind','raid_variant','quantity',1,'key',v.id,'name',v.label))||
       case when voucher_id is null then '[]'::jsonb
        else jsonb_build_array(jsonb_build_object('kind','custom_voucher','quantity',1,'key',voucher_id,'name','Custom-card voucher')) end$new$;
    if position(old_text in body)=0 then
      raise exception 'Weekly raid Inbox gift list changed';
    end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$jsonb_build_object('raid_event',e.id),'/raid?event='||e.id$old$;
    new_text:=$new$jsonb_build_object('raid_event',e.id,'custom_voucher_id',voucher_id),'/raid?event='||e.id$new$;
    if position(old_text in body)=0 then
      raise exception 'Weekly raid Inbox request payload changed';
    end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$insert into public.bf_raid_awards(event_id,user_id,message_id,rank,coin_share,top_bonus,variant_id)
     values(e.id,entry.user_id,m,entry.place,share,bonus,v.id);$old$;
    new_text:=$new$insert into public.bf_raid_awards(event_id,user_id,message_id,rank,coin_share,top_bonus,variant_id,voucher_id)
     values(e.id,entry.user_id,m,entry.place,share,bonus,v.id,voucher_id);$new$;
    if position(old_text in body)=0 then
      raise exception 'Weekly raid award audit row changed';
    end if;
    body:=replace(body,old_text,new_text);
    execute body;
  end if;
end;
$patch_raid_advance$;

do $patch_inbox_claim$
declare
  body text := pg_get_functiondef('public.bf_inbox_claim(uuid)'::regprocedure);
  old_text text := $old$elsif g->>'kind'='coins' then$old$;
  new_text text := $new$elsif g->>'kind'='custom_voucher' then
   if qty<>1 or not exists(
     select 1 from public.bf_raid_awards a
     join public.bf_ranked_custom_requests v on v.id=a.voucher_id
     where a.message_id=m.id and a.user_id=uid and v.id=(g->>'key')::uuid
       and v.user_id=uid and v.source='raid'
   ) then raise exception 'Invalid raid custom-card voucher';end if;
  elsif g->>'kind'='coins' then$new$;
begin
  if position('Invalid raid custom-card voucher' in body)=0 then
    if position(old_text in body)=0 then
      raise exception 'Inbox claim gift handler changed; refusing to add the raid voucher claim';
    end if;
    body:=replace(body,old_text,new_text);
    execute body;
  end if;
end;
$patch_inbox_claim$;

notify pgrst,'reload schema';
commit;
