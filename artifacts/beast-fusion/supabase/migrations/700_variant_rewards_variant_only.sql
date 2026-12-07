begin;
set local lock_timeout = '5s';

-- This helper may still be used by older internal code, but it must never
-- manufacture a parent card as a side effect of granting a variant.
create or replace function public.bf_ranked_base_card(p_user uuid,p_identity text)
returns public.cards
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare c public.cards;
begin
 if p_user is null or p_identity is null then return null;end if;
 if p_identity like 'animal:%' then
  select * into c from public.cards
   where owner_id=p_user and standalone_variant_id is null
    and (discovery_identity=p_identity or source_catalog_id::text=substring(p_identity,8))
   order by case when discovery_identity=p_identity then 0 else 1 end,created_at,id
   limit 1;
 else
  select * into c from public.cards
   where owner_id=p_user and standalone_variant_id is null and discovery_identity=p_identity
   order by created_at,id limit 1;
 end if;
 return c;
end
$$;
comment on function public.bf_ranked_base_card(uuid,text) is
 'Returns an already-owned parent card only; variant rewards never create parent cards.';

-- Remove the old parent-card side reward from remaining variant-grant callers.
do $patch_parent_card_reward_callers$
declare target regprocedure;definition text;patched text;
begin
 foreach target in array array[
  'public.bf_daily_spinner_claim(uuid)'::regprocedure,
  'public.bf_paid_spinner_one(uuid,uuid,integer)'::regprocedure,
  'public.bf_ranked_champion_bonus(uuid,text,date)'::regprocedure,
  'public.bf_ranked_settle()'::regprocedure,
  'public.bf_ranked_variant(uuid)'::regprocedure,
  'public.bf_ranked_variant(uuid,boolean)'::regprocedure
 ] loop
  definition:=pg_get_functiondef(target);
  if position('public.bf_ranked_base_card(' in definition)=0 then
   if position('variant rewards never grant parent cards' in lower(definition))=0 then
    raise exception 'Unexpected variant reward definition for %',target;
   end if;
   continue;
  end if;
  patched:=regexp_replace(definition,
   $pattern$^[[:blank:]]*(perform public[.]bf_ranked_base_card[(][^;]*;|[a-z_]+:=public[.]bf_ranked_base_card[(][^;]*;)[[:blank:]]*$pattern$,
   '-- Variant rewards never grant parent cards.','gm');
  if patched=definition then raise exception 'Could not remove parent-card reward from %',target;end if;
  execute patched;
 end loop;
end
$patch_parent_card_reward_callers$;

-- Return the actual playable variant card in reward receipts, not its parent.
do $patch_minigame_variant_receipts$
declare target regprocedure;definition text;old_insert text;query_marker text;
begin
 old_insert:=$old$insert into public.bf_variant_ownership(user_id,variant_id) values(p_user,variant.id)
    on conflict do nothing;$old$;
 query_marker:='select * into base_card from public.cards';
 foreach target in array array[
  'public.bf_minigame_league_claim_gift(uuid,uuid,text,text)'::regprocedure,
  'public.bf_minigame_win_card_deliver(uuid,text,uuid)'::regprocedure
 ] loop
  definition:=pg_get_functiondef(target);
  if position('base_card:=public.bf_ranked_base_card(p_user,variant.parent_identity);' in definition)>0 then
   definition:=replace(definition,
    'base_card:=public.bf_ranked_base_card(p_user,variant.parent_identity);',
    '-- Parent cards are not included in variant rewards.');
  elsif position('parent cards are not included in variant rewards' in lower(definition))=0 then
   raise exception 'Unexpected variant reward card lookup in %',target;
  end if;
  if position(query_marker in definition)=0 then
   if position(old_insert in definition)=0 then raise exception 'Variant ownership insert not found in %',target;end if;
   definition:=replace(definition,old_insert,old_insert||chr(10)||
    '   select * into base_card from public.cards'||chr(10)||
    '    where owner_id=p_user and standalone_variant_id=variant.id'||chr(10)||
    '    order by created_at,id limit 1;'||chr(10)||
    '   if base_card.id is null then raise exception '||quote_literal('Playable variant card is missing after its reward was granted')||';end if;');
  end if;
   if position('card_json:=to_jsonb(base_card);' in definition)>0 then
    definition:=replace(definition,'card_json:=to_jsonb(base_card);',
     'card_json:=to_jsonb(base_card)||jsonb_build_object('||chr(10)||
     '    ''variant_id'',variant.id,''variant_label'',variant.label,''shared_image_path'',variant.image_path);');
   else
    definition:=regexp_replace(definition,
     $pattern$card_json:=to_jsonb[(]base_card[)][|][|]jsonb_build_object[(][^;]*[)];$pattern$,
     'card_json:=to_jsonb(base_card)||jsonb_build_object('||chr(10)||
     '    ''variant_id'',variant.id,''variant_label'',variant.label,''shared_image_path'',variant.image_path);');
  end if;
  if position('card_json:=to_jsonb(base_card)||jsonb_build_object(' in definition)=0 then
   raise exception 'Variant reward receipt is not returning its owned card in %',target;
  end if;
  execute definition;
 end loop;
end
$patch_minigame_variant_receipts$;

do $patch_quest_variant_receipt$
declare definition text;
begin
 definition:=pg_get_functiondef('public.bf_quest_claim(text,text)'::regprocedure);
 if position('base_card:=public.bf_ranked_base_card(uid,candidate.parent_identity);' in definition)>0 then
  definition:=replace(definition,
   'base_card:=public.bf_ranked_base_card(uid,candidate.parent_identity);',
   '-- Parent cards are not included in variant rewards.');
 elsif position('parent cards are not included in variant rewards' in lower(definition))=0 then
  raise exception 'Unexpected lifelong quest variant card lookup';
 end if;
 if position('select * into base_card from public.cards' in definition)=0 then
  if position('perform public.bf_variant_add_copies(uid,candidate.id,1);' in definition)=0 then
   raise exception 'Lifelong quest variant ownership insert not found';
  end if;
  definition:=replace(definition,
   'perform public.bf_variant_add_copies(uid,candidate.id,1);',
   'perform public.bf_variant_add_copies(uid,candidate.id,1);'||chr(10)||
   '      select * into base_card from public.cards'||chr(10)||
   '       where owner_id=uid and standalone_variant_id=candidate.id'||chr(10)||
   '       order by created_at,id limit 1;'||chr(10)||
   '      if base_card.id is null then raise exception '||quote_literal('Playable variant card is missing after its reward was granted')||';end if;');
 end if;
 if position('card_json:=to_jsonb(base_card);' in definition)>0 then
  definition:=replace(definition,'card_json:=to_jsonb(base_card);',
   'card_json:=to_jsonb(base_card)||jsonb_build_object('||chr(10)||
   '    ''variant_id'',candidate.id,''variant_label'',candidate.label,''shared_image_path'',candidate.image_path);');
 else
  definition:=regexp_replace(definition,
   $pattern$card_json:=to_jsonb[(]base_card[)][|][|]jsonb_build_object[(][^;]*[)];$pattern$,
   'card_json:=to_jsonb(base_card)||jsonb_build_object('||chr(10)||
   '    ''variant_id'',candidate.id,''variant_label'',candidate.label,''shared_image_path'',candidate.image_path);');
 end if;
 if position('card_json:=to_jsonb(base_card)||jsonb_build_object(' in definition)=0 then
  raise exception 'Lifelong quest receipt is not returning its owned variant card';
 end if;
 execute definition;
end
$patch_quest_variant_receipt$;

-- Weekly raid rewards grant only the event variant; its ownership trigger
-- creates the standalone variant card without restoring the parent.
create or replace function public.bf_raid_grant(p_user uuid,p_message uuid)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare a public.bf_raid_awards;v public.bf_card_variants;previous text;
begin
 select * into a from public.bf_raid_awards where user_id=p_user and message_id=p_message;
 if a.event_id is null or not exists(
  select 1 from public.bf_raid_events where id=a.event_id and status='settled'
 ) then raise exception 'Raid award not found';end if;
 select * into v from public.bf_card_variants where id=a.variant_id and raid_event_id=a.event_id;
 if v.id is null then raise exception 'Raid prize is unavailable; your inbox award is retained';end if;
 previous:=coalesce(current_setting('bf.raid_claim_message',true),'');
 perform set_config('bf.raid_claim_message',p_message::text,true);
 insert into public.bf_variant_ownership(user_id,variant_id)
  values(p_user,v.id) on conflict do nothing;
 perform set_config('bf.raid_claim_message',previous,true);
 return public.bf_variant_info(v.id);
end
$$;

select pg_notify('pgrst','reload schema');
commit;
