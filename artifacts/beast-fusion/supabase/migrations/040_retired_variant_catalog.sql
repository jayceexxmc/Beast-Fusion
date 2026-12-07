begin;
do $$declare d text;begin
 d:=pg_get_functiondef('public.bf_ranked_variant(uuid)'::regprocedure);
 if position('where cv.active and not cv.ranked_prize' in d)=0 then raise exception 'Unexpected Unique variant selection';end if;
 execute replace(d,'where cv.active and not cv.ranked_prize','where cv.active and not public.bf_catalog_retired(cv.parent_identity) and not cv.ranked_prize');
 d:=pg_get_functiondef('public.bf_variant_catalog(text,text,integer)'::regprocedure);
 if position('where (active or public.bf_is_admin())' in d)=0 then raise exception 'Unexpected variant catalog';end if;
 -- Public browsing hides removed parents. Holders may still manage their old
 -- variants from the owned card, and admins may manage a specific parent.
 execute replace(d,'where (active or public.bf_is_admin())',
  'where (not public.bf_catalog_retired(parent_identity) or (p_parent is not null and (public.bf_is_admin() or exists(select 1 from public.bf_variant_ownership o join public.bf_card_variants owned on owned.id=o.variant_id where o.user_id=auth.uid() and owned.parent_identity=bf_card_variants.parent_identity)))) and (active or public.bf_is_admin())');
end $$;
commit;
