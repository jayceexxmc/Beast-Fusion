begin;

-- Keep the Animated/GIF classifier aligned with the Featured Shop price rule.
-- The existing one-token path only selects standard variants; Unique crates
-- retain their existing pool and may still award either kind of variant.
create or replace function public.bf_ranked_variant(p_user uuid,p_animated boolean) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare v public.bf_card_variants;c public.cards;
begin
 select cv.* into v from public.bf_card_variants cv
 where cv.active
 and not public.bf_catalog_retired(cv.parent_identity)
 and not cv.ranked_prize
 and cv.raid_event_id is null
 and cv.room_raid_template_id is null
 and cv.discovered_at is null
 and (cv.parent_identity like 'animal:%' or exists(select 1 from public.cards base where base.discovery_identity=cv.parent_identity))
 and (not(select art_only from public.bf_catalog_presentation) or cv.image_path is not null)
 and p_animated=(
  lower(coalesce(cv.label,'')) ~ '(^|[^[:alpha:]])animated([^[:alpha:]]|$)'
  or right(lower(coalesce(cv.image_path,'')),4)='.gif'
 )
 order by gen_random_uuid()
 limit 1
 for update skip locked;
 if v.id is null then return null;end if;
 c:=public.bf_ranked_base_card(p_user,v.parent_identity);
 update public.bf_card_variants
 set founder_id=p_user,founder_username=(select username from public.profiles where id=p_user),discovered_at=clock_timestamp()
 where id=v.id and discovered_at is null;
 insert into public.bf_variant_ownership(user_id,variant_id) values(p_user,v.id) on conflict do nothing;
 return public.bf_variant_info(v.id);
end $$;

-- This selector is an internal helper; the authenticated caller uses the
-- existing bf_ranked_action RPC, which enforces the token cost and ownership.
revoke all on function public.bf_ranked_variant(uuid,boolean) from public,anon,authenticated;

do $patch$
declare definition text;old text;replacement text;
begin
 definition:=pg_get_functiondef('public.bf_ranked_action(text,jsonb)'::regprocedure);

 old:=$old$  elsif p_action in('open_unique','redeem_variant_token') then$old$;
 replacement:=$new$  elsif p_action in('open_unique','redeem_variant_token','redeem_animated_variant') then$new$;
 if position(old in definition)=0 then raise exception 'Could not find the Ranked variant-action branch';end if;
 definition:=replace(definition,old,replacement);

 old:=$old$   if p_action='redeem_variant_token' and inv.variant_tokens<1 then raise exception 'No variant tokens available';end if;
   variant:=public.bf_ranked_variant(uid);
   if p_action='redeem_variant_token' and variant is null then raise exception 'No eligible undiscovered variant is available. Your token is kept.';end if;$old$;
 replacement:=$new$   if p_action='redeem_variant_token' and inv.variant_tokens<1 then raise exception 'No variant tokens available';end if;
   if p_action='redeem_animated_variant' and inv.variant_tokens<10 then raise exception 'Ten variant tokens are required for an animated variant';end if;
   if p_action='redeem_animated_variant' then variant:=public.bf_ranked_variant(uid,true);
   elsif p_action='redeem_variant_token' then variant:=public.bf_ranked_variant(uid,false);
   else variant:=public.bf_ranked_variant(uid);end if;
   if p_action='redeem_variant_token' and variant is null then raise exception 'No eligible undiscovered variant is available. Your token is kept.';end if;
   if p_action='redeem_animated_variant' and variant is null then raise exception 'No eligible undiscovered animated variant is available. Your tokens are kept.';end if;$new$;
 if position(old in definition)=0 then raise exception 'Could not find the Ranked variant selection block';end if;
 definition:=replace(definition,old,replacement);

 old:=$old$   else update public.bf_ranked_inventory set variant_tokens=variant_tokens-1 where user_id=uid;end if;$old$;
 replacement:=$new$   elsif p_action='redeem_animated_variant' then update public.bf_ranked_inventory set variant_tokens=variant_tokens-10 where user_id=uid;
   else update public.bf_ranked_inventory set variant_tokens=variant_tokens-1 where user_id=uid;end if;$new$;
 if position(old in definition)=0 then raise exception 'Could not find the Ranked token deduction block';end if;
 definition:=replace(definition,old,replacement);

 execute definition;
end
$patch$;

commit;
