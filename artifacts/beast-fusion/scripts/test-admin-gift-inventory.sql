-- Synthetic identities and actual gift actions, only in a disposable clone.
begin;
do $test$
declare actor uuid:=gen_random_uuid();recipient uuid:=gen_random_uuid();
 opts jsonb;j jsonb;again jsonb;p jsonb;req uuid;v text;
 audit_count bigint;before_coins bigint;before_xp bigint;
begin
 insert into auth.users(id,email,raw_user_meta_data) values
  (actor,'gift-admin@qa.example.test','{"username":"gift_admin_qa"}'),
  (recipient,'gift-player@qa.example.test','{"username":"gift_player_qa"}');
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform public.initialize_profile();
 perform set_config('request.jwt.claim.sub',recipient::text,true);
 perform public.initialize_profile();
 insert into public.bf_admin_users(user_id) values(actor);
 insert into public.bf_ranked_effects(key,name) values
  ('qa-gift-permanent','QA Permanent Style'),('qa-gift-temporary','QA Temporary Style');
 insert into public.bf_avatar_cosmetic_catalog(cosmetic_type,cosmetic_key,display_name) values
  ('border','qa-gift-border','QA Gift Border'),('hat','qa-gift-hat','QA Gift Hat');

 begin
  perform public.bf_admin_player_gift_options(recipient);
  raise exception 'Non-admin inventory access was allowed';
 exception when others then if sqlerrm<>'Admin access required' then raise;end if;end;
 perform set_config('request.jwt.claim.sub','',true);
 begin
  perform public.bf_admin_player_gift_options(recipient);
  raise exception 'Unauthenticated inventory access was allowed';
 exception when others then if sqlerrm<>'Admin access required' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 begin
  perform public.bf_admin_player_gift_options(gen_random_uuid());
  raise exception 'Missing recipient was accepted';
 exception when others then if sqlerrm<>'Player account not found' then raise;end if;end;

 select count(*) into audit_count from public.bf_admin_adjustments;
 select total_xp into before_xp from public.profiles where id=recipient;
 select coalesce((select balance from public.bf_wallets where user_id=recipient),0) into before_coins;
 opts:=public.bf_admin_player_gift_options(recipient);
 if jsonb_typeof(opts->'coin_shields')<>'number'
  or jsonb_typeof(opts->'avatar_cosmetics')<>'array'
  or jsonb_typeof(opts->'owned_avatar_cosmetics')<>'array'
  or jsonb_typeof(opts->'username_effects')<>'array'
  or not opts?'supporter_until' then raise exception 'Incomplete gift inventory contract';end if;
 if not exists(select 1 from jsonb_array_elements(opts->'username_effects') e
   where e->>'key'='qa-gift-permanent' and e->>'name'='QA Permanent Style'
    and e->'owned'='false'::jsonb and e->'equipped'='false'::jsonb) then
  raise exception 'Username catalog lookup or default ownership incorrect';end if;
 perform public.bf_admin_player_gift_options(recipient);
 if (select count(*) from public.bf_admin_adjustments)<>audit_count
  or coalesce((select balance from public.bf_wallets where user_id=recipient),0)<>before_coins
  or (select total_xp from public.profiles where id=recipient)<>before_xp then
  raise exception 'Read-only inventory lookup changed player rewards';end if;

 req:=gen_random_uuid();
 p:=jsonb_build_object('target_id',recipient,'request_id',req,'reason','QA gift verification','quantity',3);
 j:=public.bf_admin_player_adjust('grant_coin_shields',p);
 again:=public.bf_admin_player_adjust('grant_coin_shields',p);
 if again->'already_applied'<>'true'::jsonb or
  (public.bf_admin_player_gift_options(recipient)->>'coin_shields')::integer<>(opts->>'coin_shields')::integer+3 then
  raise exception 'Shield grant/replay failed';end if;

 foreach v in array array['border','hat'] loop
  req:=gen_random_uuid();
  p:=jsonb_build_object('target_id',recipient,'request_id',req,'reason','QA gift verification',
   'cosmetic_type',v,'cosmetic_key','qa-gift-'||v);
  perform public.bf_admin_player_adjust('grant_avatar_cosmetic',p);
  again:=public.bf_admin_player_adjust('grant_avatar_cosmetic',p);
  opts:=public.bf_admin_player_gift_options(recipient);
  if again->'already_applied'<>'true'::jsonb or not exists(
   select 1 from jsonb_array_elements(opts->'owned_avatar_cosmetics') e
    where e->>'type'=v and e->>'key'='qa-gift-'||v) then
   raise exception 'Avatar % grant/replay failed',v;end if;
 end loop;

 foreach v in array array['permanent','30_days'] loop
  req:=gen_random_uuid();
  p:=jsonb_build_object('target_id',recipient,'request_id',req,'reason','QA gift verification',
   'effect_key',case when v='permanent' then 'qa-gift-permanent' else 'qa-gift-temporary' end,'duration',v);
  perform public.bf_admin_player_adjust('grant_username_effect',p);
  again:=public.bf_admin_player_adjust('grant_username_effect',p);
  opts:=public.bf_admin_player_gift_options(recipient);
  if again->'already_applied'<>'true'::jsonb or not exists(
   select 1 from jsonb_array_elements(opts->'username_effects') e
    where e->>'key'=p->>'effect_key' and e->'equipped'='true'::jsonb) then
   raise exception 'Username % grant/replay failed',v;end if;
 end loop;
 if opts->>'username_effect'<>'qa-gift-permanent' or opts->>'temporary_username_effect'<>'qa-gift-temporary'
  or (opts->>'temporary_username_effect_until')::timestamptz<=clock_timestamp()
  or not exists(select 1 from jsonb_array_elements(opts->'username_effects') e
   where e->>'key'='qa-gift-permanent' and e->'owned'='true'::jsonb) then
  raise exception 'Permanent and temporary effect ownership was not preserved';end if;

 req:=gen_random_uuid();
 j:=public.bf_supporter_admin_grant(recipient,req,'QA gift verification');
 again:=public.bf_supporter_admin_grant(recipient,req,'QA gift verification');
 opts:=public.bf_admin_player_gift_options(recipient);
 if again->'already_applied'<>'true'::jsonb or (opts->>'supporter_until')::timestamptz<=clock_timestamp()
  or (opts->>'supporter_until')::timestamptz is distinct from (j->>'expires_at')::timestamptz then
  raise exception 'Supporter grant/replay or inventory expiry failed';end if;
 if has_function_privilege('anon','public.bf_admin_player_gift_options(uuid)','EXECUTE')
  or not has_function_privilege('authenticated','public.bf_admin_player_gift_options(uuid)','EXECUTE') then
  raise exception 'Gift inventory function permissions incorrect';end if;
end $test$;
rollback;
