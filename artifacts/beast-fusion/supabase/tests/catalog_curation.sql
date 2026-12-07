begin;
update public.bf_catalog_presentation set art_only=false;
do $$
declare a uuid:=gen_random_uuid();u uuid:=gen_random_uuid();v uuid:=gen_random_uuid();actor uuid;animal uuid;key text;
 c public.cards;d public.decks;active public.matches;done public.matches;snap jsonb;history jsonb;r jsonb;
 starter text;first_credit jsonb;before_count integer;variant uuid;
begin
 insert into auth.users(id,email,raw_user_meta_data) values
 (a,'curation-admin@example.test','{"username":"CurationAdmin"}'),
 (u,'curation-one@example.test','{"username":"CurationOne"}'),
 (v,'curation-two@example.test','{"username":"CurationTwo"}');
 foreach actor in array array[a,u,v] loop
  perform set_config('request.jwt.claim.sub',actor::text,true);perform public.initialize_profile();
 end loop;
 insert into public.bf_admin_users(user_id) values(a);
 perform set_config('request.jwt.claim.sub',a::text,true);
 r:=public.bf_admin_action('create_animal',jsonb_build_object('name','QA Goby '||substring(a::text,1,8),'element','Air','power',7,'rarity','common','species','QA Goby'));
 animal:=(r->>'id')::uuid;key:=r->>'identity';
 insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,copies,image_path,crop_x,crop_y)
 values(u,'QA Goby','Air',7,'Animal','common',animal,2,u::text||'/private-test.png',42,31),
       (v,'QA Goby','Air',7,'Animal','common',animal,3,null,50,50);
 insert into public.bf_card_variants(parent_identity,label,created_by,create_request) values(key,'QA variant',a,gen_random_uuid()) returning bf_card_variants.id into variant;
 perform set_config('request.jwt.claim.sub',u::text,true);
 select * into d from public.save_deck('Before stats edit',
  (select array_agg(cid) from(select id cid from public.cards where owner_id=u order by (source_catalog_id is not null) desc,id limit 12)x),null);
 select * into active from public.start_match('1v1','normal',d.id);snap:=active.deck_snapshot;
 perform set_config('request.jwt.claim.sub',v::text,true);
 select * into d from public.save_deck('Before history edit',
  (select array_agg(cid) from(select id cid from public.cards where owner_id=v order by (source_catalog_id is not null) desc,id limit 12)x),null);
 select * into done from public.start_match('1v1','normal',d.id);perform public.bf_solo_recover(done.id,true);
 select deck_snapshot into history from public.matches where matches.id=done.id;
 begin perform public.bf_admin_update_card(key,'Water',0,'mythical');raise exception 'Non-admin changed stats';exception when raise_exception then if sqlerrm='Non-admin changed stats' then raise;end if;end;
 begin perform public.bf_admin_retire_card(key,true);raise exception 'Non-admin removed a card';exception when raise_exception then if sqlerrm='Non-admin removed a card' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',a::text,true);
 begin perform public.bf_admin_update_card(key,'Fire',0,'mythical');raise exception 'Accepted invalid element';exception when raise_exception then if sqlerrm='Accepted invalid element' then raise;end if;end;
 begin perform public.bf_admin_update_card(key,'Water',11,'mythical');raise exception 'Accepted invalid power';exception when raise_exception then if sqlerrm='Accepted invalid power' then raise;end if;end;
 begin perform public.bf_admin_update_card(key,'Water',0,'legendary');raise exception 'Accepted invalid rarity';exception when raise_exception then if sqlerrm='Accepted invalid rarity' then raise;end if;end;
 r:=public.bf_admin_update_card(key,'Water',0,'mythical');
 if (r->>'updated_cards')::int<>2 then raise exception 'Not all owners updated';end if;
 if exists(select 1 from public.cards where source_catalog_id=animal and (power<>0 or rarity<>'mythical' or element<>'Water')) then raise exception 'Stats not propagated';end if;
 select * into c from public.cards where owner_id=u and source_catalog_id=animal;
 if c.copies<>2 or c.image_path<>u::text||'/private-test.png' or c.crop_x<>42 or c.crop_y<>31 then raise exception 'Private art/copy data changed';end if;
 if (select deck_snapshot from public.matches where matches.id=active.id)<>snap or
    (select deck_snapshot from public.matches where matches.id=done.id)<>history then raise exception 'Match snapshots rewritten';end if;
 first_credit:=(select to_jsonb(x) from public.bf_discoveries x where kind='mythical' and animal_id=animal);
 perform public.bf_admin_update_card(key,'Water',1,'mythical');
 if first_credit is distinct from (select to_jsonb(x) from public.bf_discoveries x where kind='mythical' and animal_id=animal) then raise exception 'First finder was rewritten';end if;
 r:=public.bf_bestiary('animal','QA Goby','Water','mythical',0);
 if not exists(select 1 from jsonb_array_elements(r->'entries')x where x->>'identity'=key and x->>'power'='1') then raise exception 'Bestiary filters/metadata stale';end if;
 before_count:=(select sum(copies) from public.cards where source_catalog_id=animal);
 perform public.bf_admin_retire_card(key,true);
 if exists(select 1 from public.bf_crate_animal_pool where bf_crate_animal_pool.id=animal) or
  exists(select 1 from public.bf_crate_variant_pool where bf_crate_variant_pool.id=variant) or
  exists(select 1 from public.bf_crate_candidates(u,'fusion',true) where catalog_id=animal) then raise exception 'Retired card still eligible for drops';end if;
 r:=public.bf_bestiary('animal','QA Goby',null,null,0);
 if exists(select 1 from jsonb_array_elements(r->'entries')x where x->>'identity'=key) then raise exception 'Removed card still public';end if;
 r:=public.bf_admin_catalog('animal','QA Goby',0);
 if exists(select 1 from jsonb_array_elements(r->'entries')x where x->>'identity'=key) then raise exception 'Removed card still in active admin list';end if;
 r:=public.bf_admin_removed_catalog('animal','QA Goby',0);
 if not exists(select 1 from jsonb_array_elements(r->'entries')x where x->>'identity'=key and (x->>'retired')::boolean) then raise exception 'No restore list';end if;
 if before_count<>(select sum(copies) from public.cards where source_catalog_id=animal) then raise exception 'Removal deleted owned copies';end if;
 perform public.bf_admin_retire_card(key,false);
 if not exists(select 1 from public.bf_crate_animal_pool where bf_crate_animal_pool.id=animal) then raise exception 'Restore did not restore drops';end if;
 -- Starter metadata and duplicate-drop exclusion also work.
 select identity into starter from public.bf_starter_species order by identity limit 1;
 perform public.bf_admin_update_card(starter,'Earth',0,'epic');
 r:=public.bf_admin_catalog('starter','',0);
 if not exists(select 1 from jsonb_array_elements(r->'entries')x where x->>'identity'=starter and x->>'rarity'='epic' and x->>'power'='0') then raise exception 'Starter metadata stale';end if;
 perform public.bf_admin_retire_card(starter,true);
 if exists(select 1 from public.bf_crate_candidates(u,'fusion',true)p join public.cards x on x.id=p.card_id where x.discovery_identity=starter) then raise exception 'Removed starter still drops';end if;
 if has_function_privilege('anon','public.bf_admin_update_card(text,text,integer,text)','EXECUTE') or
   has_function_privilege('authenticated','public.bf_catalog_require_identity(text)','EXECUTE') then raise exception 'Unsafe privileges';end if;
end $$;
rollback;
