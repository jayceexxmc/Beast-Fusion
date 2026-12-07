begin;
-- This file is executed only in the disposable database clone.
create or replace function public.bf_is_admin() returns boolean language sql stable as $$
 select coalesce(current_setting('qa.admin',true),'false')='true'
$$;
do $test$
declare
 uid uuid:='f1970000-0000-4000-8000-000000000001';
 reviewer uuid:='f1970001-0000-4000-8000-000000000002';
 parents uuid[];earths uuid[];mythics uuid[];request uuid:=gen_random_uuid();
 result jsonb;replay jsonb;fusion_identity text;submission uuid;before_cells integer;details jsonb;card public.cards;legacy_copy uuid;
begin
 insert into auth.users(id,email,raw_user_meta_data) values
  (uid,'fusion-a@example.test','{"username":"fusion_qa_a"}'),(reviewer,'fusion-b@example.test','{"username":"fusion_qa_b"}');
 perform set_config('request.jwt.claim.sub',uid::text,true);
 perform public.initialize_profile();
 insert into public.bf_care_wallets(user_id,fusion_cells) values(uid,100) on conflict(user_id) do update set fusion_cells=100;
 with inserted as(
  insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,copies)
  select uid,left(a.name,40),a.element,a.power,'Animal',a.rarity,a.id,a.species,a.art_seed,12
  from(select distinct on(element)* from public.bf_crate_animal_pool where rarity='common' order by element,id)a returning id,element
 )select array_agg(id order by element) into parents from inserted;
 if cardinality(parents)<>3 then raise exception 'Fixture needs three common element lineages';end if;
 result:=public.bf_fusion_create_once(request,'Three element fixture','Air','Water',5,parents,null,true,'Earth');
 if result->'card'->>'tertiary_element'<>'Earth' then raise exception 'Non-Mythic third element was not persisted';end if;
 select fusion_cells into before_cells from public.bf_care_wallets where user_id=uid;
 replay:=public.bf_fusion_create_once(request,'Three element fixture','Air','Water',5,parents,null,true,'Earth');
 if replay<>result or before_cells<>(select fusion_cells from public.bf_care_wallets where user_id=uid) then raise exception 'Retry changed the result or spent twice';end if;
 begin
  perform public.bf_fusion_create_once(request,'Three element fixture','Air','Water',5,parents,null,true,null);
  raise exception using errcode='XX000',message='Changed request payload was accepted';
 exception when raise_exception then null;end;
 if exists(select 1 from public.cards where id=(result->'card'->>'id')::uuid and tertiary_element='Earth') is false then raise exception 'Reload lost the third element';end if;
 fusion_identity:=result->'card'->>'discovery_identity';
 if(select tertiary_element from public.bf_discoveries where kind='fusion' and bf_discoveries.identity=fusion_identity)<>'Earth' then raise exception 'Public discovery lost the third element';end if;
 raise notice 'PASS: common three-parent fusion, persisted third element, exactly-once retry, changed-payload rejection.';
 begin
  perform public.bf_fusion_create_once(gen_random_uuid(),'Invalid pair','Air','Earth',5,parents[1:2],null,true,'Water');
  raise exception using errcode='XX000',message='Two ingredients accepted a third element';
 exception when raise_exception then null;end;
 replay:=public.bf_fusion_create_once(gen_random_uuid(),'Legacy pair','Air','Earth',5,parents[1:2],null,true);
 if replay->'card'->>'tertiary_element' is not null then raise exception 'Legacy two-element request gained a third element';end if;
 begin
  perform public.bf_fusion_create_once(gen_random_uuid(),'Repeated element','Air','Air',5,parents,null,true,'Earth');
  raise exception using errcode='XX000',message='Repeated elements were accepted';
 exception when raise_exception then null;end;
 with inserted as(
  insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,copies)
  select uid,left(a.name,40),a.element,a.power,'Animal',a.rarity,a.id,a.species,a.art_seed,12
  from(select * from public.bf_crate_animal_pool a where rarity='common' and element='Earth'
   and not exists(select 1 from public.cards c where c.owner_id=uid and c.source_catalog_id=a.id) order by id limit 3)a returning id
 )select array_agg(id order by id) into earths from inserted;
 begin
  perform public.bf_fusion_create_once(gen_random_uuid(),'Wrong element','Earth','Water',5,earths,null,true,'Air');
  raise exception using errcode='XX000',message='Three Earth ingredients created Water/Air elements';
 exception when raise_exception then null;end;
 if before_cells-1<>(select fusion_cells from public.bf_care_wallets where user_id=uid) then raise exception 'Rejected drafts spent cells';end if;
 raise notice 'PASS: two-parent and repeated-element validation; Earth-only ingredients reject Water/Air without spending.';
 with inserted as(
  insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,copies)
  select uid,left(a.name,40),a.element,a.power,'Animal',a.rarity,a.id,a.species,a.art_seed,12
  from(select distinct on(element)* from public.bf_crate_animal_pool where rarity='mythical' order by element,id)a returning id,element
 )select array_agg(id order by element) into mythics from inserted;
 if cardinality(mythics)<>3 then raise exception 'Fixture needs three Mythic element lineages';end if;
 replay:=public.bf_fusion_create_once(gen_random_uuid(),'Legacy Mythic','Air','Water',5,mythics,null,true);
 if replay->'card'->>'tertiary_element' is null then raise exception 'Legacy triple-Mythic automatic element regressed';end if;
 replay:=public.bf_fusion_create_once(gen_random_uuid(),'Selected Mythic','Water','Earth',5,mythics,null,true,null);
 if replay->'card'->>'element'<>'Water' or replay->'card'->>'secondary_element'<>'Earth' or replay->'card'->>'tertiary_element' is not null then raise exception 'Explicit Mythic choices were overwritten';end if;
 raise notice 'PASS: legacy triple-Mythic requests retain auto elements; new clients can choose or clear a third element.';

 insert into public.bf_art_submissions(user_id,request_id,identity,kind,name,username,image_path)
 values(uid,gen_random_uuid(),fusion_identity,'fusion','Three element fixture','Fusion QA',uid||'/fixture.webp') returning id into submission;
 details:=public.bf_fusion_review_details(fusion_identity,uid);
 if jsonb_array_length(details->'fusion_ingredients')<>3 or jsonb_array_length(details->'fusion_available_elements')<>3 then raise exception 'Admin ingredient details are incomplete';end if;
 begin
  perform public.bf_review_fusion_art(submission,'','catalog-art:invalid',jsonb_build_object('element','Earth'));
  raise exception using errcode='XX000',message='Non-admin approved artwork';
 exception when raise_exception then if sqlerrm not like '%Admin access required%' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.initialize_profile();
 perform set_config('qa.admin','true',true);
 details:=public.bf_admin_art_queue('pending',0);
 if details->'entries'->0->'fusion_traits'->>'tertiary_element'<>'Earth' then raise exception 'Admin queue omitted editable elements';end if;
 begin
  perform public.bf_review_fusion_art(submission,'','catalog-art:invalid',jsonb_build_object('element','Earth'));
  raise exception using errcode='XX000',message='Invalid published artwork was accepted';
 exception when raise_exception then null;end;
 if(select status from public.bf_art_submissions where id=submission)<>'pending' or
  (select tertiary_element from public.cards where id=(result->'card'->>'id')::uuid)<>'Earth'
 then raise exception 'Failed publication partially changed the submission or card';end if;
 insert into storage.buckets(id,name,public) values('catalog-art','catalog-art',false) on conflict do nothing;
 insert into storage.objects(bucket_id,name,owner_id,metadata)
 values('catalog-art',reviewer||'/review-fixture.webp',reviewer::text,'{"mimetype":"image/webp","size":2000}');
 replay:=public.bf_review_fusion_art(submission,'Corrected element order',reviewer||'/review-fixture.webp',
  jsonb_build_object('element','Water','secondary_element','Earth','tertiary_element',null));
 select * into card from public.cards where id=(result->'card'->>'id')::uuid;
 if card.element<>'Water' or card.secondary_element<>'Earth' or card.tertiary_element is not null then raise exception 'Admin changes were not applied';end if;
 if card.power<>(result->'card'->>'power')::integer or card.rarity<>result->'card'->>'rarity' then raise exception 'Review changed unrelated stats';end if;
 if(select founder_id from public.bf_discoveries where kind='fusion' and bf_discoveries.identity=fusion_identity)<>uid then raise exception 'Review changed discovery ownership';end if;
 replay:=public.bf_review_fusion_art(submission,'Replay should not undo changes',reviewer||'/review-fixture.webp',
  jsonb_build_object('element','Air','secondary_element','Water','tertiary_element','Earth'));
 if(select element from public.cards where id=card.id)<>'Water' then raise exception 'Approval replay changed canonical elements';end if;
 perform set_config('request.jwt.claim.sub',uid::text,true);
 perform set_config('qa.admin','false',true);
 replay:=public.bf_fusion_create_once(gen_random_uuid(),'Future copy','Air','Water',5,parents,null,true,'Earth');
 if replay->'card'->>'element'<>'Water' or replay->'card'->>'secondary_element'<>'Earth' or replay->'card'->>'tertiary_element' is not null then raise exception 'New copy ignored approved canonical elements';end if;
 raise notice 'PASS: admin-only correction, ingredient details, publication rollback, idempotent approval, canonical future copies and preserved founder/stats.';
 replay:=public.bf_fusion_create_once(gen_random_uuid(),'Earth-only legacy','Earth',null,5,earths,null,true,null);
 fusion_identity:=replay->'card'->>'discovery_identity';
 select * into card from public.cards where id=(replay->'card'->>'id')::uuid;
 -- A historically invalid submission must be correctable, not merely rejected.
 perform set_config('session_replication_role','replica',true);
 update public.cards set element='Water',secondary_element='Air',tertiary_element='Earth' where id=card.id;
 card.id:=gen_random_uuid();legacy_copy:=card.id;card.owner_id:=reviewer;
 card.element:='Water';card.secondary_element:='Air';card.tertiary_element:='Earth';card.image_path:=reviewer||'/private-copy.webp';
 insert into public.cards select(card).*;
 perform set_config('session_replication_role','origin',true);
 insert into public.bf_art_submissions(user_id,request_id,identity,kind,name,username,image_path)
 values(uid,gen_random_uuid(),fusion_identity,'fusion','Earth-only legacy','Fusion QA',uid||'/earth-only.webp') returning id into submission;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform set_config('qa.admin','true',true);
 begin
  perform public.bf_review_fusion_art(submission,'',reviewer||'/review-fixture.webp',
   jsonb_build_object('element','Water','secondary_element','Air','tertiary_element','Earth'));
  raise exception using errcode='XX000',message='Admin assigned elements absent from Earth-only ingredients';
 exception when raise_exception then null;end;
 perform public.bf_review_fusion_art(submission,'Corrected legacy invalid elements',reviewer||'/review-fixture.webp',
  jsonb_build_object('element','Earth','secondary_element',null,'tertiary_element',null));
 if exists(select 1 from public.cards where discovery_identity=fusion_identity and(element<>'Earth' or secondary_element is not null or tertiary_element is not null))
 then raise exception 'Admin did not correct all current copies';end if;
 if(select image_path from public.cards where id=legacy_copy)<>reviewer||'/private-copy.webp' then raise exception 'Correction overwrote another player''s private artwork';end if;
 if position('tertiary_element=p_element' in pg_get_functiondef('public.bf_bestiary(text,text,text,text,integer)'::regprocedure))=0 then raise exception 'Bestiary filter ignores third elements';end if;
 raise notice 'PASS: invalid legacy Earth-only submission corrected across players without exposing or changing private art.';
end $test$;
rollback;
