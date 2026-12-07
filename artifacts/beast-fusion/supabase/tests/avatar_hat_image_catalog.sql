\set ON_ERROR_STOP on
begin;
do $test$
begin
 assert exists(select 1 from information_schema.columns where table_schema='public' and table_name='bf_avatar_cosmetic_catalog' and column_name='image_path');
 assert exists(select 1 from information_schema.columns where table_schema='public' and table_name='bf_avatar_cosmetic_catalog' and column_name='image_scale');
 assert exists(select 1 from storage.buckets where id='avatar-hats' and public);
 assert exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='bf_avatar_hat_public_read');
 assert exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='bf_avatar_hat_admin_insert');
 assert to_regprocedure('public.bf_admin_avatar_hat_save(jsonb)') is not null;
 assert not has_function_privilege('anon','public.bf_admin_avatar_hat_save(jsonb)','EXECUTE');
 assert has_function_privilege('authenticated','public.bf_admin_avatar_hat_save(jsonb)','EXECUTE');
 assert exists(select 1 from pg_trigger where tgname='bf_profile_avatar_cosmetic_guard' and not tgisinternal);
 raise notice 'PASS: image hat catalog, public image reads, admin-only writes, and owned-hat profile guard.';
end $test$;
rollback;
