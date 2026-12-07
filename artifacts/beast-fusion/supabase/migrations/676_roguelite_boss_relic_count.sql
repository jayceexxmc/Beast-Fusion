create or replace function public.bf_roguelite_boss_preview(
  p_run uuid,
  p_level integer,
  p_optional boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_run public.bf_complex_roguelite_runs;
  v_preview public.bf_complex_roguelite_boss_previews;
  v_boss public.bf_complex_roguelite_boss_catalog;
  v_avatar_path text;
  v_boss_number integer;
  v_relics jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to view the Boss preview.'; end if;
  select * into v_run from public.bf_complex_roguelite_runs
    where id=p_run and user_id=auth.uid() and status='active';
  if not found or p_level is distinct from v_run.level then
    raise exception 'This Boss preview is no longer available for the current floor.';
  end if;
  if p_optional then
    if coalesce(v_run.event->>'id','')<>'optional_boss'
      and coalesce((v_run.pending_battle->>'optional')::boolean,false) is not true then
      raise exception 'There is no optional Boss encounter to preview.';
    end if;
  elsif p_level%10<>0 then
    raise exception 'This floor does not have a mandatory Boss.';
  end if;

  select * into v_preview from public.bf_complex_roguelite_boss_previews
    where run_id=p_run and level=p_level and optional=p_optional;
  if not found then
    v_boss_number:=case when p_optional
      then 1+floor(random()*20)::integer
      else ((p_level/10-1)%20)+1 end;
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',curse.id,'name',curse.name,'description',curse.description
    ) order by curse.id),'[]'::jsonb)
    into v_relics
    from (
      select id,name,description from public.bf_complex_roguelite_relics
      where cursed
      order by gen_random_uuid()
      limit greatest(1,least(50,case when p_level<10 then 1 else 2*(p_level/10) end))
    ) curse;
    insert into public.bf_complex_roguelite_boss_previews(
      run_id,level,optional,boss_number,cursed_relics
    ) values(p_run,p_level,p_optional,v_boss_number,coalesce(v_relics,'[]'::jsonb))
    on conflict(run_id,level,optional) do nothing;
    select * into v_preview from public.bf_complex_roguelite_boss_previews
      where run_id=p_run and level=p_level and optional=p_optional;
  end if;

  select * into v_boss from public.bf_complex_roguelite_boss_catalog
    where boss_number=v_preview.boss_number;
  select image_path into v_avatar_path from public.bf_complex_roguelite_avatar_catalog
    where avatar_role='boss' and avatar_index=v_preview.boss_number;
  if v_boss.boss_number is null or v_avatar_path is null then
    raise exception 'The Boss preview is missing its catalog entry or avatar.';
  end if;
  return jsonb_build_object(
    'run_id',p_run,'level',p_level,'optional',p_optional,
    'boss_number',v_boss.boss_number,'name',v_boss.name,
    'archetype',v_boss.archetype,'personality',v_boss.personality,
    'avatar_path',v_avatar_path,'cursed_relics',v_preview.cursed_relics
  );
end
$$;
revoke all on function public.bf_roguelite_boss_preview(uuid,integer,boolean) from public,anon;
grant execute on function public.bf_roguelite_boss_preview(uuid,integer,boolean) to authenticated;
