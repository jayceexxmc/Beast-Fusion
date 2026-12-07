begin;

do $test$
declare
  v_bucket_mimes text[];
  v_action_definition text:=pg_get_functiondef('public.bf_ranked_action(text,jsonb)'::regprocedure);
  v_fakimal_definition text:=pg_get_functiondef('public.bf_admin_fakimal_catalog(text,jsonb)'::regprocedure);
  v_custom_policy text;
begin
  select allowed_mime_types into v_bucket_mimes
  from storage.buckets where id='catalog-art';
  if not ('image/gif'=any(v_bucket_mimes)) or not ('video/mp4'=any(v_bucket_mimes)) then
    raise exception 'The shared-art bucket must accept GIF and MP4 media';
  end if;

  if position('video/mp4' in v_action_definition)=0
    or position('4194304' in v_action_definition)=0
    or position('custom-cards' in v_action_definition)=0
    or position('up to 4 MB' in v_action_definition)=0 then
    raise exception 'Custom-card submissions must validate MP4 format and the 4 MB limit on the server';
  end if;

  if position('video/mp4' in v_fakimal_definition)=0
    or position('image/gif' in v_fakimal_definition)=0
    or position('8388608' in v_fakimal_definition)=0 then
    raise exception 'Fakimal art must allow GIF and MP4 while keeping its 8 MB cap';
  end if;

  select pg_get_expr(polwithcheck,polrelid) into v_custom_policy
  from pg_policy
  where polrelid='storage.objects'::regclass and polname='bf_custom_card_art_insert';
  if v_custom_policy is null
    or position('video/mp4' in v_custom_policy)=0
    or position('4194304' in v_custom_policy)=0 then
    raise exception 'Custom-card uploads must be restricted to valid media up to 4 MB at storage insertion';
  end if;
end
$test$;

rollback;
