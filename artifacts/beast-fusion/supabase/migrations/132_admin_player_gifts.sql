begin;

alter table public.bf_admin_adjustments
  drop constraint bf_admin_adjustments_action_check;
alter table public.bf_admin_adjustments
  add constraint bf_admin_adjustments_action_check
  check (action in (
    'grant_resources','grant_card','grant_cosmetic','rename',
    'grant_coin_shields','grant_avatar_cosmetic','grant_username_effect'
  ));

alter table public.bf_avatar_cosmetics
  add column source_adjustment uuid references public.bf_admin_adjustments(id);
alter table public.bf_avatar_cosmetics
  drop constraint bf_avatar_cosmetics_source_check,
  drop constraint bf_avatar_cosmetics_check;
alter table public.bf_avatar_cosmetics
  add constraint bf_avatar_cosmetics_source_check
    check (source in ('level','legacy','admin')),
  add constraint bf_avatar_cosmetics_check
    check (
      (source='level' and source_level is not null and source_level>=5 and mod(source_level,5)=0 and source_adjustment is null)
      or (source='legacy' and source_level is null and source_adjustment is null)
      or (source='admin' and source_level is null and source_adjustment is not null)
    );
create index bf_avatar_cosmetics_adjustment
  on public.bf_avatar_cosmetics(source_adjustment)
  where source_adjustment is not null;

alter table public.profiles
  add column temporary_username_effect text references public.bf_ranked_effects(key),
  add column temporary_username_effect_until timestamptz,
  add constraint profiles_temporary_username_effect_pair_check
    check (num_nonnulls(temporary_username_effect,temporary_username_effect_until) in (0,2));

create function public.bf_guard_temporary_username_effect()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if (new.temporary_username_effect,new.temporary_username_effect_until)
       is distinct from (old.temporary_username_effect,old.temporary_username_effect_until)
     and not public.bf_is_admin() then
    raise exception 'Only an administrator can grant a temporary username effect';
  end if;
  return new;
end $$;
revoke all on function public.bf_guard_temporary_username_effect() from public,anon,authenticated;
create trigger profiles_temporary_username_effect_guard
  before update of temporary_username_effect,temporary_username_effect_until
  on public.profiles
  for each row execute function public.bf_guard_temporary_username_effect();

