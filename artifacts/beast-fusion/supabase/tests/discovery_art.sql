begin;
update public.bf_catalog_presentation set art_only=false;
create or replace function public.bf_random_int(p_limit integer) returns integer
language sql volatile as $$select mod(coalesce(nullif(current_setting('bf.art_roll',true),''),'1')::integer,p_limit)$$;
do $test$
 declare u uuid:=gen_random_uuid();other uuid:=gen_random_uuid();admin uuid:=gen_random_uuid();guest uuid:=gen_random_uuid();
  ids uuid[];parents uuid[];guest_ids uuid[];f uuid;f2 uuid;guest_fusion uuid;key text;guest_key text;v uuid;v2 uuid;submission uuid;guest_submission uuid;second uuid;
  req uuid:=gen_random_uuid();res jsonb;snapshot jsonb;deck uuid;mid uuid;before_n integer;
   path text;bad text;pub text;guest_path text;guest_pub text;parent text;failed boolean;power_before integer;
begin
  insert into auth.users(id,email,is_anonymous,raw_user_meta_data) values
  (u,'discovery-first@qa.test',false,'{"username":"DiscoveryFirst"}'),
  (other,'discovery-other@qa.test',false,'{"username":"DiscoveryOther"}'),
  (admin,'discovery-admin@qa.test',false,'{"username":"DiscoveryAdmin"}'),
  (guest,'discovery-guest@qa.test',true,'{"username":"DiscoveryGuest"}');
 insert into public.bf_admin_users(user_id) values(admin);
 perform set_config('request.jwt.claim.sub',admin::text,true);
 perform public.initialize_profile();perform public.bf_care_tick();
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.initialize_profile();perform public.bf_care_tick();
 update public.bf_care_wallets set fusion_cells=10 where user_id=u;
 update public.cards set copies=2 where owner_id=u;
  select array_agg(id order by name) into ids from public.cards
   where owner_id=u and category='Animal' and standalone_variant_id is null
    and coalesce(discovery_identity,'') not like 'variant:%'
    and is_golden is not true and is_monochrome is not true;
 key:=public.bf_recipe_identity(jsonb_build_object('parents',to_jsonb(ids[1:2])));
 -- Earlier committed fixtures can have used this stable starter recipe.
 -- Remove that credit only inside this rollback transaction so this test's
 -- founder-art flow always starts with its own account.
 delete from public.bf_discoveries where kind='fusion' and identity=key;
  perform set_config('bf.rank_reward_grant',u::text,true);
  insert into public.cards(owner_id,name,element,power,category,recipe,fusion_duplicate_confirmed,discovery_identity)
  values(u,'Founder Art Fusion','Air',0,'Fusion',jsonb_build_object('parents',to_jsonb(ids[1:2])),true,key) returning id,discovery_identity into f,key;
  perform set_config('bf.rank_reward_grant','',true);
 select discovery_identity,power into parent,power_before from public.cards where id=ids[1];
 perform set_config('request.jwt.claim.sub',other::text,true);
 perform public.initialize_profile();perform public.bf_care_tick();
 update public.bf_care_wallets set fusion_cells=10 where user_id=other;
 update public.cards set copies=2 where owner_id=other;
  select array_agg(id order by name) into parents from public.cards
   where owner_id=other and category='Animal' and standalone_variant_id is null
    and coalesce(discovery_identity,'') not like 'variant:%'
    and is_golden is not true and is_monochrome is not true;
  perform set_config('bf.rank_reward_grant',other::text,true);
  insert into public.cards(owner_id,name,element,power,category,recipe,fusion_duplicate_confirmed,discovery_identity)
  values(other,'Another Same Fusion','Water',10,'Fusion',jsonb_build_object('parents',to_jsonb(parents[1:2])),true,key) returning id into f2;
  perform set_config('bf.rank_reward_grant','',true);
 assert(select discovery_identity=key from public.cards where id=f2);
 path:=u||'/founder.png';bad:=other||'/other.png';pub:=admin||'/published.png';
 insert into storage.objects(bucket_id,name,owner_id,metadata) values
 ('discovery-art',path,u::text,'{"mimetype":"image/png","size":120}'),
 ('discovery-art',bad,other::text,'{"mimetype":"image/png","size":120}'),
 ('catalog-art',pub,admin::text,'{"mimetype":"image/png","size":120}');
 failed:=false;begin perform public.bf_submit_discovery_art(key,bad,gen_random_uuid());exception when others then failed:=true;end;assert failed;
 assert not exists(select 1 from jsonb_array_elements(public.bf_discovery_art_state()->'eligible_fusions') as item(value)
   where item.value->>'identity'=key);
 perform set_config('request.jwt.claim.sub',u::text,true);
 failed:=false;begin perform public.bf_submit_discovery_art(key,bad,gen_random_uuid());exception when others then failed:=true;end;assert failed;
 res:=public.bf_submit_discovery_art(key,path,req);submission:=(res->>'id')::uuid;
 assert res->>'status'='pending';
 assert(public.bf_submit_discovery_art(key,path,req)->>'id')::uuid=submission;
 assert(select count(*)=1 from public.bf_inbox_recipients r join public.bf_inbox_messages m on m.id=r.message_id
  where r.user_id=admin and m.action_path='/admin?review='||submission);
 assert not exists(select 1 from public.bf_shared_defaults where identity=key and image_path=pub);
 snapshot:=public.bf_discovery_art_state();
 assert exists(select 1 from jsonb_array_elements(snapshot->'eligible_fusions') as item(value)
   where item.value->>'identity'=key);
 assert exists(select 1 from jsonb_array_elements(snapshot->'submissions') as item(value)
   where item.value->>'identity'=key and item.value->>'image_path'=path and item.value->>'status'='pending');
 perform set_config('request.jwt.claim.sub',other::text,true);
 assert jsonb_array_length(public.bf_discovery_art_state()->'submissions')=0;
 execute 'set local role authenticated';
 assert(select count(*)=0 from storage.objects where bucket_id='discovery-art' and name=path);
 assert(select count(*)=0 from public.bf_art_submissions where id=submission);
 execute 'reset role';
 failed:=false;begin perform public.bf_review_discovery_art(submission,'approve','',pub);exception when others then failed:=true;end;assert failed;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 assert(public.bf_admin_art_queue()->>'pending')::int=1;
 res:=public.bf_review_discovery_art(submission,'approve','Looks good',pub);
 assert res->'submission'->>'status'='approved';
 assert(select shared_image_path=pub from public.cards where id=f2);
 before_n:=(select count(*) from public.bf_inbox_recipients where user_id=u);
 assert(public.bf_review_discovery_art(submission,'approve','',pub)->>'already_applied')::boolean;
 assert(select count(*)=before_n from public.bf_inbox_recipients where user_id=u);
 failed:=false;begin perform public.bf_review_discovery_art(submission,'revision','',null);exception when others then failed:=true;end;assert failed;
 perform public.bf_review_discovery_art(submission,'revision','Please remove the offensive text',null);
 assert(select shared_image_path is null from public.cards where id=f2);
 assert(select status='revision' and private_visible from public.bf_art_submissions where id=submission);

  -- Any player may offer first shared art for a fusion discovered by a guest,
  -- but another contributor cannot replace an active submission or approved art.
  perform set_config('request.jwt.claim.sub',guest::text,true);
  perform public.initialize_profile();perform public.bf_care_tick();
  select array_agg(id order by name) into guest_ids
    from public.cards
    where owner_id=guest and category='Animal' and standalone_variant_id is null
      and coalesce(discovery_identity,'') not like 'variant:%'
      and is_golden is not true and is_monochrome is not true;
  guest_key:=public.bf_recipe_identity(jsonb_build_object('parents',to_jsonb(guest_ids[3:4])));
  delete from public.bf_discoveries where kind='fusion' and identity=guest_key;
  perform set_config('bf.rank_reward_grant',guest::text,true);
  insert into public.cards(owner_id,name,element,power,category,recipe,fusion_duplicate_confirmed,discovery_identity)
  values(guest,'Guest Created Fusion','Earth',4,'Fusion',
    jsonb_build_object('parents',to_jsonb(guest_ids[3:4])),true,guest_key)
  returning id,discovery_identity into guest_fusion,guest_key;
  perform set_config('bf.rank_reward_grant','',true);
  assert(select founder_was_guest from public.bf_discoveries where identity=guest_key);
  update auth.users set is_anonymous=false where id=guest;
  assert(select founder_was_guest and not is_anonymous from public.bf_discoveries d
    join auth.users a on a.id=d.founder_id where d.identity=guest_key);

  guest_path:=other||'/guest-fusion.png';
  guest_pub:=admin||'/guest-fusion-public.png';
  insert into storage.objects(bucket_id,name,owner_id,metadata) values
    ('discovery-art',guest_path,other::text,'{"mimetype":"image/png","size":120}'),
    ('catalog-art',guest_pub,admin::text,'{"mimetype":"image/png","size":120}');
  perform set_config('request.jwt.claim.sub',other::text,true);
  snapshot:=public.bf_discovery_art_state();
  assert exists(select 1 from jsonb_array_elements(snapshot->'eligible_fusions') as item(value)
    where item.value->>'identity'=guest_key and (item.value->>'community_contributor')::boolean);
  guest_submission:=(public.bf_submit_discovery_art(guest_key,guest_path,gen_random_uuid())->>'id')::uuid;
  assert(select status='pending' from public.bf_art_submissions where id=guest_submission);
  perform set_config('request.jwt.claim.sub',u::text,true);
  snapshot:=public.bf_discovery_art_state();
  assert not exists(select 1 from jsonb_array_elements(snapshot->'eligible_fusions') as item(value)
    where item.value->>'identity'=guest_key);
  failed:=false;begin perform public.bf_submit_discovery_art(guest_key,guest_path,gen_random_uuid());exception when others then failed:=true;end;assert failed;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform public.bf_review_discovery_art(guest_submission,'approve','Good shared illustration',guest_pub);
  assert(select image_path=guest_pub from public.bf_shared_defaults where identity=guest_key);
  perform set_config('request.jwt.claim.sub',other::text,true);
  snapshot:=public.bf_discovery_art_state();
  assert not exists(select 1 from jsonb_array_elements(snapshot->'eligible_fusions') as item(value)
    where item.value->>'identity'=guest_key);
  failed:=false;begin perform public.bf_submit_discovery_art(guest_key,guest_path,gen_random_uuid());exception when others then failed:=true;end;assert failed;

 -- Superseded uploads cannot be approved; public art changes only on explicit review.
 perform set_config('request.jwt.claim.sub',u::text,true);
 insert into storage.objects(bucket_id,name,owner_id,metadata) values
 ('discovery-art',u||'/replace1.webp',u::text,'{"mimetype":"image/webp","size":128}'),
 ('discovery-art',u||'/replace2.jpg',u::text,'{"mimetype":"image/jpeg","size":128}'),
 ('discovery-art',u||'/oversize.png',u::text,'{"mimetype":"image/png","size":8388609}'),
 ('discovery-art',u||'/bad.svg',u::text,'{"mimetype":"image/svg+xml","size":128}');
 failed:=false;begin perform public.bf_submit_discovery_art(key,u||'/oversize.png',gen_random_uuid());exception when others then failed:=true;end;assert failed;
 failed:=false;begin perform public.bf_submit_discovery_art(key,u||'/bad.svg',gen_random_uuid());exception when others then failed:=true;end;assert failed;
 second:=(public.bf_submit_discovery_art(key,u||'/replace1.webp',gen_random_uuid())->>'id')::uuid;
 perform public.bf_submit_discovery_art(key,u||'/replace2.jpg',gen_random_uuid());
 assert(select status='superseded' from public.bf_art_submissions where id=second);
 perform set_config('request.jwt.claim.sub',admin::text,true);
 failed:=false;begin perform public.bf_review_discovery_art(second,'approve','',pub);exception when others then failed:=true;end;assert failed;
 v:=(public.bf_admin_variant('create',jsonb_build_object('parent_identity',parent,'label','Moonlit','request_id',gen_random_uuid()))->>'id')::uuid;
 assert jsonb_array_length(public.bf_variant_catalog(parent)->'entries')=1;
 -- Actual crate trigger: deterministic 2% success, first credit, reusable ownership.
 perform set_config('request.jwt.claim.sub',u::text,true);perform set_config('bf.art_roll','0',true);
 insert into public.bf_crate_openings(user_id,request_id,cost,cards) values(u,gen_random_uuid(),0,'[]');
 assert(select founder_id=u from public.bf_card_variants where id=v);
 assert(select count(*)=1 from public.bf_variant_ownership where user_id=u and variant_id=v);
 perform public.bf_equip_variant(ids[1],v);
 select (public.save_deck('Art QA',ids[1:12],null)).id into deck;
 snapshot:=public.bf_deck(u,deck);
 assert(snapshot->0->>'power')::int=power_before;
 assert snapshot->0->>'variant_label'='Moonlit';
 assert position(path in snapshot::text)=0;
 select (public.start_match('1v1','normal',deck)).id into mid;
 assert position(path in (select deck_snapshot::text from public.matches where id=mid))=0;
 assert exists(select 1 from public.matches m,jsonb_array_elements(m.deck_snapshot->'participants')p,
 jsonb_array_elements(p->'deck')c where m.id=mid and c->>'variant_label'='Moonlit');
 perform set_config('request.jwt.claim.sub',other::text,true);
 failed:=false;begin perform public.bf_equip_variant(parents[1],v);exception when others then failed:=true;end;assert failed;
 insert into public.bf_crate_openings(user_id,request_id,cost,cards) values(other,gen_random_uuid(),0,'[]');
 assert(select founder_id=u from public.bf_card_variants where id=v);
 failed:=false;begin perform public.bf_submit_discovery_art('variant:'||v,bad,gen_random_uuid());exception when others then failed:=true;end;assert failed;
 perform public.bf_equip_variant(parents[1],v);
 failed:=false;begin perform public.bf_equip_variant(parents[2],v);exception when others then failed:=true;end;assert failed;
 perform set_config('request.jwt.claim.sub',u::text,true);
 insert into storage.objects(bucket_id,name,owner_id,metadata) values
 ('discovery-art',path||'.new',u::text,'{"mimetype":"image/png","size":120}');
 res:=public.bf_submit_discovery_art('variant:'||v,path||'.new',gen_random_uuid());
 second:=(res->>'id')::uuid;
 assert(select private_visible and status='pending' from public.bf_art_submissions where id=second);
 assert position(path||'.new' in public.bf_deck(u,deck)::text)=0;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 perform public.bf_review_discovery_art(second,'approve','',pub);
 assert(select image_path=pub from public.bf_card_variants where id=v);
 assert public.bf_variant_info(v)->>'founder_username'='DiscoveryFirst';
 perform public.bf_admin_variant('update',jsonb_build_object('id',v,'active',false));
 perform set_config('request.jwt.claim.sub',other::text,true);
 perform public.bf_equip_variant(parents[1],v); -- Retired owned variants still usable.
 perform set_config('request.jwt.claim.sub',u::text,true);
 assert public.bf_deck(u,deck)->0->>'shared_image_path'=pub;
 assert position(pub in (select deck_snapshot::text from public.matches where id=mid))=0; -- old snapshot unchanged
 perform public.bf_hide_discovery_art('variant:'||v);
 assert(select not private_visible from public.bf_art_submissions where id=second);
 assert(select image_path=pub from public.bf_card_variants where id=v); -- Private removal never unpublishes.
 assert(public.bf_reward_odds()->'crate_variant'->>'chance')::int=2;
 assert(public.bf_reward_odds()->'crate_variant'->>'eligible_types')::int=0;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 perform public.bf_admin_variant('update',jsonb_build_object('id',v,'active',true));
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.bf_credit_coins(u,'variant-receipt-fixture','admin',10000,'{}');
 req:=gen_random_uuid();
 res:=public.bf_economy_action('buy_crate',jsonb_build_object('crate','wild','request_id',req));
 assert res->'opening'->'variant'->>'id'=v::text;
 assert(res->'opening'->'variant'->>'already_owned')::boolean;
 snapshot:=public.bf_economy_action('buy_crate',jsonb_build_object('crate','wild','request_id',req));
 assert snapshot->'opening'->'variant'=res->'opening'->'variant';
 assert(select count(*)=1 from public.bf_variant_ownership where user_id=u and variant_id=v);
 perform set_config('request.jwt.claim.sub',admin::text,true);
 perform public.bf_admin_variant('update',jsonb_build_object('id',v,'image_path',null));
 update public.bf_catalog_presentation set art_only=true;
 assert(public.bf_reward_odds()->'crate_variant'->>'eligible_types')::int=0;
 perform public.bf_admin_variant('update',jsonb_build_object('id',v,'image_path',pub));
 assert(public.bf_reward_odds()->'crate_variant'->>'eligible_types')::int=1;
 assert not has_function_privilege('authenticated','public.bf_art_notify(uuid,uuid[],text,text,text)','EXECUTE');
 assert not has_table_privilege('authenticated','public.bf_card_variants','UPDATE');
 assert not has_table_privilege('authenticated','public.bf_variant_ownership','INSERT');
 assert not has_function_privilege('anon','public.bf_submit_discovery_art(text,text,uuid)','EXECUTE');
  raise notice 'PASS: founder art plus first community submissions for guest fusions, private storage and RLS, admin alerts/approval/revisions, idempotency, 2%% variant drops and founder credit, equipped cosmetic snapshots and immutable history.';
end $test$;
rollback;
