-- TEST-ONLY Supabase infrastructure stub. Never run this on a real project.
do $$ begin
  if current_database()<>'beast_fusion_test' then raise exception 'This bootstrap only runs in beast_fusion_test'; end if;
end $$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users(
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb default '{}',
  raw_app_meta_data jsonb default '{}',
  is_anonymous boolean not null default false,
  created_at timestamptz not null default clock_timestamp()
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)
$$;
create function auth.role() returns text language sql stable as $$
  select current_setting('request.jwt.claim.role',true)
$$;
grant usage on schema auth to anon,authenticated,service_role;
grant execute on function auth.uid(),auth.jwt(),auth.role() to anon,authenticated,service_role;
create schema storage;
create schema extensions;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid,bucket_id text,name text,metadata jsonb,owner_id text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select string_to_array(name,'/')
$$;
-- Supabase installs pgcrypto in extensions; local PostgreSQL installs it in
-- public via the first migration, so keep the schema-qualified RPC usable.
create function extensions.gen_random_bytes(p_bytes integer) returns bytea
language plpgsql volatile set search_path=public,pg_temp as $$
begin
  return public.gen_random_bytes(p_bytes);
end
$$;
grant usage on schema storage to authenticated,service_role;
grant all on storage.objects to authenticated,service_role;
create publication supabase_realtime;
