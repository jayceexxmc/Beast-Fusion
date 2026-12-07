begin;
do $$
declare s jsonb;c jsonb;i integer;j integer;biomes integer;n integer;seen jsonb:='{}';
 points integer[];u uuid:=gen_random_uuid();deck public.decks;m public.matches;r jsonb;mode text;
begin
 for i in 1..500 loop
  s:=public.bf_ranked_schedule();
  if jsonb_array_length(s)<>6 then raise exception 'Not six turns';end if;
  if not exists(select 1 from jsonb_array_elements(s)x where x->>'rank'='Range')
    or not exists(select 1 from jsonb_array_elements(s)x where jsonb_array_length(x->'biomes')=2)
    then raise exception 'No guaranteed variety';end if;
  for c in select value from jsonb_array_elements(s) loop
   if not (c->>'ranked')::boolean then raise exception 'Ranked flag lost';end if;
   biomes:=jsonb_array_length(c->'biomes');
   if biomes not in(1,2) or biomes<>(select count(distinct value) from jsonb_array_elements_text(c->'biomes'))
      or exists(select 1 from jsonb_array_elements_text(c->'biomes')x where x not in ('Air','Water','Earth'))
     then raise exception 'Invalid elements';end if;
   if c->>'rank'='Range' then
    if jsonb_array_length(c->'powers')<>3 or 3<>(select count(distinct value) from jsonb_array_elements(c->'powers'))
     or exists(select 1 from jsonb_array_elements_text(c->'powers')x where x::integer not between 0 and 10)
     then raise exception 'Invalid number target';end if;
    seen:=seen||jsonb_build_object((c->'powers')::text,true);
   end if;
  end loop;
 end loop;
 if (select count(*) from jsonb_object_keys(seen))<100 then raise exception 'Number sets are not varied';end if;
 -- Explicit non-contiguous target with Power 0, multiple qualifying seats, dual elements and unconditional Mythic point.
 c:='{"ranked":true,"rank":"Range","powers":[0,4,5],"biomes":["Air","Water"],"category":"Fusion"}';
 points:=public.bf_score('[
  {"seat":0,"power":0,"element":"Earth","category":"Animal","rarity":"common"},
  {"seat":1,"power":4,"element":"Air","secondary_element":"Water","category":"Fusion","rarity":"mythical"},
  {"seat":2,"power":5,"element":"Earth","category":"Animal","rarity":"common"},
  {"seat":3,"power":8,"element":"Earth","category":"Animal","rarity":"mythical"}]',c);
 if points<>array[1,5,1,1] then raise exception 'Wrong Ranked points: %',points;end if;
 foreach mode in array array['Highest','Lowest'] loop
  points:=public.bf_score('[{"seat":0,"power":4,"element":"Earth","category":"Animal","rarity":"mythical"},
    {"seat":1,"power":4,"element":"Earth","category":"Animal","rarity":"common"}]',
    jsonb_build_object('ranked',true,'rank',mode,'biomes',jsonb_build_array('Air'),'category','Fusion'));
  if points<>array[2,1] then raise exception 'Tie or Mythic point lost';end if;
 end loop;
 -- Real solo and online starts, including attempts to choose Hard or Easy.
 update public.bf_catalog_presentation set art_only=false;
 insert into auth.users(id,email,raw_user_meta_data) values(u,'objective-tests@example.test','{"username":"ObjectiveTest"}');
 perform set_config('request.jwt.claim.sub',u::text,true);perform public.initialize_profile();
 select * into deck from public.save_deck('Objective test',(select array_agg(id) from(select id from public.cards where owner_id=u limit 12)x),null);
 foreach mode in array array['1v1','2v2','battle-royale'] loop
  select * into m from public.bf_ranked_start(mode,'hard',deck.id);
  if not m.ranked or m.difficulty<>'normal' then raise exception 'Solo did not enforce Ranked/Normal';end if;
  perform public.bf_solo_recover(m.id,true);
  r:=public.bf_online_action('create_room',jsonb_build_object('ranked',true,'mode',mode,'difficulty','easy','deck_id',deck.id,'auto_fill',false));
  if r->'room'->>'difficulty' is distinct from 'normal' or r->'room'->>'ranked' is distinct from 'true' then raise exception 'Room did not enforce Ranked/Normal';end if;
  perform public.bf_online_action('start_with_bots',jsonb_build_object('room_id',r->'room'->>'id'));
  s:=(select schedule from public.bf_rooms where id=(r->'room'->>'id')::uuid);
  if not exists(select 1 from jsonb_array_elements(s)x where x->>'rank'='Range')
     or not exists(select 1 from jsonb_array_elements(s)x where jsonb_array_length(x->'biomes')=2)
    then raise exception 'Online Ranked schedule lost';end if;
  -- Rollback-only fixture closure lets this account exercise all three modes.
  update public.bf_rooms set status='completed' where id=(r->'room'->>'id')::uuid;
  delete from public.bf_activity where user_id=u;
 end loop;
 select * into m from public.start_match('1v1','easy',deck.id);
 if m.ranked or m.difficulty<>'normal' or exists(select 1 from jsonb_array_elements(m.schedule)x where coalesce((x->>'ranked')::boolean,false) or x->>'rank' not in ('Highest','Lowest'))
   then raise exception 'Casual was changed or Easy bypassed Normal';end if;
end $$;
rollback;
