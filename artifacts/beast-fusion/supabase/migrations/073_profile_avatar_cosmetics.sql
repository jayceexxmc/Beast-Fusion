begin;

alter table public.profiles
  add column if not exists avatar_border text,
  add column if not exists avatar_hat text;

alter table public.profiles
  drop constraint if exists profiles_avatar_border_check,
  add constraint profiles_avatar_border_check check (
    avatar_border is null or avatar_border = any (array[
      'aurora','nebula','galaxy','solar-flare','rainbow-prism','candy-swirl','neon-arcade','electric-reef','dragonfire','emberglow',
      'lava-flow','ocean-current','tropical-tide','glacier','arctic-aurora','blossom','sakura','rose-gold','rainbow-petal','verdant-vines',
      'mossy-grove','emerald-crown','gold-rush','silver-moon','copper-coil','opal-shimmer','hologram','starlight','moonbeam','comet-trail',
      'meteor-shower','sunburst','thundercloud','jellyfish-glow','bioluminescence','coral-reef','butterfly-wing','honeycomb','berry-burst','cotton-candy',
      'twilight','desert-sunset','alpine-sky','crystal-cave','peacock','carnival','confetti','mystic-rune','spirit-flame','arctic-fox'
    ]::text[])
  ),
  drop constraint if exists profiles_avatar_hat_check,
  add constraint profiles_avatar_hat_check check (
    avatar_hat is null or avatar_hat = any (array[
      'top-hat','fedora','halo','horns','snapback','turtle','nest-egg','crown','flower-crown','wizard','party-hat','beanie',
      'pirate','cowboy','deer-antlers','headphones','rain-cloud','butterfly','chef','jester','propeller','shell','sprout','starry-veil'
    ]::text[])
  );

-- Existing profile updates are already constrained by the player's own-row RLS policy.
grant update (avatar_border, avatar_hat) on public.profiles to authenticated;

-- Only the trusted API server can look up other players' public avatar decorations.
-- The API authenticates callers and signs the private avatar image URLs separately.
create or replace function public.bf_player_avatar_profiles(p_user_ids uuid[])
returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if p_user_ids is null or cardinality(p_user_ids) > 100 then
    raise exception 'Request at most 100 player avatars';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'user_id',p.id,
      'avatar_path',p.avatar_url,
      'avatar_border',p.avatar_border,
      'avatar_hat',p.avatar_hat
    ) order by p.id)
    from public.profiles p
    where p.id = any(p_user_ids)
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.bf_player_avatar_profiles(uuid[]) from public,anon,authenticated;
grant execute on function public.bf_player_avatar_profiles(uuid[]) to service_role;

notify pgrst,'reload schema';
commit;
