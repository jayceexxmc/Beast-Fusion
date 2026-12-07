begin;

create or replace function public.bf_blessed_mythic_card(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare is_duplicate boolean;candidate_count integer;choice integer;catalog_id uuid;
 template public.bf_animal_catalog;owned public.cards;
begin
 if p_user is null then raise exception 'Sign in to open your crate';end if;
 perform pg_advisory_xact_lock_shared(hashtextextended('bf-catalog-presentation',0));

 is_duplicate:=public.bf_random_int(100)<20;
 if is_duplicate then
  select count(*) into candidate_count from public.cards c
   join public.bf_crate_animal_pool a on a.id=c.source_catalog_id and a.rarity='mythical'
   where c.owner_id=p_user and c.category='Animal' and c.rarity='mythical' and c.copies<99;
 else
  select count(*) into candidate_count from public.bf_crate_animal_pool a
   where a.rarity='mythical' and not exists(
    select 1 from public.cards c where c.owner_id=p_user and c.source_catalog_id=a.id);
 end if;

 -- If one side of the 20/80 roll has no eligible cards, use the other side.
 if candidate_count=0 then
  is_duplicate:=not is_duplicate;
  if is_duplicate then
   select count(*) into candidate_count from public.cards c
    join public.bf_crate_animal_pool a on a.id=c.source_catalog_id and a.rarity='mythical'
    where c.owner_id=p_user and c.category='Animal' and c.rarity='mythical' and c.copies<99;
  else
   select count(*) into candidate_count from public.bf_crate_animal_pool a
    where a.rarity='mythical' and not exists(
     select 1 from public.cards c where c.owner_id=p_user and c.source_catalog_id=a.id);
  end if;
 end if;
 if candidate_count=0 then return null;end if;

 choice:=public.bf_random_int(candidate_count);
 if is_duplicate then
  select c.* into owned from public.cards c
   join public.bf_crate_animal_pool a on a.id=c.source_catalog_id and a.rarity='mythical'
   where c.owner_id=p_user and c.category='Animal' and c.rarity='mythical' and c.copies<99
   order by c.id offset choice limit 1 for update of c;
  if owned.id is null or owned.copies>=99 then return null;end if;
  update public.cards set copies=copies+1 where id=owned.id returning * into owned;
 else
  select a.id into catalog_id from public.bf_crate_animal_pool a
   where a.rarity='mythical' and not exists(
    select 1 from public.cards c where c.owner_id=p_user and c.source_catalog_id=a.id)
   order by a.id offset choice limit 1;
  if catalog_id is null then return null;end if;
  select * into template from public.bf_animal_catalog where id=catalog_id and rarity='mythical';
  if template.id is null then return null;end if;
  insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
   values(p_user,template.name,template.element,template.power,'Animal','mythical',template.id,template.species,template.art_seed,
    'A Mythic animal awarded from a Blessed Crate. Duplicate odds are 20% when both eligible pools are available.')
   returning * into owned;
 end if;
 return jsonb_build_object('card',to_jsonb(owned),'duplicate',is_duplicate);
end $$;

create or replace function public.bf_bible_open_crate(p_user uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.bf_bible_progress;r jsonb;pick integer;reward jsonb;
begin
 if p_user is null or p_request is null then raise exception 'Sign in to open your crate';end if;
 perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
 select * into s from public.bf_bible_progress where user_id=p_user for update;
 select receipt into r from public.bf_blessed_openings where user_id=p_user and request_id=p_request;
 if r is not null then return r;end if;
 if s.user_id is null or s.sealed_crates<1 then raise exception 'Earn a Blessed Crate by claiming six reading rewards';end if;
 pick:=coalesce(s.pending_outcome,public.bf_random_int(3));
 if pick=0 then
  reward:=public.bf_blessed_mythic_card(p_user);
  if reward is null then
   update public.bf_bible_progress set pending_outcome=0 where user_id=p_user;
   return jsonb_build_object('request_id',p_request,'outcome','unavailable','sealed_crates',s.sealed_crates,
    'message','No eligible Mythic animal is currently available. Your crate and selected Mythic-card reward are reserved; retry after the Mythic catalog has an eligible card. The outcome will not be rerolled.');
  end if;
  r:=jsonb_build_object('outcome','mythic_card','card',reward->'card','duplicate',(reward->>'duplicate')::boolean);
 elsif pick=1 then
  perform public.bf_credit_coins(p_user,'blessed-crate:'||p_request,'bible',1500,'{"reward":"blessed_crate"}');
  r:=jsonb_build_object('outcome','coins','coins',1500);
 else
  insert into public.bf_ranked_inventory(user_id) values(p_user) on conflict do nothing;
  update public.bf_ranked_inventory set variant_tokens=variant_tokens+1 where user_id=p_user;
  r:=jsonb_build_object('outcome','variant_token');
 end if;
 update public.bf_bible_progress set sealed_crates=sealed_crates-1,pending_outcome=null where user_id=p_user returning * into s;
 r:=r||jsonb_build_object('request_id',p_request,'sealed_crates',s.sealed_crates);
 insert into public.bf_blessed_openings(user_id,request_id,receipt) values(p_user,p_request,r);
 return r;
end $$;

revoke all on function public.bf_blessed_mythic_card(uuid) from public,anon,authenticated,service_role;
revoke all on function public.bf_bible_open_crate(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_bible_open_crate(uuid,uuid) to service_role;

notify pgrst,'reload schema';
commit;
