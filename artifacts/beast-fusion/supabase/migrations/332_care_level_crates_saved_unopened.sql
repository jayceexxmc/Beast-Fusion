begin;

-- Keep Care Den level claims quick: award crate inventory here and let players
-- open the saved crate from Collection, outside the level-claim transaction.
create or replace function public.bf_care_level_loot(p_user uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare roll integer:=public.bf_random_int(400);key text;cfg jsonb;result jsonb;
 t public.bf_animal_catalog;c public.cards;before_level integer;after_level integer;
begin
 if p_user is distinct from auth.uid() or p_request is null then raise exception 'Invalid level reward';end if;
 if roll<100 then
  update public.bf_care_wallets set fusion_cells=fusion_cells+1 where user_id=p_user;
  return jsonb_build_object('kind','fusion_cell','cells',1,'message','Level up! You earned 1 Fusion Cell.');
 elsif roll<175 then
  select x.key into key from public.bf_crate_types x
   where (public.bf_crate_config(x.key)->>'available')::boolean order by gen_random_uuid() limit 1;
  if key is null then raise exception 'No crate types are available';end if;
  cfg:=public.bf_crate_config(key);
  insert into public.bf_crate_inventory as inventory(user_id,crate_key,quantity)
   values(p_user,key,1)
   on conflict(user_id,crate_key) do update
    set quantity=inventory.quantity+1,updated_at=clock_timestamp();
  return jsonb_build_object(
   'kind','crate',
   'crate_key',key,
   'message','Level up! You earned a free '||(cfg->>'name')||'. It is waiting in your unopened crates.'
  );
 elsif roll<250 then
  select level into before_level from public.profiles where id=p_user for update;
  perform set_config('bf.reward_match_id','',true);perform set_config('bf.reward_room_id','',true);
  update public.profiles set total_xp=total_xp+250,level=public.level_for_xp(total_xp+250)
   where id=p_user returning level into after_level;
  return jsonb_build_object('kind','account_xp','account_xp',250,'level_before',before_level,
   'level_after',after_level,'message','Level up! You earned 250 account XP.');
 elsif roll<325 then
  perform public.bf_credit_coins(p_user,'care:level:'||p_request,'care',250,jsonb_build_object('request_id',p_request));
  return jsonb_build_object('kind','coins','coins',250,'message','Level up! You earned 250 coins.');
 else
  select * into t from public.bf_illustrated_reward_pool(p_user) order by gen_random_uuid() limit 1;
  if t.id is null then
   perform public.bf_credit_coins(p_user,'care:level:'||p_request,'care',250,
    jsonb_build_object('request_id',p_request,'fallback','no_illustrated_card_available'));
   return jsonb_build_object('kind','coins','coins',250,
    'message','No illustrated card was available, so you earned 250 coins instead.');
  end if;
  select * into c from public.cards where owner_id=p_user and source_catalog_id=t.id for update;
  if c.id is null then
   insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
    values(p_user,t.name,t.element,t.power,'Animal',t.rarity,t.id,t.species,t.art_seed,'Earned through a Care Den level-up.')
    returning * into c;
  else update public.cards set copies=copies+1 where id=c.id returning * into c;
  end if;
  return jsonb_build_object('kind','card','card',to_jsonb(c)||jsonb_build_object(
   'shared_name',t.name,
   'shared_image_path',(select art.image_path from public.bf_shared_defaults art
     where art.identity='animal:'||t.id::text)),
   'message','Level up! You found '||t.name||'.');
 end if;
end $$;

revoke all on function public.bf_care_level_loot(uuid,uuid) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
