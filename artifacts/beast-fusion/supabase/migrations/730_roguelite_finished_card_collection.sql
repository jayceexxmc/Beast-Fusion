create or replace function public.bf_roguelite_collect_finished_card()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  added_copies integer:=0;
  active_run uuid;
begin
  if coalesce(new.is_golden,false)=coalesce(new.is_monochrome,false) then
    return new;
  end if;

  if tg_op='INSERT' then
    added_copies:=greatest(coalesce(new.copies,0),0);
  elsif tg_op='UPDATE' then
    if coalesce(new.is_golden,false) is distinct from coalesce(old.is_golden,false)
      or coalesce(new.is_monochrome,false) is distinct from coalesce(old.is_monochrome,false) then
      added_copies:=greatest(coalesce(new.copies,0),0);
    else
      added_copies:=greatest(coalesce(new.copies,0)-coalesce(old.copies,0),0);
    end if;
  end if;

  if added_copies=0 then return new; end if;

  select r.id into active_run
  from public.bf_complex_roguelite_runs r
  where r.user_id=new.owner_id and r.status in ('active','awaiting_life')
  order by r.created_at desc
  limit 1
  for update;

  if active_run is not null then
    update public.bf_complex_roguelite_runs
    set obtained_card_ids=coalesce(obtained_card_ids,'{}'::uuid[])||array_fill(new.id,array[added_copies]),
        updated_at=clock_timestamp()
    where id=active_run and status in ('active','awaiting_life');
    perform public.bf_roguelite_sync_card_copies(active_run);
  end if;

  return new;
end
$$;

revoke all on function public.bf_roguelite_collect_finished_card() from public,anon,authenticated;
drop trigger if exists trg_bf_roguelite_collect_finished_card on public.cards;
create trigger trg_bf_roguelite_collect_finished_card
after insert or update on public.cards
for each row execute function public.bf_roguelite_collect_finished_card();
