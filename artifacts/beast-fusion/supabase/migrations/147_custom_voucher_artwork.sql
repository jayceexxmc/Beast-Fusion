-- Let players submit custom-card artwork with a voucher proposal.
-- Player uploads are isolated to their own catalog-art namespace; approval
-- promotes the art path onto their personal card via the shared-art resolver.
begin;

alter table public.bf_ranked_custom_requests
  add column if not exists image_path text;

drop policy if exists bf_custom_card_art_insert on storage.objects;
create policy bf_custom_card_art_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'catalog-art'
    and (storage.foldername(name))[1] = 'custom-cards'
    and (storage.foldername(name))[2] = auth.uid()::text
    and owner_id = auth.uid()::text
    and metadata->>'mimetype' in ('image/png','image/jpeg','image/webp','image/gif')
    and case
      when coalesce(metadata->>'size','') ~ '^[0-9]+$'
      then (metadata->>'size')::bigint between 1 and 8388608
      else false
    end
  );

do $migration$
declare
  definition text;
  submit_anchor text := '  update public.bf_ranked_custom_requests set status=''pending'',name=trim(p_payload->>''name''),description=trim(p_payload->>''description''),
   power=(p_payload->>''power'')::integer,element=p_payload->>''element'',admin_note=null where id=voucher.id;';
  submit_replacement text := '  if coalesce(nullif(p_payload->>''image_path'',''''),voucher.image_path) is null
   or not exists(
    select 1 from storage.objects o
    where o.bucket_id=''catalog-art''
     and o.name=coalesce(nullif(p_payload->>''image_path'',''''),voucher.image_path)
     and (storage.foldername(o.name))[1]=''custom-cards''
     and (storage.foldername(o.name))[2]=uid::text
     and o.owner_id=uid::text
     and o.metadata->>''mimetype'' in(''image/png'',''image/jpeg'',''image/webp'',''image/gif'')
     and case when coalesce(o.metadata->>''size'','''') ~ ''^[0-9]+$''
       then (o.metadata->>''size'')::bigint between 1 and 8388608 else false end
   ) then raise exception ''Upload valid custom-card art (PNG, JPEG, WebP, or GIF up to 8 MB) first'';end if;
  update public.bf_ranked_custom_requests set status=''pending'',name=trim(p_payload->>''name''),description=trim(p_payload->>''description''),
   power=(p_payload->>''power'')::integer,element=p_payload->>''element'',image_path=coalesce(nullif(p_payload->>''image_path'',''''),voucher.image_path),admin_note=null where id=voucher.id;';
  review_anchor text := '  insert into public.cards(owner_id,name,element,power,category,description,rarity)
  values(r.user_id,r.name,r.element,r.power,''Animal'',r.description,''mythical'') returning * into c;';
  review_replacement text := '  insert into public.cards(owner_id,name,image_path,element,power,category,description,rarity)
  values(r.user_id,r.name,''shared:''||r.image_path,r.element,r.power,''Animal'',r.description,''mythical'') returning * into c;';
begin
  if to_regprocedure('public.bf_ranked_action(text,jsonb)') is null
    or to_regprocedure('public.bf_ranked_custom_review(uuid,boolean,text)') is null
    or to_regclass('storage.buckets') is null then
    raise exception 'Required custom-card or Storage objects are missing';
  end if;
  if not exists(select 1 from storage.buckets where id='catalog-art' and 'image/gif'=any(allowed_mime_types)) then
    raise exception 'Apply migration 146 before enabling custom-card GIF artwork';
  end if;

  definition := pg_get_functiondef('public.bf_ranked_action(text,jsonb)'::regprocedure);
  if position(submit_anchor in definition)=0 then
    raise exception 'Ranked proposal implementation changed; inspect bf_ranked_action before applying custom-art support';
  end if;
  execute replace(definition,submit_anchor,submit_replacement);

  definition := pg_get_functiondef('public.bf_ranked_custom_review(uuid,boolean,text)'::regprocedure);
  if position(review_anchor in definition)=0 then
    raise exception 'Custom-card approval implementation changed; inspect bf_ranked_custom_review before applying custom-art support';
  end if;
  execute replace(definition,review_anchor,review_replacement);
end
$migration$;

notify pgrst,'reload schema';
commit;
