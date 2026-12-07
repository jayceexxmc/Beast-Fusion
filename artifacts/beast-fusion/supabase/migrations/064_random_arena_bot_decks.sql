begin;
create function public.bf_random_arena_bot_deck() returns jsonb
language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare deck jsonb;
begin
 -- Bulk catalog scans, never per-species eligibility RPCs or private player art.
 -- Public fusion discoveries currently expose single/dual elements only.
 with pool as(
  select jsonb_build_object('id',a.id,'source_catalog_id',a.id,'owner_id',null,
   'name',coalesce(s.name,a.name),'element',coalesce(s.element,a.element),'secondary_element',null,
   'tertiary_element',null,'power',coalesce(s.power,a.power),'rarity',coalesce(s.rarity,a.rarity),
   'category','Animal','species',a.species,'art_seed',a.art_seed,'copies',1,'crop_x',50,'crop_y',50,
   'image_path',case when s.image_path is not null then 'shared:'||s.image_path end,
   'shared_image_path',s.image_path,'cosmetics','{}'::jsonb) card
   from public.bf_crate_animal_pool a left join public.bf_shared_defaults s on s.identity='animal:'||a.id
  union all
  select jsonb_build_object('id',f.id,'owner_id',null,'discovery_identity',f.identity,
   'name',coalesce(s.name,f.name),'element',coalesce(s.element,f.element),'secondary_element',f.secondary_element,
   'tertiary_element',null,'power',coalesce(s.power,f.power),'rarity',coalesce(s.rarity,f.rarity),
   'category','Fusion','species',f.species,'art_seed',f.art_seed,'copies',1,'crop_x',50,'crop_y',50,
   'image_path','shared:'||s.image_path,'shared_image_path',s.image_path,'cosmetics','{}'::jsonb) card
   from public.bf_discoveries f join public.bf_shared_defaults s on s.identity=f.identity
   where f.kind='fusion' and not coalesce(s.retired,false) and s.image_path is not null
 ), grouped as(
  select card,row_number() over(partition by (card->>'power')::integer order by random()) n from pool
 ), chosen as(
  select card from grouped where n<=2 order by random() limit 12
 ), numbered as(
  select card,row_number() over()-1 slot from chosen
 )
 select jsonb_agg(card||jsonb_build_object('slot',slot) order by slot) into deck from numbered;
 if coalesce(jsonb_array_length(deck),0)<>12 then
  raise exception 'Not enough eligible public cards for a legal bot deck. The catalog needs 12 cards spanning at least six Power values (maximum two per Power).';
 end if;
 perform public.bf_assert_power_limit(deck);
 return deck;
end $$;
revoke all on function public.bf_random_arena_bot_deck() from public,anon,authenticated;

do $$
declare body text;old text;
begin
 body:=pg_get_functiondef('public.start_match(text,text,uuid,jsonb)'::regprocedure);
 old:='part:=part||jsonb_build_object(''deck'',public.bf_shuffle_deck(deck));';
 if strpos(body,old)=0 then raise exception 'Unexpected solo participant snapshot definition';end if;
 execute replace(body,old,'part:=part||jsonb_build_object(''deck'',public.bf_shuffle_deck(case when (part->>''is_human'')::boolean then deck else public.bf_random_arena_bot_deck() end));');
 body:=pg_get_functiondef('public.bf_fill(uuid)'::regprocedure);
 old:='case when r.mode=''2v2'' then mod(i,2) else i end,d);';
 if strpos(body,old)=0 then raise exception 'Unexpected bot fill definition';end if;
 execute replace(body,old,'case when r.mode=''2v2'' then mod(i,2) else i end,public.bf_random_arena_bot_deck());');
 body:=pg_get_functiondef('public.bf_start(uuid)'::regprocedure);
 old:='update public.bf_seats set deck=(select h.deck from public.bf_seats h where h.room_id=p_room and not h.is_bot order by h.seat limit 1) where room_id=p_room and is_bot;';
 if strpos(body,old)=0 then raise exception 'Unexpected bot start snapshot definition';end if;
 execute replace(body,old,'update public.bf_seats set deck=public.bf_random_arena_bot_deck() where room_id=p_room and is_bot;');
end $$;
notify pgrst,'reload schema';
commit;
