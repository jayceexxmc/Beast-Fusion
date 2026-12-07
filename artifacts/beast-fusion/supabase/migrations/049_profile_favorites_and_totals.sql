begin;
create table public.bf_profile_favorites(
 user_id uuid not null references public.profiles(id) on delete cascade,
 card_id uuid not null references public.cards(id) on delete cascade,
 slot smallint not null check(slot between 1 and 4),
 primary key(user_id,card_id),unique(user_id,slot)
);
alter table public.bf_profile_favorites enable row level security;
revoke all on public.bf_profile_favorites from public,anon,authenticated;
grant select on public.bf_profile_favorites to authenticated;
grant all on public.bf_profile_favorites to service_role;
create policy own_read on public.bf_profile_favorites for select to authenticated using(user_id=auth.uid());
create index if not exists bf_discoveries_founder_idx on public.bf_discoveries(founder_id);
create index if not exists bf_variants_founder_idx on public.bf_card_variants(founder_id);

create function public.bf_profile_notes_state() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();fusion_count bigint;mythical_count bigint;variant_count bigint;
begin
 if uid is null then raise exception 'Sign in to view your field notes';end if;
 select count(*) filter(where kind='fusion'),count(*) filter(where kind='mythical')
 into fusion_count,mythical_count from public.bf_discoveries where founder_id=uid;
 select count(*) into variant_count from public.bf_card_variants where founder_id=uid;
 return jsonb_build_object(
  'favorite_ids',(select coalesce(jsonb_agg(f.card_id order by f.slot),'[]') from public.bf_profile_favorites f
   join public.cards c on c.id=f.card_id and c.owner_id=uid and c.copies>0 where f.user_id=uid),
  'coins_earned',(select coalesce(sum(amount),0) from public.bf_coin_events where user_id=uid and amount>0),
  'first_discoveries',fusion_count+mythical_count+variant_count,
  'discoveries',jsonb_build_object('fusions',fusion_count,'mythicals',mythical_count,'variants',variant_count));
end $$;
create function public.bf_profile_favorite(p_card uuid,p_enabled boolean) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();free_slot smallint;
begin
 if uid is null then raise exception 'Sign in to select favorites';end if;
 if p_enabled is null then raise exception 'Specify whether to add or remove a favorite';end if;
 -- Serialize additions/removals per account, including concurrent devices.
 perform 1 from public.profiles where id=uid for update;
 if not found then raise exception 'Initialize your profile first';end if;
 if p_enabled then
  perform 1 from public.cards where id=p_card and owner_id=uid and copies>0 for share;
  if not found then raise exception 'Only owned cards can be favorites';end if;
  if not exists(select 1 from public.bf_profile_favorites where user_id=uid and card_id=p_card) then
   select s::smallint into free_slot from generate_series(1,4)s where not exists(
    select 1 from public.bf_profile_favorites f where f.user_id=uid and f.slot=s) order by s limit 1;
   if free_slot is null then raise exception 'Your four favorite slots are full. Remove a favorite first.';end if;
   insert into public.bf_profile_favorites values(uid,p_card,free_slot);
  end if;
 else delete from public.bf_profile_favorites where user_id=uid and card_id=p_card;
 end if;
 return public.bf_profile_notes_state();
end $$;
revoke all on function public.bf_profile_notes_state(),public.bf_profile_favorite(uuid,boolean) from public,anon;
grant execute on function public.bf_profile_notes_state(),public.bf_profile_favorite(uuid,boolean) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
