begin;
set local client_min_messages=notice;
do $test$
declare uid uuid:='f2140000-0000-4000-8000-000000000001';p jsonb;r jsonb;again jsonb;
 c public.bf_room_raid_catalog;v public.bf_card_variants;card public.cards;j jsonb;parent text;before_count integer;
begin
 insert into auth.users(id,email,raw_user_meta_data) values(uid,'standalone-raid@qa.example.test','{"username":"standalone_raid_qa"}');
 perform set_config('request.jwt.claim.sub',uid::text,true);
 perform public.initialize_profile();
 insert into public.bf_admin_users(user_id) values(uid);
 insert into storage.buckets(id,name,public) values('catalog-art','catalog-art',true) on conflict do nothing;
 insert into storage.objects(bucket_id,name,owner_id,metadata) values('catalog-art','catalog/qa-standalone-214.png',uid::text,'{"mimetype":"image/png","size":200}');
 select count(*) into before_count from public.bf_animal_catalog;
 p:=jsonb_build_object('request_id',gen_random_uuid(),'name','QA standalone raid','base_hp',5000,'available',true,
  'parent_identity',null,'standalone_variant',true,'variant_label','QA independent boss','variant_image_path','catalog/qa-standalone-214.png',
  'standalone_stats',jsonb_build_object('power',8,'rarity','mythical','element','Water','secondary_element','Air'),
  'background_path',null,'boosted_elements','["Water"]'::jsonb,'injury_odds','{"fatigued":0,"injured":0,"wounded":0}'::jsonb,
  'rewards','{"coins":4000,"cells":0,"account_xp":4000,"pet_xp":4000,"pet_pills":15,"cosmetic_key":null}'::jsonb);
 execute 'set local role authenticated';
 r:=public.bf_admin_room_raid_save(p);
 again:=public.bf_admin_room_raid_save(p);
 execute 'reset role';
 if r<>again then raise exception 'Same-request replay must return original template';end if;
 select * into c from public.bf_room_raid_catalog where id=(r->>'id')::uuid;
 select * into v from public.bf_card_variants where id=c.variant_id;
 if c.parent_identity is not null or v.parent_identity is not null or c.base_snapshot->>'power'<>'8'
  or v.standalone_stats->>'rarity'<>'mythical' or v.standalone_stats->>'element'<>'Water' then raise exception 'Missing standalone stats or phantom parent';end if;
 j:=public.bf_room_raid_template(c.id);
 if j->'boss'->>'name'<>'QA independent boss' or j->'variant'->>'standalone'<>'true'
  or j->'variant'->'standalone_stats'->>'power'<>'8' then raise exception 'Public snapshot lost standalone boss';end if;
 if (select count(*) from public.bf_animal_catalog)<>before_count then raise exception 'Must not create a fake base animal';end if;
 -- Ordinary metadata edits must preserve parentless stats and existing IDs.
 r:=public.bf_admin_room_raid_save((p-'standalone_stats')||jsonb_build_object('id',c.id,'request_id',gen_random_uuid(),'name','QA renamed raid'));
 if (r->>'id')::uuid<>c.id or (select standalone_stats->>'power' from public.bf_card_variants where id=v.id)<>'8' then raise exception 'Edit lost standalone stats';end if;
 -- Simulate already-earned ownership only inside the disposable database.
 -- Exercise the real shared award-card materializer, not a copied implementation.
 perform set_config('session_replication_role','replica',true);
 insert into public.bf_variant_ownership(user_id,variant_id) values(uid,v.id);
 perform set_config('session_replication_role','origin',true);
 perform public.bf_variant_make_card(uid,v.id,true);
 select * into card from public.cards where owner_id=uid and standalone_variant_id=v.id;
 if card.id is null or card.name<>v.label or card.power<>8 or card.rarity<>'mythical' or card.element<>'Water' then raise exception 'Reward is not independently playable with configured stats';end if;
 begin
  perform public.bf_admin_room_raid_save((p-'standalone_stats')||jsonb_build_object('request_id',gen_random_uuid()));
  raise exception 'Missing stats accepted';
 exception when others then if sqlerrm not like 'Standalone card stats require%' then raise;end if;end;
 begin
  perform public.bf_admin_room_raid_save(p||jsonb_build_object('request_id',gen_random_uuid(),'standalone_stats','{"power":11,"rarity":"mythical","element":"Water"}'::jsonb));
  raise exception 'Bad power accepted';
 exception when others then if sqlerrm not like 'Standalone card stats require%' then raise;end if;end;
 begin
  perform public.bf_admin_room_raid_save(p||jsonb_build_object('request_id',gen_random_uuid(),'standalone_stats','{"power":8,"rarity":"mythical","element":"Water","secondary_element":"Water"}'::jsonb));
  raise exception 'Repeated elements accepted';
 exception when others then if sqlerrm not like 'Standalone card stats require%' then raise;end if;end;
 begin
  perform public.bf_admin_room_raid_save(p||jsonb_build_object('request_id',gen_random_uuid(),'standalone_variant',false));
  raise exception 'Linked variant missing parent accepted';
 exception when others then if sqlerrm<>'Choose the variant parent card' then raise;end if;end;
 select 'animal:'||id into parent from public.bf_animal_catalog where not public.bf_catalog_retired('animal:'||id) limit 1;
 if parent is null then raise exception 'Clone missing linked-parent fixture';end if;
 r:=public.bf_admin_room_raid_save(p||jsonb_build_object('request_id',gen_random_uuid(),'parent_identity',parent,'standalone_variant',false,'variant_label','QA linked variant'));
 if (select parent_identity from public.bf_card_variants where room_raid_template_id=(r->>'id')::uuid) is distinct from parent then raise exception 'Linked variants regressed';end if;
 r:=public.bf_admin_room_raid_save(p||jsonb_build_object('request_id',gen_random_uuid(),'parent_identity',parent,'standalone_variant',true,'variant_label','QA legacy standalone'));
 if (select base_snapshot from public.bf_room_raid_catalog where id=(r->>'id')::uuid) is distinct from public.bf_raid_base_snapshot(parent) then raise exception 'Existing parent-based standalone flow regressed';end if;
 perform set_config('request.jwt.claim.sub','f2140000-0000-4000-8000-000000000002',true);
 begin
  perform public.bf_admin_room_raid_save(p||jsonb_build_object('request_id',gen_random_uuid()));
  raise exception 'Non-admin save accepted';
 exception when others then if sqlerrm<>'Admin access required' then raise;end if;end;
 raise notice 'PASS: authenticated parentless create, replay, edit, public snapshot, independently playable reward, invalid/missing stats, linked/legacy standalone and admin-only access.';
end $test$;
rollback;
