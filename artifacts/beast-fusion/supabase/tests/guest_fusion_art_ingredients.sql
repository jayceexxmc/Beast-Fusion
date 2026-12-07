begin;

do $test$
declare
  guest_id uuid:=gen_random_uuid();
  viewer_id uuid:=gen_random_uuid();
  fusion_identity text:='fusion:guest-art-ingredients-'||gen_random_uuid()::text;
  fusion jsonb;
begin
  insert into auth.users(id,email,is_anonymous,raw_user_meta_data)
  values
    (guest_id,guest_id::text||'@qa.test',true,'{"username":"IngredientGuest"}'),
    (viewer_id,viewer_id::text||'@qa.test',false,'{"username":"IngredientViewer"}');

  insert into public.bf_discoveries(
    kind,identity,name,element,power,rarity,recipe,founder_id,founder_username,discovered_at,founder_was_guest
  ) values (
    'fusion',fusion_identity,'Dawn Darver','Earth',4,'common',
    jsonb_build_object('ingredients',jsonb_build_array(
      jsonb_build_object('identity','animal:guest-test-wolf','name','Black Lab'),
      jsonb_build_object('identity','animal:guest-test-owl','name','Snowy Owl')
    )),
    guest_id,'IngredientGuest',clock_timestamp(),true
  );

  perform set_config('request.jwt.claim.sub',viewer_id::text,true);
  select item.value into fusion
  from jsonb_array_elements(public.bf_discovery_art_state()->'eligible_fusions') item(value)
  where item.value->>'identity'=fusion_identity;

  assert fusion is not null, 'the guest-created fusion should be available in the community art queue';
  assert jsonb_array_length(fusion->'ingredients')=2, 'the queue should return both ingredient details';
  assert fusion->'ingredients'->0->>'name'='Black Lab';
  assert fusion->'ingredients'->1->>'name'='Snowy Owl';
end
$test$;

rollback;
