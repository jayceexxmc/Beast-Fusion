begin;

alter table public.cards add column fusion_duplicate_confirmed boolean not null default false;

-- Only owned ingredient IDs may be looked up. Return public discovery metadata,
-- never another player's private card or art.
create function public.bf_fusion_recipe_check(p_parents uuid[])
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare identity_key text; found public.bf_discoveries;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if coalesce(cardinality(p_parents),0) not between 2 and 3
    or (select count(distinct id) from unnest(p_parents) id)<>cardinality(p_parents)
    or (select count(*) from public.cards where id=any(p_parents) and owner_id=auth.uid() and copies>0)<>cardinality(p_parents)
  then raise exception 'Choose two or three different cards you own'; end if;
  identity_key:=public.bf_recipe_identity(jsonb_build_object('parents',to_jsonb(p_parents)));
  select * into found from public.bf_discoveries where kind='fusion' and identity=identity_key;
  return jsonb_build_object('exists',found.id is not null,
    'name',coalesce((select name from public.bf_shared_defaults where identity=identity_key),found.name),
    'founder_username',found.founder_username);
end $$;
revoke all on function public.bf_fusion_recipe_check(uuid[]) from public,anon;
grant execute on function public.bf_fusion_recipe_check(uuid[]) to authenticated;

create function public.bf_guard_duplicate_fusion()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.category='Fusion' then
    -- Runs after identity validation and before discovery/cell-spending triggers.
    -- Serialize identical recipes to catch another player's concurrent creation.
    perform pg_advisory_xact_lock(hashtextextended('fusion-recipe:'||new.discovery_identity,0));
    if not new.fusion_duplicate_confirmed and exists(
      select 1 from public.bf_discoveries where kind='fusion' and identity=new.discovery_identity
    ) then
      raise exception using errcode='P0001',message='FUSION_ALREADY_CREATED: This recipe already exists. Confirm before spending a Fusion Cell.';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.bf_guard_duplicate_fusion() from public,anon,authenticated;
create trigger bf_recipe_duplicate_guard before insert on public.cards
  for each row execute function public.bf_guard_duplicate_fusion();

notify pgrst,'reload schema';
commit;
