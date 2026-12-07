\set ON_ERROR_STOP on
begin;
do $test$
declare
 owner_id uuid:=gen_random_uuid();
 small_id uuid:=gen_random_uuid();
 first_tie uuid:='f1990000-0000-0000-0000-000000000001';
 second_tie uuid:='f1990000-0000-0000-0000-000000000002';
 third_tie uuid:='f1990000-0000-0000-0000-000000000003';
 name_tie uuid:='f1990000-0000-0000-0000-000000000004';
 low_power uuid:='f1990000-0000-0000-0000-000000000005';
 actual text[];
 expected text[];
begin
 insert into auth.users(id,email,raw_user_meta_data) values
  (owner_id,owner_id::text||'@care-showcase-test.invalid','{}'),
  (small_id,small_id::text||'@care-showcase-test.invalid','{}');

 -- A profile with no companion records has an empty array, not null.
 perform set_config('request.jwt.claim.sub',small_id::text,true);
 assert jsonb_array_length(public.bf_profile_care_showcase(small_id))=0,
  'A profile without companion progress should return an empty list';

 insert into public.cards(id,owner_id,name,element,power,category,description,copies) values
  (first_tie,owner_id,'Alpha','Earth',7,'Animal','Showcase ranking fixture',1),
  (second_tie,owner_id,'Alpha','Earth',7,'Animal','Showcase ranking fixture',1),
  (third_tie,owner_id,'Alpha','Earth',7,'Animal','Showcase ranking fixture',1),
  (name_tie,owner_id,'Beta','Earth',7,'Animal','Showcase ranking fixture',1),
  (low_power,owner_id,'Zeta','Earth',4,'Animal','Showcase ranking fixture',1);
 insert into public.bf_companions(card_id,user_id,level,xp) values
  (first_tie,owner_id,5,150),
  (second_tie,owner_id,5,150),
  (third_tie,owner_id,5,150),
  (name_tie,owner_id,5,150),
  (low_power,owner_id,5,150);

 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 select array_agg(pet.value#>>'{card,id}' order by pet.ordinality)
  into actual
  from jsonb_array_elements(public.bf_profile_care_showcase(owner_id))
   with ordinality as pet(value,ordinality);
 expected:=array[first_tie::text,second_tie::text,third_tie::text];
 assert actual=expected,
  'Equal level/XP pets should sort by Power, then display name, then card ID, and only return the top three';

 -- Read the RPC again after progress changes: a higher level must enter the
 -- list, and reducing that pet below the existing ties must remove it again.
 update public.bf_companions set level=6,xp=0 where card_id=low_power;
 select array_agg(pet.value#>>'{card,id}' order by pet.ordinality)
  into actual
  from jsonb_array_elements(public.bf_profile_care_showcase(owner_id))
   with ordinality as pet(value,ordinality);
 assert actual=array[low_power::text,first_tie::text,second_tie::text],
  'A companion that levels up should appear in the refreshed top three';

 update public.bf_companions set level=5,xp=0 where card_id=low_power;
 select array_agg(pet.value#>>'{card,id}' order by pet.ordinality)
  into actual
  from jsonb_array_elements(public.bf_profile_care_showcase(owner_id))
   with ordinality as pet(value,ordinality);
 assert actual=expected,
  'A companion that falls below the top three should disappear from the refreshed list';

 -- One- and two-pet profiles return exactly the available companions.
 perform set_config('request.jwt.claim.sub',small_id::text,true);
 insert into public.cards(owner_id,name,element,power,category,description,copies)
 values(small_id,'Small profile one','Air',1,'Animal','Showcase ranking fixture',1)
 returning id into low_power;
 insert into public.bf_companions(card_id,user_id,level,xp) values(low_power,small_id,2,10);
 assert jsonb_array_length(public.bf_profile_care_showcase(small_id))=1,
  'A one-pet profile should return one companion';

 insert into public.cards(owner_id,name,element,power,category,description,copies)
 values(small_id,'Small profile two','Water',1,'Animal','Showcase ranking fixture',1)
 returning id into name_tie;
 insert into public.bf_companions(card_id,user_id,level,xp) values(name_tie,small_id,1,20);
 assert jsonb_array_length(public.bf_profile_care_showcase(small_id))=2,
  'A two-pet profile should return both companions';

 raise notice 'PASS: deterministic level/XP tie ordering, live progress re-ranking, and empty/one/two-pet result sizes.';
end $test$;
rollback;
