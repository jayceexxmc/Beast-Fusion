-- Run after migrations through 079 on a disposable or development database.
begin;
do $$
declare
  u uuid:=gen_random_uuid();
  s jsonb;
  result jsonb;
  first_type text;
  first_key text;
  second_key text;
  unowned_type text;
  unowned_key text;
  catalog_count integer;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(u,'avatar-level-'||u||'@game.test',jsonb_build_object('username','StyleMilestoneTester'));
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.initialize_profile();

  s:=public.bf_level_avatar_state();
  assert jsonb_array_length(s->'milestones')=10;
  assert (s->>'available_count')::integer=74;
  update public.profiles set total_xp=700,level=public.level_for_xp(700) where id=u;
  assert public.level_for_xp(700)=5;
  assert exists(select 1 from public.bf_level_avatar_rewards where user_id=u and level=5 and status='pending');
  result:=public.bf_level_avatar_rewards_collect();
  assert jsonb_array_length(result->'just_awarded')=1;
  assert result->'just_awarded'->0->>'level'='5';
  assert result->'just_awarded'->0->>'kind'='avatar';
  first_type:=result->'just_awarded'->0->>'cosmetic_type';
  first_key:=result->'just_awarded'->0->>'cosmetic_key';
  assert first_type in ('border','hat') and first_key is not null;
  assert(select count(*)=1 from public.bf_avatar_cosmetics where user_id=u);
  s:=public.bf_avatar_cosmetics_state();
  if first_type='border' then assert s->'border_keys' ? first_key;
  else assert s->'hat_keys' ? first_key; end if;
  s:=public.bf_level_avatar_state();
  assert (s->>'available_count')::integer=73;
  assert jsonb_array_length(public.bf_level_avatar_rewards_collect()->'just_awarded')=0;

  -- A previously unowned style cannot be equipped by editing the profile.
  select c.cosmetic_type,c.cosmetic_key into unowned_type,unowned_key
  from public.bf_avatar_cosmetic_catalog c
  where not exists(select 1 from public.bf_avatar_cosmetics i
    where i.user_id=u and i.cosmetic_type=c.cosmetic_type and i.cosmetic_key=c.cosmetic_key)
  limit 1;
  begin
    if unowned_type='border' then update public.profiles set avatar_border=unowned_key where id=u;
    else update public.profiles set avatar_hat=unowned_key where id=u; end if;
    raise exception 'An unowned avatar style was equipped';
  exception when insufficient_privilege then null;
  end;
  if first_type='border' then update public.profiles set avatar_border=first_key where id=u;
  else update public.profiles set avatar_hat=first_key where id=u; end if;

  -- The tenth-level award is distinct, while the profile's first style remains equipped.
  update public.profiles set total_xp=2700,level=public.level_for_xp(2700) where id=u;
  result:=public.bf_level_avatar_rewards_collect();
  assert jsonb_array_length(result->'just_awarded')=1;
  second_key:=result->'just_awarded'->0->>'cosmetic_key';
  assert (result->'just_awarded'->0->>'level')::integer=10;
  assert not (result->'just_awarded'->0->>'cosmetic_type'=first_type
      and second_key=first_key);
  assert (select count(*)=2 from public.bf_avatar_cosmetics where user_id=u);
  assert (public.bf_level_avatar_state()->>'available_count')::integer=72;

  -- With all styles owned, an earned reward stays pending; after a style is made
  -- available again, collection grants that style once rather than a duplicate.
  insert into public.bf_avatar_cosmetics(user_id,cosmetic_type,cosmetic_key,source)
  select u,cosmetic_type,cosmetic_key,'legacy' from public.bf_avatar_cosmetic_catalog
  on conflict do nothing;
  update public.profiles set total_xp=5950,level=public.level_for_xp(5950) where id=u;
  result:=public.bf_level_avatar_rewards_collect();
  assert jsonb_array_length(result->'just_awarded')=0;
  assert (result->>'pending_count')::integer=1;
  assert (public.bf_level_avatar_state()->>'available_count')::integer=0;

  select c.cosmetic_type,c.cosmetic_key into unowned_type,unowned_key
  from public.bf_avatar_cosmetic_catalog c
  where not exists(select 1 from public.bf_level_avatar_rewards r
      where r.user_id=u and r.status='awarded' and r.cosmetic_type=c.cosmetic_type and r.cosmetic_key=c.cosmetic_key)
    and not exists(select 1 from public.profiles p
      where p.id=u and ((c.cosmetic_type='border' and p.avatar_border=c.cosmetic_key)
        or (c.cosmetic_type='hat' and p.avatar_hat=c.cosmetic_key)))
  limit 1;
  delete from public.bf_avatar_cosmetics
  where user_id=u and cosmetic_type=unowned_type and cosmetic_key=unowned_key;
  result:=public.bf_level_avatar_rewards_collect();
  assert jsonb_array_length(result->'just_awarded')=1;
  assert result->'just_awarded'->0->>'cosmetic_type'=unowned_type;
  assert result->'just_awarded'->0->>'cosmetic_key'=unowned_key;
  assert (result->>'pending_count')::integer=0;

  select count(*) into catalog_count from public.bf_avatar_cosmetic_catalog;
  assert catalog_count=74;
  assert not has_table_privilege('authenticated','public.bf_avatar_cosmetics','INSERT');
  assert not has_table_privilege('authenticated','public.bf_avatar_cosmetics','UPDATE');
  assert has_function_privilege('authenticated','public.bf_level_avatar_rewards_collect(boolean)','EXECUTE');
  assert not has_function_privilege('anon','public.bf_level_avatar_rewards_collect(boolean)','EXECUTE');
end $$;
rollback;
