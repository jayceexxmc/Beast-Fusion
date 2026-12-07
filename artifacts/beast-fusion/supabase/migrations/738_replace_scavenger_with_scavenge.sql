begin;
set local lock_timeout='5s';
set local statement_timeout='120s';
set local bf.complex_ability_migration='on';

do $$
begin
  if not exists (select 1 from public.bf_complex_ability_catalog where id='scavenge') then
    raise exception 'Scavenge must exist before replacing Scavenger';
  end if;
end;
$$;

update public.bf_animal_catalog
set complex_ability_id='scavenge'
where complex_ability_id='scavenger';

update public.bf_complex_fusion_ability_assignments
set ability_id='scavenge'
where ability_id='scavenger';

update public.bf_fakimal_catalog
set complex_ability_id='scavenge'
where complex_ability_id='scavenger';

update public.cards
set complex_ability_id='scavenge'
where complex_ability_id='scavenger';

update public.bf_ranked_custom_requests
set complex_ability_id='scavenge'
where complex_ability_id='scavenger';

delete from public.bf_complex_ability_catalog
where id='scavenger';

do $$
begin
  if exists (select 1 from public.bf_animal_catalog where complex_ability_id='scavenger')
    or exists (select 1 from public.bf_complex_fusion_ability_assignments where ability_id='scavenger')
    or exists (select 1 from public.bf_fakimal_catalog where complex_ability_id='scavenger')
    or exists (select 1 from public.cards where complex_ability_id='scavenger')
    or exists (select 1 from public.bf_ranked_custom_requests where complex_ability_id='scavenger')
    or exists (select 1 from public.bf_complex_ability_catalog where id='scavenger') then
    raise exception 'Scavenger references remain after migration';
  end if;
end;
$$;

notify pgrst,'reload schema';
commit;
