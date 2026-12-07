begin;
set local lock_timeout='5s';

create or replace function public.bf_discovery_art_state()
returns jsonb
language plpgsql
stable
security definer
set search_path=public,pg_temp
as $$
declare uid uuid:=auth.uid();
begin
  if uid is null then raise exception 'Sign in required';end if;
  return jsonb_build_object(
    'standalone_cards',true,
    'variants',(select coalesce(jsonb_agg(public.bf_variant_info(variant_id) order by acquired_at desc),'[]')
      from public.bf_variant_ownership where user_id=uid),
    'equips',(select coalesce(jsonb_agg(jsonb_build_object('card_id',card_id,'variant_id',variant_id)),'[]')
      from public.bf_variant_equips where user_id=uid),
    'submissions',(select coalesce(jsonb_agg(to_jsonb(s) order by created_at desc),'[]')
      from public.bf_art_submissions s where user_id=uid and s.kind='fusion'),
    'eligible_fusions',(select coalesce(jsonb_agg(jsonb_build_object(
        'identity',d.identity,
        'name',coalesce(s.name,d.name),
        'community_contributor',d.founder_id is distinct from uid,
        'ingredients',case
          when jsonb_typeof(d.recipe->'ingredients')='array' then d.recipe->'ingredients'
          else '[]'::jsonb
        end
      ) order by d.discovered_at desc),'[]')
      from public.bf_discoveries d
      left join public.bf_shared_defaults s using(identity)
      where d.kind='fusion'
        and (
          (d.founder_id=uid and exists(
            select 1 from public.cards c
            where c.owner_id=uid and c.discovery_identity=d.identity and c.category='Fusion'
          ))
          or (
            d.founder_was_guest
            and s.image_path is null
            and not exists(
              select 1 from public.bf_art_submissions submitted
              where submitted.identity=d.identity and submitted.kind='fusion'
                and submitted.status in('pending','revision')
                and submitted.user_id<>uid
            )
            and not exists(
              select 1 from public.bf_art_submissions approved
              where approved.identity=d.identity and approved.kind='fusion'
                and approved.status='approved'
            )
          )
        )
    )
  );
end
$$;

notify pgrst,'reload schema';
commit;
