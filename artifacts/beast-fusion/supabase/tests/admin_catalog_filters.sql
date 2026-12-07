begin;
do $$
declare
 admin uuid:=gen_random_uuid();regular uuid:=gen_random_uuid();animal_id uuid;
 response jsonb;failed boolean;
begin
 insert into auth.users(id,email,raw_user_meta_data)
 values(admin,'catalog-filter-admin-'||admin||'@game.test',jsonb_build_object('username','CatalogFilterAdmin')),
       (regular,'catalog-filter-player-'||regular||'@game.test',jsonb_build_object('username','CatalogFilterPlayer'));
 insert into public.bf_admin_users(user_id) values(admin);

 insert into public.bf_animal_catalog(name,species,element,power,rarity,art_seed)
 select 'Admin Catalog Filter QA '||left(admin::text,8)||' '||element||' '||rarity,
        'Admin Catalog Filter QA '||left(admin::text,8)||' '||element||' '||rarity,
        element,0,rarity,9101
 from (values
   ('Air','common'),('Air','rare'),('Water','rare'),
   ('Earth','epic'),('Earth','legendary'),('Earth','mythical')
 ) as fixtures(element,rarity);
  update public.bf_animal_catalog
  set created_at=case
    when name like '% Air common' then '2024-01-01 00:00:00+00'::timestamptz
    when name like '% Earth mythical' then '2026-01-01 00:00:00+00'::timestamptz
    else '2025-01-01 00:00:00+00'::timestamptz
  end
  where name like 'Admin Catalog Filter QA '||left(admin::text,8)||' %';

 perform set_config('request.jwt.claim.sub',admin::text,true);
 response:=public.bf_admin_catalog_filtered('animal','Admin Catalog Filter QA '||left(admin::text,8),0,false,null,null);
 assert (response->>'total')::integer=6;
 response:=public.bf_admin_catalog_filtered('animal','Admin Catalog Filter QA '||left(admin::text,8),0,false,'Air',null);
 assert (response->>'total')::integer=2;
 assert not exists(select 1 from jsonb_array_elements(response->'entries') entry where entry->>'element'<>'Air');
 response:=public.bf_admin_catalog_filtered('animal','Admin Catalog Filter QA '||left(admin::text,8),0,false,null,'rare');
 assert (response->>'total')::integer=2;
 response:=public.bf_admin_catalog_filtered('animal','Admin Catalog Filter QA '||left(admin::text,8),0,false,'Air','rare');
 assert (response->>'total')::integer=1;
 assert response->'entries'->0->>'rarity'='rare';
  response:=public.bf_admin_catalog_filtered_sorted('animal','Admin Catalog Filter QA '||left(admin::text,8),0,false,null,null,'newest');
  assert response->>'total'='6';
  assert response->'entries'->0->>'name' like '% Earth mythical';
  response:=public.bf_admin_catalog_filtered_sorted('animal','Admin Catalog Filter QA '||left(admin::text,8),0,false,null,null,'name');
  assert response->'entries'->0->>'name' like '% Air common';

 failed:=false;
 begin
   perform public.bf_admin_catalog_filtered('fusion','',0,false,'Air',null);
 exception when others then failed:=true;
 end;
 assert failed;
  failed:=false;
  begin
    perform public.bf_admin_catalog_filtered_sorted('fusion','',0,false,null,null,'newest');
  exception when others then failed:=true;
  end;
  assert failed;

 perform set_config('request.jwt.claim.sub',regular::text,true);
 failed:=false;
 begin
   perform public.bf_admin_catalog_filtered('animal','Admin Catalog Filter QA',0,false,null,null);
 exception when others then failed:=true;
 end;
 assert failed;
 assert not has_function_privilege('anon','public.bf_admin_catalog_filtered(text,text,integer,boolean,text,text)','execute');
 assert has_function_privilege('authenticated','public.bf_admin_catalog_filtered(text,text,integer,boolean,text,text)','execute');
  assert not has_function_privilege('anon','public.bf_admin_catalog_filtered_sorted(text,text,integer,boolean,text,text,text)','execute');
  assert has_function_privilege('authenticated','public.bf_admin_catalog_filtered_sorted(text,text,integer,boolean,text,text,text)','execute');
end $$;
rollback;
