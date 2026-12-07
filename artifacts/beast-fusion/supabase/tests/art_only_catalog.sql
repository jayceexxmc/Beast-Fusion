begin;
do $test$
declare admin uuid:=gen_random_uuid();u uuid:=gen_random_uuid();a uuid;hidden uuid;tiers text[]:=array['common','uncommon','rare','epic','mythical'];
 elements text[]:=array['Air','Water','Earth'];tier text;elem text;key text;r jsonb;t public.bf_animal_catalog;
 owned uuid;before_coins bigint;count_before integer;failed boolean;req uuid:=gen_random_uuid();
begin
 insert into auth.users(id,email,raw_user_meta_data)
 select x,x||'@artpolicy.game.test',jsonb_build_object('username','ArtQA'||left(x::text,8)) from unnest(array[admin,u])x;
 insert into public.bf_admin_users(user_id) values(admin);
 update public.bf_economy_rules set crate_cards=3,crate_cost=100;
 update public.bf_shared_defaults set image_path=null;
 foreach elem in array elements loop
  foreach tier in array tiers loop
   insert into public.bf_animal_catalog(name,species,element,power,rarity,art_seed)
    values('Art Test '||elem||tier,'Art Test '||elem||tier,elem,0,tier,2801) returning id into a;
   insert into public.bf_shared_defaults(identity,image_path) values('animal:'||a,'art-test/'||a||'.webp');
  end loop;
 end loop;
 insert into public.bf_animal_catalog(name,species,element,power,rarity,art_seed)
  values('Hidden Art Test','Hidden Art Test','Earth',0,'common',2802) returning id into hidden;
 perform set_config('request.jwt.claim.sub',u::text,true);
 insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,image_path)
  values(u,'Private image only','Earth',0,'Animal','common',hidden,u||'/private.webp') returning id into owned;
 select count(*) into count_before from public.cards where owner_id=u;
 insert into public.bf_discoveries(kind,identity,name,element,power,rarity,founder_id,founder_username,discovered_at)
  values('fusion','fusion:art-policy-visible','Visible Test Fusion','Air',0,'common',u,'ArtFounder',now()),
   ('fusion','fusion:art-policy-hidden','Hidden Test Fusion','Air',0,'common',u,'ArtFounder',now());
 insert into public.bf_shared_defaults(identity,image_path) values('fusion:art-policy-visible','art-test/fusion.webp');
 assert(public.bf_bestiary('animal','Hidden Art Test')->>'total')::int=1;
 failed:=false;begin perform public.bf_admin_catalog_presentation(true);exception when others then failed:=true;end;assert failed;
 assert not (select art_only from public.bf_catalog_presentation);
 perform set_config('request.jwt.claim.sub',admin::text,true);
 r:=public.bf_admin_catalog_presentation(true);
 assert(r->>'art_only')::boolean and (r->>'illustrated_animals')::int=15;
 assert (public.bf_admin_catalog('animal','Hidden Art Test',0)->>'total')::int=1;
 perform set_config('request.jwt.claim.sub',u::text,true);
 assert(public.bf_bestiary('animal','Hidden Art Test')->>'total')::int=0;
 assert(public.bf_bestiary('fusion','Test Fusion')->>'total')::int=1;
 assert(public.bf_bestiary('fusion','Test Fusion')->'entries'->0->>'fusion_founder_username')='ArtFounder';
 assert(select count(*)=count_before from public.cards where owner_id=u);
 assert(select image_path=u||'/private.webp' and power=0 from public.cards where id=owned);
 foreach key in array array['wild','water','air','earth','enchanted','mythic'] loop
  assert(public.bf_crate_config(key)->>'available')::boolean;
  assert(public.bf_crate_config(key)->>'catalog_size')::int=case when key in('air','water','earth') then 5 else 15 end;
  for t in select * from public.bf_crate_draw(key,3) loop
   assert t.id<>hidden;
   assert exists(select 1 from public.bf_shared_defaults where identity='animal:'||t.id and image_path is not null);
  end loop;
 end loop;
 insert into public.bf_wallets(user_id,balance) values(u,2000) on conflict(user_id) do update set balance=2000;
 r:=public.bf_buy_crates(req,1,'wild');
 assert jsonb_array_length(r->'openings'->0->'cards')=3;
 assert(public.bf_reward_odds()->'crates'->0->>'catalog_size')::int=5;
 -- Removing published artwork immediately removes it from drops and public pages.
 update public.bf_shared_defaults set image_path=null;
 select balance into before_coins from public.bf_wallets where user_id=u;
 assert not(public.bf_crate_config('wild')->>'available')::boolean;
 assert(public.bf_bestiary('animal')->>'total')::int=0;
 assert(public.bf_bestiary('fusion')->>'total')::int=0;
 failed:=false;begin perform public.bf_buy_crates(gen_random_uuid(),1,'wild');exception when others then failed:=true;end;assert failed;
 assert(select balance=before_coins from public.bf_wallets where user_id=u);
 assert(public.bf_buy_crates(req,1,'wild')->'change'->>'already_applied')::boolean;
 -- Re-enable just one tier: normal crates work, premium tiers fail explicitly.
 insert into public.bf_shared_defaults(identity,image_path)
  select 'animal:'||id,'art-test/'||id||'.webp' from public.bf_animal_catalog where name like 'Art Test %' and rarity='common'
  on conflict(identity) do update set image_path=excluded.image_path;
 assert(public.bf_crate_config('wild')->>'available')::boolean;
 assert not(public.bf_crate_config('enchanted')->>'available')::boolean;
 assert not(public.bf_crate_config('water')->>'available')::boolean;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 perform public.bf_admin_catalog_presentation(false);
 assert(public.bf_bestiary('animal','Hidden Art Test')->>'total')::int=1;
 assert not has_table_privilege('authenticated','public.bf_catalog_presentation','UPDATE');
 assert not has_table_privilege('authenticated','public.bf_crate_animal_pool','SELECT');
 assert not has_function_privilege('anon','public.bf_admin_catalog_presentation(boolean)','EXECUTE');
 raise notice 'PASS: art-only Bestiary filtering, admin access, all six crate pools/odds, private-art isolation, owned card preservation, removal/re-enable, unavailable crates without charge and receipt replay.';
end $test$;
rollback;
