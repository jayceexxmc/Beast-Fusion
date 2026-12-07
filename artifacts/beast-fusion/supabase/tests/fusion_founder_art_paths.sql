begin;

do $test$
declare
  uid uuid:=gen_random_uuid();
  parent_ids uuid[];
  fusion_id uuid;
  v_discovery_id uuid;
  fusion_identity text;
  generated_path text;
  shared_path text;
  revision_before bigint;
  feed jsonb;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(uid,uid::text||'@founder-art.test','{"username":"FounderArtPathQA"}');
  perform set_config('request.jwt.claim.sub',uid::text,true);
  perform public.initialize_profile();
  perform public.bf_care_tick();

  select array_agg(id order by name) into parent_ids
  from public.cards
  where owner_id=uid and category='Animal'
    and is_golden is not true and is_monochrome is not true;
  assert coalesce(array_length(parent_ids,1),0)>=2,
    'The fixture account must have at least two fusion ingredients';

  fusion_identity:=public.bf_recipe_identity(jsonb_build_object('parents',to_jsonb(parent_ids[1:2])));
  perform set_config('bf.rank_reward_grant',uid::text,true);
  insert into public.cards(owner_id,name,element,power,category,recipe,fusion_duplicate_confirmed,discovery_identity)
  values(uid,'Generated Path QA Fusion','Air',0,'Fusion',
    jsonb_build_object('parents',to_jsonb(parent_ids[1:2])),true,fusion_identity)
  returning id into fusion_id;
  perform set_config('bf.rank_reward_grant','',true);

  generated_path:=uid::text||'/fusions/generated/'||gen_random_uuid()::text||'.jpg';
  update public.cards set image_path=generated_path where id=fusion_id and owner_id=uid;
  assert public.bf_is_generated_fusion_art_path(uid,fusion_id,generated_path),
    'The current tagged Cloudflare Fusion Lab path must be accepted';
  assert exists(
    select 1 from public.bf_fusion_founder_art_jobs job
    where job.identity=fusion_identity and job.card_id=fusion_id
      and job.source_image_path=generated_path and job.status='pending'
  ), 'A tagged Cloudflare fusion must be queued for shared founder art';

  select d.id,f.reaction_revision into v_discovery_id,revision_before
  from public.bf_discoveries d
  join public.bf_daily_fusion_feed f on f.discovery_id=d.id
  where d.identity=fusion_identity and d.kind='fusion'
    and f.discovered_at>=((date_trunc('day',statement_timestamp() at time zone 'America/New_York')) at time zone 'America/New_York')
    and f.discovered_at<((date_trunc('day',statement_timestamp() at time zone 'America/New_York')) at time zone 'America/New_York')+interval '1 day';
  assert v_discovery_id is not null, 'The fusion must be present in today’s discovery feed';

  shared_path:='fusion-founders/'||substring(fusion_identity from 8)||'.jpg';
  insert into public.bf_shared_defaults(identity,name,image_path)
  values(fusion_identity,'Generated Path QA Fusion',shared_path);
  assert (select reaction_revision>revision_before from public.bf_daily_fusion_feed where discovery_id=v_discovery_id),
    'Publishing shared art must notify clients that today’s feed changed';

  feed:=public.bf_daily_fusion_discoveries();
  assert exists(
    select 1 from jsonb_array_elements(feed) item
    where item->>'id'=v_discovery_id::text and item->>'shared_image_path'=shared_path
  ), 'The daily feed must return the published shared artwork path';

  update public.cards set shared_image_path=shared_path where id=fusion_id and owner_id=uid;
  assert (select image_path is null from public.cards where id=fusion_id),
    'Published shared art must replace the private generated path on the card';
  raise notice 'PASS: tagged Cloudflare Fusion Lab images queue for sharing and refresh today’s feed.';
end
$test$;

rollback;
