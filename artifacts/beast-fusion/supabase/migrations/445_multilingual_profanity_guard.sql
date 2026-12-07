create or replace function public.bf_contains_known_profanity(p_text text)
returns boolean
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  normalized text := lower(coalesce(p_text, ''));
begin
  normalized := translate(normalized, '013457@$', 'oieastas');
  normalized := regexp_replace(normalized, '([[:alnum:]])[!|]([[:alnum:]])', '\1i\2', 'g');
  normalized := translate(normalized, 'áàâäãåéèêëíìîïóòôöõúùûüýÿç', 'aaaaaaeeeeiiiiooooouuuuyyc');
  normalized := regexp_replace(normalized, '([[:alnum:]])\1+', '\1', 'g');
  normalized := regexp_replace(normalized, '[^[:alnum:]_]+', ' ', 'g');

  return exists (
    select 1
    from regexp_split_to_table(normalized, '\s+') as token
    where token = any (array[
      'fuck','fucker','fucking','fucked','motherfucker','shit','shitty','bullshit',
      'bitch','bitches','bitching','ass','asshole','arsehole','bastard','dick',
      'dickhead','cunt','cock','prick','whore','slut','wanker','twat','dammit',
      'mierda','joder','puta','puto','coño','cabron','cabrona','gilipollas',
      'putain','merde','connard','connasse','salope','scheisse','scheiße','fick',
      'arschloch','hurensohn','porra','caralho','stronzo','puttana','klootzak',
      'kurwa','chuj','jebac','pierdol','suka','blyad','blyat','сука','блядь',
      'хуй','пизда','ебать','orospu','sik','bok','chutiya','madarchod','behenchod',
      'くそ','ちくしょう','씨발','개새끼','좆','傻逼'
    ]::text[])
  );
end;
$$;

create or replace function public.bf_profanity_column_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_text text := coalesce(to_jsonb(new)->>tg_argv[0], '');
  previous_text text;
begin
  if tg_op = 'UPDATE' then
    previous_text := to_jsonb(old)->>tg_argv[0];
    if current_text is not distinct from previous_text then
      return new;
    end if;
  end if;

  if public.bf_contains_known_profanity(current_text) then
    raise exception 'Please remove profanity from this text and try again.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke all on function public.bf_contains_known_profanity(text) from public, anon, authenticated;
revoke all on function public.bf_profanity_column_guard() from public, anon, authenticated;

drop trigger if exists bf_profile_username_profanity_guard on public.profiles;
create trigger bf_profile_username_profanity_guard
  before insert or update on public.profiles
  for each row execute function public.bf_profanity_column_guard('username');

drop trigger if exists bf_care_nickname_profanity_guard on public.bf_companions;
create trigger bf_care_nickname_profanity_guard
  before insert or update on public.bf_companions
  for each row execute function public.bf_profanity_column_guard('nickname');

drop trigger if exists bf_fusion_name_profanity_guard on public.cards;
create trigger bf_fusion_name_profanity_guard
  before insert or update on public.cards
  for each row
  when (lower(new.category) = 'fusion' and new.owner_id is not null)
  execute function public.bf_profanity_column_guard('name');

drop trigger if exists bf_custom_card_name_profanity_guard on public.bf_ranked_custom_requests;
create trigger bf_custom_card_name_profanity_guard
  before insert or update on public.bf_ranked_custom_requests
  for each row execute function public.bf_profanity_column_guard('name');

drop trigger if exists bf_custom_card_description_profanity_guard on public.bf_ranked_custom_requests;
create trigger bf_custom_card_description_profanity_guard
  before insert or update on public.bf_ranked_custom_requests
  for each row execute function public.bf_profanity_column_guard('description');

drop trigger if exists bf_trophy_evolution_name_profanity_guard on public.bf_trophy_wars_upgrade_requests;
create trigger bf_trophy_evolution_name_profanity_guard
  before insert or update on public.bf_trophy_wars_upgrade_requests
  for each row execute function public.bf_profanity_column_guard('name');

drop trigger if exists bf_trophy_evolution_prompt_profanity_guard on public.bf_trophy_wars_upgrade_requests;
create trigger bf_trophy_evolution_prompt_profanity_guard
  before insert or update on public.bf_trophy_wars_upgrade_requests
  for each row execute function public.bf_profanity_column_guard('custom_prompt');
