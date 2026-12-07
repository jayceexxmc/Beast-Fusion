\set ON_ERROR_STOP on
begin;
do $$ begin if current_database()<>'beast_fusion_test' then raise exception 'Disposable test DB required'; end if; end $$;
do $test$
declare a uuid:=gen_random_uuid();u uuid:=gen_random_uuid();v uuid:=gen_random_uuid();request uuid:=gen_random_uuid();
 payload jsonb;result jsonb;before_state jsonb;identity text;card uuid;foreign_card uuid;fusion uuid;parent_ids uuid[];room uuid;expected_version integer;
begin
 insert into auth.users(id,email,raw_user_meta_data) values
 (a,'support-admin@game.test','{"username":"SupportAdminRanger"}'),
 (u,'support-target@game.test','{"username":"SupportTargetRanger"}'),
 (v,'support-other@game.test','{"username":"SupportOtherRanger"}');
 perform public.bf_admin_grant(a);
 perform set_config('request.jwt.claim.sub',u::text,true);
 begin perform public.bf_admin_players('',0);raise exception 'Non-admin directory access accepted';
 exception when raise_exception then assert sqlerrm='Administrator access required';end;
 begin perform public.bf_admin_player_detail(v);raise exception 'Non-admin detail access accepted';
 exception when raise_exception then assert sqlerrm='Administrator access required';end;
 begin perform public.bf_admin_player_adjust('grant_resources',jsonb_build_object('target_id',u,'request_id',request,'reason','Restore missing coins','coins',100));
  raise exception 'Non-admin reward accepted';
 exception when raise_exception then assert sqlerrm='Administrator access required';end;
 perform set_config('request.jwt.claim.sub',a::text,true);
 result:=public.bf_admin_players('supporttarget',0);
 assert(result->>'total')::integer=1 and result->'players'->0->>'id'=u::text;
 assert not(result->'players'->0 ? 'email');
 before_state:=public.bf_admin_player_summary(u);
 payload:=jsonb_build_object('target_id',u,'request_id',request,'reason','Restore missing rewards','coins',123,'food',7,'fusion_cells',3);
 result:=public.bf_admin_player_adjust('grant_resources',payload);
 assert not(result->>'already_applied')::boolean;
 assert(result->'player'->>'coins')::integer=123 and (result->'player'->>'food')::integer=12 and (result->'player'->>'fusion_cells')::integer=3;
 assert(result->'player'->>'total_xp')::integer=0 and (result->'player'->>'level')::integer=1;
 result:=public.bf_admin_player_adjust('grant_resources',payload);
 assert(result->>'already_applied')::boolean and (result->'player'->>'coins')::integer=123;
 assert(select count(*)=1 from public.bf_coin_events where user_id=u and kind='admin');
 assert(select count(*)=1 from public.bf_admin_adjustments where target_id=u);
 begin perform public.bf_admin_player_adjust('grant_resources',payload||'{"coins":124}');raise exception 'Changed receipt accepted';
 exception when raise_exception then assert sqlerrm='This receipt belongs to a different adjustment';end;
 begin perform public.bf_admin_player_adjust('grant_resources',payload||jsonb_build_object('request_id',gen_random_uuid(),'coins',-1));raise exception 'Negative grant accepted';
 exception when raise_exception then assert sqlerrm='Resource grants must be whole nonnegative numbers';end;
 begin perform public.bf_admin_player_adjust('grant_resources',payload||jsonb_build_object('request_id',gen_random_uuid(),'coins',0.5));raise exception 'Fractional grant accepted';
 exception when raise_exception then assert sqlerrm='Resource grants must be whole nonnegative numbers';end;
 begin perform public.bf_admin_player_adjust('grant_resources',payload||jsonb_build_object('request_id',gen_random_uuid(),'coins',1000001));raise exception 'Excessive grant accepted';
 exception when raise_exception then assert sqlerrm like 'Grant at least one resource%';end;
 -- Existing cards keep Power, custom art, recipe, rarity and creation date.
 select id into card from public.cards where owner_id=u and power=0 limit 1;
 assert card is not null;
 before_state:=(select to_jsonb(c) from public.cards c where id=card);
 payload:=jsonb_build_object('target_id',u,'request_id',gen_random_uuid(),'reason','Replace lost card copies','source','owned','card_id',card,'copies',2);
 result:=public.bf_admin_player_adjust('grant_card',payload);
 assert(select copies=(before_state->>'copies')::integer+2 and power=0 and to_jsonb(c)-'copies'=before_state-'copies' from public.cards c where id=card);
 perform public.bf_admin_player_adjust('grant_card',payload);
 assert(select copies=(before_state->>'copies')::integer+2 from public.cards where id=card);
 select id into foreign_card from public.cards where owner_id=v limit 1;
 begin perform public.bf_admin_player_adjust('grant_card',payload||jsonb_build_object('request_id',gen_random_uuid(),'card_id',foreign_card));raise exception 'Foreign card accepted';
 exception when raise_exception then assert sqlerrm='That card does not belong to this player';end;
 begin perform public.bf_admin_player_adjust('grant_card',payload||jsonb_build_object('request_id',gen_random_uuid(),'copies',99));raise exception 'Copy limit accepted';
 exception when raise_exception then assert sqlerrm='A card can hold at most 99 owned copies';end;
 select 'animal:'||id into identity from public.bf_animal_catalog order by id limit 1;
 payload:=jsonb_build_object('target_id',u,'request_id',gen_random_uuid(),'reason','Restore missing catalog animal','source','catalog','identity',identity,'copies',3);
 perform public.bf_admin_player_adjust('grant_card',payload);
 assert(select copies=3 from public.cards where owner_id=u and discovery_identity=identity);
 perform public.bf_admin_player_adjust('grant_card',payload);
 assert(select copies=3 from public.cards where owner_id=u and discovery_identity=identity);
 select s.identity into identity from public.bf_starter_species s limit 1;
 perform public.bf_admin_player_adjust('grant_card',payload||jsonb_build_object('request_id',gen_random_uuid(),'identity',identity,'copies',1));
 -- Shared fusion templates resolve parents in the recipient's inventory, not the founder's.
 select array_agg(id) into parent_ids from(select id from public.cards where owner_id=v and category='Animal' order by id limit 2) c;
 perform set_config('request.jwt.claim.sub','',true);
 insert into public.cards(owner_id,name,element,secondary_element,power,category,rarity,recipe,fusion_duplicate_confirmed)
 values(v,'Support Fusion','Earth','Water',0,'Fusion','epic',jsonb_build_object('parents',to_jsonb(parent_ids)),true) returning id into fusion;
 perform set_config('request.jwt.claim.sub',a::text,true);
 select c.discovery_identity into identity from public.cards c where id=fusion;
 perform public.bf_admin_player_adjust('grant_card',payload||jsonb_build_object('request_id',gen_random_uuid(),'identity',identity,'copies',1));
 assert(select power=0 and secondary_element='Water' and category='Fusion' from public.cards where owner_id=u and discovery_identity=identity);
 assert(select fusion_cells=3 from public.bf_care_wallets where user_id=u);
 perform set_config('request.jwt.claim.sub',u::text,true);
 room:=public.bf_mini_lobby('create','{"game":"war","capacity":2}');
 perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',room));
 perform public.bf_mini_lobby('fill_bots',jsonb_build_object('room_id',room));
 perform public.bf_mini_lobby('start',jsonb_build_object('room_id',room));
 select r.version into expected_version from public.bf_mini_rooms r where id=room;
 perform public.bf_mini_commit(room,expected_version,'{"game":"war","marker":"unchanged","players":[{"seat":0,"name":"SupportTargetRanger"},{"seat":1,"name":"Otis Otterson"}]}');
 select r.version into expected_version from public.bf_mini_rooms r where id=room;
 perform set_config('request.jwt.claim.sub',a::text,true);
 -- Rename founder/lobby public names without changing stats or match rules.
 insert into public.bf_discoveries(kind,identity,name,element,power,rarity,founder_id,founder_username,discovered_at)
 values('mythical','support-fixture','Test mythic','Earth',0,'mythical',u,'SupportTargetRanger',now());
 payload:=jsonb_build_object('target_id',u,'request_id',gen_random_uuid(),'reason','Inappropriate username','username','FriendlySupportRanger');
 result:=public.bf_admin_player_adjust('rename',payload);
 assert result->'player'->>'username'='FriendlySupportRanger';
 assert(select founder_username='FriendlySupportRanger' from public.bf_discoveries d where d.identity='support-fixture');
 assert(select username='FriendlySupportRanger' from public.bf_mini_seats where room_id=room and user_id=u);
 assert(select r.state->'players'->0->>'name'='FriendlySupportRanger' and r.state->'players'->1->>'name'='Otis Otterson'
   and r.state->>'marker'='unchanged' and r.version=expected_version+1 from public.bf_mini_rooms r where id=room);
 assert(select total_xp=0 and level=1 and wins=0 and losses=0 from public.profiles where id=u);
 begin perform public.bf_admin_player_adjust('rename',payload||jsonb_build_object('request_id',gen_random_uuid(),'username','supportotherranger'));raise exception 'Duplicate name accepted';
 exception when raise_exception then assert sqlerrm='That username is already in use';end;
 begin perform public.bf_admin_player_adjust('rename',payload||jsonb_build_object('request_id',gen_random_uuid(),'username','<bad>'));raise exception 'Invalid name accepted';
 exception when raise_exception then assert sqlerrm like 'Use 3–24%';end;
 result:=public.bf_admin_player_detail(u,'',0);
 assert jsonb_array_length(result->'audit')=6;
 select array_agg(id) into parent_ids from(select id from public.cards where owner_id=a and category='Animal' order by id limit 2) c;
 begin
  insert into public.cards(owner_id,name,element,power,category,recipe,fusion_duplicate_confirmed)
  values(a,'Ordinary admin fusion','Earth',0,'Fusion',jsonb_build_object('parents',to_jsonb(parent_ids)),true);
  raise exception 'Ordinary admin fusion bypassed cell cost';
 exception when raise_exception then assert sqlerrm like 'One Fusion Cell is required%';end;
 assert not has_function_privilege('anon','public.bf_admin_player_adjust(text,jsonb)','execute');
 assert not has_function_privilege('authenticated','public.bf_admin_player_summary(uuid)','execute');
 assert not has_table_privilege('authenticated','public.bf_admin_adjustments','insert');
 assert not has_table_privilege('authenticated','public.bf_admin_adjustments','select');
 raise notice 'PASS: admin-only directory/detail/grants, exact resources, duplicate receipts, owned/catalog/starter/fusion cards, copy limits, unchanged Power/XP, names and audit.';
end $test$;
rollback;