create function public.bf_admin_player_gift_options(p_uid uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare player public.profiles%rowtype;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
  select * into player from public.profiles where id=p_uid;
  if not found then raise exception 'Player not found';end if;
  return jsonb_build_object(
    'coin_shields',coalesce((select balance from public.bf_coin_shields where user_id=p_uid),0),
    'avatar_cosmetics',(select coalesce(jsonb_agg(jsonb_build_object(
      'type',c.cosmetic_type,'key',c.cosmetic_key,'name',c.display_name
    ) order by c.cosmetic_type,c.display_name),'[]'::jsonb) from public.bf_avatar_cosmetic_catalog c),
    'owned_avatar_cosmetics',(select coalesce(jsonb_agg(jsonb_build_object(
      'type',i.cosmetic_type,'key',i.cosmetic_key
    ) order by i.cosmetic_type,i.cosmetic_key),'[]'::jsonb) from public.bf_avatar_cosmetics i where i.user_id=p_uid),
    'username_effect',player.username_effect,
    'temporary_username_effect',case when player.temporary_username_effect_until>clock_timestamp() then player.temporary_username_effect else null end,
    'temporary_username_effect_until',case when player.temporary_username_effect_until>clock_timestamp() then player.temporary_username_effect_until else null end,
    'username_effects',(select coalesce(jsonb_agg(jsonb_build_object(
      'key',e.key,'name',e.name,'owned',(o.effect_key is not null),
      'equipped',(player.username_effect=e.key)
    ) order by e.name),'[]'::jsonb)
      from public.bf_ranked_effects e
      left join public.bf_ranked_effect_ownership o on o.user_id=p_uid and o.effect_key=e.key)
  );
end $$;
revoke all on function public.bf_admin_player_gift_options(uuid) from public,anon,authenticated;
grant execute on function public.bf_admin_player_gift_options(uuid) to authenticated;

-- Preserve the established support flow; the new actions add their own receipts.
alter function public.bf_admin_player_adjust(text,jsonb) rename to bf_admin_player_adjust_before_gifts;
revoke all on function public.bf_admin_player_adjust_before_gifts(text,jsonb) from public,anon,authenticated;

create function public.bf_admin_player_adjust(p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  actor uuid:=auth.uid();
  target uuid;
  req uuid;
  why text;
  qty integer;
  receipt public.bf_admin_adjustments;
  profile_row public.profiles%rowtype;
  avatar public.bf_avatar_cosmetic_catalog%rowtype;
  effect public.bf_ranked_effects%rowtype;
  old_state jsonb;
  new_state jsonb;
  active_until timestamptz;
  owned boolean;
  new_balance integer;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
  if p_action not in ('grant_coin_shields','grant_avatar_cosmetic','grant_username_effect') then
    return public.bf_admin_player_adjust_before_gifts(p_action,p_payload);
  end if;

  target:=(p_payload->>'target_id')::uuid;
  req:=(p_payload->>'request_id')::uuid;
  why:=trim(coalesce(p_payload->>'reason',''));
  if target is null or req is null or length(why) not between 3 and 240 then
    raise exception 'Player, receipt and a 3–240 character reason are required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('admin-receipt:'||actor||':'||req,0));
  select * into receipt from public.bf_admin_adjustments where actor_id=actor and request_id=req;
  if receipt.id is not null then
    if receipt.action<>p_action or receipt.payload<>(p_payload-'request_id') then
      raise exception 'This receipt belongs to a different adjustment';
    end if;
    return jsonb_build_object('player',public.bf_admin_player_summary(target),'adjustment',to_jsonb(receipt),'already_applied',true);
  end if;

  select * into profile_row from public.profiles where id=target for update;
  if not found then raise exception 'Player not found';end if;

  if p_action='grant_coin_shields' then
    if coalesce(p_payload->>'quantity','') !~ '^[0-9]{1,4}$' then
      raise exception 'Choose 1 to 1,000 Coin Shields';
    end if;
    qty:=(p_payload->>'quantity')::integer;
    if qty not between 1 and 1000 then raise exception 'Choose 1 to 1,000 Coin Shields';end if;
    old_state:=jsonb_build_object(
      'coin_shields',(select coalesce(balance,0) from public.bf_coin_shields where user_id=target)
    );
  elsif p_action='grant_avatar_cosmetic' then
    select * into avatar from public.bf_avatar_cosmetic_catalog
      where cosmetic_type=p_payload->>'cosmetic_type' and cosmetic_key=p_payload->>'cosmetic_key';
    if not found then raise exception 'Avatar cosmetic catalog item not found';end if;
    if exists(select 1 from public.bf_avatar_cosmetics where user_id=target and cosmetic_type=avatar.cosmetic_type and cosmetic_key=avatar.cosmetic_key) then
      raise exception 'Player already owns this avatar style';
    end if;
    old_state:=jsonb_build_object('cosmetic_type',avatar.cosmetic_type,'cosmetic_key',avatar.cosmetic_key,'name',avatar.display_name,'owned',false);
  else
    if coalesce(p_payload->>'duration','') not in ('permanent','30_days') then
      raise exception 'Choose a permanent or 30-day username effect';
    end if;
    select * into effect from public.bf_ranked_effects where key=p_payload->>'effect_key';
    if not found then raise exception 'Username effect not found';end if;
    select exists(select 1 from public.bf_ranked_effect_ownership where user_id=target and effect_key=effect.key) into owned;
    old_state:=jsonb_build_object(
      'effect_key',effect.key,'effect_name',effect.name,'duration',p_payload->>'duration',
      'permanently_owned',owned,'permanent_effect',profile_row.username_effect,
      'temporary_effect',case when profile_row.temporary_username_effect_until>clock_timestamp() then profile_row.temporary_username_effect else null end,
      'temporary_effect_until',case when profile_row.temporary_username_effect_until>clock_timestamp() then profile_row.temporary_username_effect_until else null end
    );
  end if;

  insert into public.bf_admin_adjustments(actor_id,actor_username,target_id,request_id,action,reason,payload,"before","after")
  values(actor,(select username from public.profiles where id=actor),target,req,p_action,why,p_payload-'request_id',old_state,'{}')
  returning * into receipt;

  if p_action='grant_coin_shields' then
    insert into public.bf_coin_shield_ledger(user_id,event_key,source,delta,details)
    values(target,'admin:'||actor::text||':'||req::text,'admin_support',qty,
      jsonb_build_object('actor_id',actor,'reason',why,'adjustment_id',receipt.id));
    insert into public.bf_coin_shields(user_id,balance,updated_at)
      values(target,qty,clock_timestamp())
      on conflict(user_id) do update
        set balance=public.bf_coin_shields.balance+excluded.balance,updated_at=clock_timestamp();
    select coalesce(balance,0) into new_balance from public.bf_coin_shields where user_id=target;
    new_state:=old_state||jsonb_build_object('coin_shields',coalesce(new_balance,0),'granted',qty);
  elsif p_action='grant_avatar_cosmetic' then
    insert into public.bf_avatar_cosmetics(user_id,cosmetic_type,cosmetic_key,source,source_adjustment)
    values(target,avatar.cosmetic_type,avatar.cosmetic_key,'admin',receipt.id);
    new_state:=old_state||jsonb_build_object('owned',true,'source_adjustment',receipt.id);
  elsif p_payload->>'duration'='permanent' then
    insert into public.bf_ranked_effect_ownership(user_id,effect_key)
      values(target,effect.key) on conflict(user_id,effect_key) do nothing;
    update public.profiles set username_effect=effect.key where id=target;
    new_state:=old_state||jsonb_build_object('permanently_owned',true,'permanent_effect',effect.key);
  else
    active_until:=case
      when profile_row.temporary_username_effect_until>clock_timestamp()
        then profile_row.temporary_username_effect_until+interval '30 days'
      else clock_timestamp()+interval '30 days'
    end;
    update public.profiles
      set temporary_username_effect=effect.key,temporary_username_effect_until=active_until
      where id=target;
    new_state:=old_state||jsonb_build_object('temporary_effect',effect.key,'temporary_effect_until',active_until);
  end if;

  update public.bf_admin_adjustments set "after"=new_state where id=receipt.id returning * into receipt;
  return jsonb_build_object('player',public.bf_admin_player_summary(target),'adjustment',to_jsonb(receipt),'already_applied',false);
end $$;
revoke all on function public.bf_admin_player_adjust(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_admin_player_adjust(text,jsonb) to authenticated;

-- Add temporary effects to the existing public leaderboard result while keeping
-- the permanent effect stored and equipped independently in profiles.username_effect.
alter function public.bf_ranked_state() rename to bf_ranked_state_before_temporary_effects;
revoke all on function public.bf_ranked_state_before_temporary_effects() from public,anon,authenticated;
create function public.bf_ranked_state()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  result jsonb;
  board jsonb;
begin
  result:=public.bf_ranked_state_before_temporary_effects();
  if result is null then return null;end if;
  select coalesce(jsonb_agg(
    e.value||jsonb_build_object(
      'temporary_username_effect',p.temporary_username_effect,
      'temporary_username_effect_until',p.temporary_username_effect_until
    ) order by e.ordinality
  ),'[]'::jsonb)
  into board
  from jsonb_array_elements(coalesce(result->'leaderboard','[]'::jsonb)) with ordinality as e(value,ordinality)
  left join public.profiles p on p.id::text=e.value->>'user_id';
  return jsonb_set(result,'{leaderboard}',board,true);
end $$;
revoke all on function public.bf_ranked_state() from public,anon,authenticated;
grant execute on function public.bf_ranked_state() to authenticated;

notify pgrst,'reload schema';
commit;
