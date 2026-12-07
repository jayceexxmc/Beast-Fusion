begin;
-- Read credit by an owned fusion, not by ingredient UUIDs from another owner's
-- recipe. Public discovery metadata remains behind an authorized RPC.
create function public.bf_collection_fusion_discovery(p_card uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare c public.cards; credit public.bf_discoveries; identity_key text;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501';end if;
 select * into c from public.cards where id=p_card and owner_id=auth.uid() and category='Fusion';
 if not found then raise exception 'Fusion card not found in your collection' using errcode='42501';end if;
 identity_key:=coalesce(nullif(c.discovery_identity,''),public.bf_recipe_identity(c.recipe));
 select * into credit from public.bf_discoveries where identity=identity_key and kind='fusion';
 return jsonb_build_object('recorded',credit.id is not null,'founder_username',credit.founder_username,'discovered_at',credit.discovered_at);
end $$;
revoke all on function public.bf_collection_fusion_discovery(uuid) from public,anon;
grant execute on function public.bf_collection_fusion_discovery(uuid) to authenticated;
commit;
