begin;

-- Personal BFA framing only: never rewrite the source image or regular card crop.
create table public.bf_bfa_art_crops (
  owner_id uuid not null references auth.users(id) on delete cascade,
  card_id uuid not null references public.cards(id) on delete cascade,
  x double precision not null check (x between 0 and 100),
  y double precision not null check (y between 0 and 100),
  zoom double precision not null check (zoom between 1 and 2.5),
  primary key (owner_id, card_id)
);
alter table public.bf_bfa_art_crops enable row level security;
revoke all on public.bf_bfa_art_crops from anon, authenticated;

create function public.bf_bfa_art_crop(p_card uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_crop jsonb;
begin
  if v_uid is null or not exists (
    select 1 from public.cards c join public.bf_card_grades g on g.card_id = c.id
    where c.id = p_card and c.owner_id = v_uid and c.copies > 0
      and g.owner_id = v_uid and g.grade is not null
  ) then
    return jsonb_build_object('editable', false, 'crop', null);
  end if;
  select jsonb_build_object('x', b.x, 'y', b.y, 'zoom', b.zoom)
    into v_crop from public.bf_bfa_art_crops b
    where b.owner_id = v_uid and b.card_id = p_card;
  return jsonb_build_object('editable', true, 'crop', v_crop);
end;
$$;

create function public.bf_bfa_art_crop_save(
  p_card uuid, p_x double precision, p_y double precision, p_zoom double precision
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in to crop your graded card' using errcode = '42501'; end if;
  if p_x is null or p_y is null or p_zoom is null
    or not (p_x between 0 and 100 and p_y between 0 and 100 and p_zoom between 1 and 2.5)
  then raise exception 'Choose a valid artwork crop' using errcode = '22023'; end if;

  perform 1 from public.cards c where c.id = p_card and c.owner_id = v_uid and c.copies > 0 for share;
  if not found or not exists (
    select 1 from public.bf_card_grades g
    where g.card_id = p_card and g.owner_id = v_uid and g.grade is not null
  ) then raise exception 'Only your owned BFA graded cards can be cropped' using errcode = '42501'; end if;

  insert into public.bf_bfa_art_crops(owner_id, card_id, x, y, zoom)
    values (v_uid, p_card, p_x, p_y, p_zoom)
    on conflict (owner_id, card_id) do update set x = excluded.x, y = excluded.y, zoom = excluded.zoom;
  return jsonb_build_object('editable', true, 'crop', jsonb_build_object('x', p_x, 'y', p_y, 'zoom', p_zoom));
end;
$$;

revoke all on function public.bf_bfa_art_crop(uuid) from public, anon;
revoke all on function public.bf_bfa_art_crop_save(uuid, double precision, double precision, double precision) from public, anon;
grant execute on function public.bf_bfa_art_crop(uuid) to authenticated;
grant execute on function public.bf_bfa_art_crop_save(uuid, double precision, double precision, double precision) to authenticated;
notify pgrst, 'reload schema';
commit;
