begin;
set local lock_timeout='5s';

-- Finished cards may still be owned, but they are not eligible duplicate-crate
-- rewards. Keep this exclusion in both shared candidate sources so availability
-- and duplicate odds use the same pool as actual draws.
do $$
declare
  definition text;
  anchor text := 'and c.owner_id=p_user and c.category=''Animal'' and c.copies<99';
  fusion_anchor text :=
    'and c.owner_id = p_user'||chr(10)||
    '    and c.category = ''Fusion'''||chr(10)||
    '    and c.copies < 99';
begin
  definition:=pg_get_functiondef('public.bf_crate_candidates(uuid,text,boolean)'::regprocedure);
  if position('not c.is_golden and not c.is_monochrome' in definition)=0 then
    if position(anchor in definition)=0 then
      raise exception 'Unexpected animal crate candidate function; refusing to patch';
    end if;
    definition:=replace(
      definition,
      anchor,
      anchor||' and not c.is_golden and not c.is_monochrome'
    );
    execute definition;
  end if;

  definition:=pg_get_functiondef('public.bf_crate_fusion_candidates(uuid,text,boolean)'::regprocedure);
  if position('and not c.is_golden' in definition)=0
     or position('and not c.is_monochrome' in definition)=0 then
    if position(fusion_anchor in definition)=0 then
      raise exception 'Unexpected fusion crate candidate function; refusing to patch';
    end if;
    definition:=replace(
      definition,
      fusion_anchor,
      fusion_anchor||chr(10)||
        '    and not c.is_golden'||chr(10)||
        '    and not c.is_monochrome'
    );
    execute definition;
  end if;
end
$$;

notify pgrst,'reload schema';
commit;
