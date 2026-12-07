\set ON_ERROR_STOP on
begin;
do $test$
declare
  owner_id uuid:=gen_random_uuid();
  friend_id uuid:=gen_random_uuid();
  stranger_id uuid:=gen_random_uuid();
  shared_one uuid:='f8500000-0000-0000-0000-000000000001';
  shared_two uuid:='f8500000-0000-0000-0000-000000000002';
  regular_animal uuid:='f8500000-0000-0000-0000-000000000003';
  private_fakimal uuid:='f8500000-0000-0000-0000-000000000004';
  stranger_fakimal uuid:='f8500000-0000-0000-0000-000000000005';
  selected jsonb;
  public_entries jsonb;
  friend_profile jsonb;
  denied boolean:=false;
begin
  insert into auth.users(id,email,raw_user_meta_data) values
    (owner_id,owner_id::text||'@fakimal-showcase-test.invalid','{}'),
    (friend_id,friend_id::text||'@fakimal-showcase-test.invalid','{}'),
    (stranger_id,stranger_id::text||'@fakimal-showcase-test.invalid','{}');

  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform public.initialize_profile();
  alter table public.cards disable trigger bf_complex_card_ability_apply;
  insert into public.cards(id,owner_id,name,element,power,category,description,copies,shared_image_path,complex_ability_id)
  values
    (shared_one,owner_id,'Cloudwing','Air',5,'Fakimal','Showcase fixture',1,null,'allogenic'),
    (shared_two,owner_id,'Pebble Fox','Earth',4,'Fakimal','Showcase fixture',2,null,'allogenic'),
    (regular_animal,owner_id,'Red Fox','Earth',4,'Animal','Showcase fixture',1,null,'allogenic'),
    (private_fakimal,owner_id,'Private Fakimal','Water',3,'Fakimal','Showcase fixture',1,null,'allogenic');
  update public.cards set shared_image_path='showcase/cloudwing.webp' where id=shared_one;
  update public.cards set shared_image_path='showcase/pebble-fox.webp' where id=shared_two;
  update public.cards set shared_image_path='showcase/red-fox.webp' where id=regular_animal;
  alter table public.cards enable trigger bf_complex_card_ability_apply;
  update public.cards set image_path='owner/private-fakimal.webp' where id=private_fakimal;

  perform set_config('request.jwt.claim.sub',stranger_id::text,true);
  perform public.initialize_profile();
  alter table public.cards disable trigger bf_complex_card_ability_apply;
  insert into public.cards(id,owner_id,name,element,power,category,description,copies,shared_image_path,complex_ability_id)
  values(stranger_fakimal,stranger_id,'Other Player Fakimal','Air',2,'Fakimal','Showcase fixture',1,null,'allogenic');
  alter table public.cards enable trigger bf_complex_card_ability_apply;
  update public.cards set shared_image_path='showcase/other.webp' where id=stranger_fakimal;

  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  assert public.bf_profile_fakimal_showcase_state()=jsonb_build_object('card_ids','[]'::jsonb),
    'New profiles start with an empty Fakimal showcase';
  selected:=public.bf_profile_fakimal_showcase_save(array[shared_two,shared_one]);
  assert selected=jsonb_build_object('card_ids',jsonb_build_array(shared_two,shared_one)),
    'Showcase choices retain their selected order';

  public_entries:=public.bf_profile_fakimal_showcase_visible(owner_id);
  assert jsonb_array_length(public_entries)=2;
  assert public_entries#>>'{0,card,id}'=shared_two::text;
  assert public_entries#>>'{0,card,shared_image_path}'='showcase/pebble-fox.webp';
  assert public_entries#>'{0,card}' ? 'shared_image_path';
  assert not (public_entries#>'{0,card}' ? 'image_path'),
    'Public Fakimal details never include raw private image paths';

  begin
    perform public.bf_profile_fakimal_showcase_save(array[regular_animal]);
  exception when others then
    denied:=true;
  end;
  assert denied,'Regular animals cannot be added to the Fakimal showcase';
  denied:=false;

  begin
    perform public.bf_profile_fakimal_showcase_save(array[private_fakimal]);
  exception when others then
    denied:=true;
  end;
  assert denied,'Private artwork cannot be exposed in the public Fakimal showcase';
  denied:=false;

  begin
    perform public.bf_profile_fakimal_showcase_save(array[stranger_fakimal]);
  exception when others then
    denied:=true;
  end;
  assert denied,'A player cannot add another account’s Fakimal';
  denied:=false;

  begin
    perform public.bf_profile_fakimal_showcase_save(array[shared_one,shared_one]);
  exception when others then
    denied:=true;
  end;
  assert denied,'Duplicate card IDs are rejected';
  denied:=false;

  insert into public.bf_friendships(requester_id,addressee_id,status,accepted_at)
  values(owner_id,friend_id,'accepted',clock_timestamp());
  perform set_config('request.jwt.claim.sub',friend_id::text,true);
  friend_profile:=public.bf_friend_profile(owner_id);
  assert friend_profile->'fakimal_showcase'=public_entries,
    'Friends can see the owner’s selected Fakimal showcase through their profile';

  perform set_config('request.jwt.claim.sub',stranger_id::text,true);
  begin
    perform public.bf_profile_fakimal_showcase_visible(owner_id);
  exception when others then
    denied:=true;
  end;
  assert denied,'Unrelated players cannot read a private friend showcase';

  raise notice 'PASS: Fakimal showcase selection, ordering, owned/public-art eligibility, friend visibility, and private-path protection.';
end
$test$;
rollback;
