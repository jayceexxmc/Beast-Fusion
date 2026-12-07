begin;
set local lock_timeout = '5s';

alter table public.bf_bible_prayer_requests
  drop constraint if exists bf_bible_prayer_requests_request_text_check;
alter table public.bf_bible_prayer_requests
  add constraint bf_bible_prayer_requests_request_text_check
  check (length(btrim(request_text)) between 3 and 240);

create or replace function public.bf_bible_prayer_create(p_user uuid, p_text text, p_anonymous boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  request public.bf_bible_prayer_requests;
  normalized_text text := btrim(coalesce(p_text, ''));
begin
  if p_user is null or p_anonymous is null then
    raise exception 'Sign in and choose whether to post anonymously';
  end if;
  if length(normalized_text) not between 3 and 240 then
    raise exception 'Prayer requests must be between 3 and 240 characters';
  end if;

  perform 1 from public.profiles where id = p_user for update;
  if not found then
    raise exception 'Player profile was not found';
  end if;
  if (select count(*) from public.bf_bible_prayer_requests where user_id = p_user) >= 3 then
    raise exception 'Remove one of your existing requests before posting another';
  end if;

  insert into public.bf_bible_prayer_requests(user_id, request_text, is_anonymous)
  values (p_user, normalized_text, p_anonymous)
  returning * into request;

  return jsonb_build_object(
    'ok', true,
    'id', request.id,
    'text', request.request_text,
    'author_name', case when request.is_anonymous then 'Anonymous player'
      else coalesce((select username from public.profiles where id = p_user), 'Beast Fusion player') end,
    'anonymous', request.is_anonymous,
    'created_at', request.created_at,
    'prayer_count', 0,
    'prayed', false,
    'mine', true
  );
end;
$$;

notify pgrst, 'reload schema';
commit;
