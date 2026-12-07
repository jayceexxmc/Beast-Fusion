begin;

-- Record only the two purchase acknowledgements and their server timestamps.
-- No birth year or other eligibility details are collected.
create table public.bf_store_purchase_acknowledgements (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  purchase_terms_accepted_at timestamptz,
  age_eligibility_accepted_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check (purchase_terms_accepted_at is not null or age_eligibility_accepted_at is not null)
);

alter table public.bf_store_purchase_acknowledgements enable row level security;
revoke all on public.bf_store_purchase_acknowledgements from public, anon, authenticated;

create function public.bf_store_purchase_acknowledgements(p_acceptance text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  accepted public.bf_store_purchase_acknowledgements;
begin
  if uid is null then
    raise exception 'Sign in to use the store';
  end if;
  if p_acceptance is not null and p_acceptance not in ('purchase_terms', 'age_eligibility') then
    raise exception 'Choose a valid purchase acknowledgement';
  end if;

  if p_acceptance is not null then
    insert into public.bf_store_purchase_acknowledgements as current_ack (
      user_id, purchase_terms_accepted_at, age_eligibility_accepted_at
    )
    values (
      uid,
      case when p_acceptance = 'purchase_terms' then clock_timestamp() end,
      case when p_acceptance = 'age_eligibility' then clock_timestamp() end
    )
    on conflict (user_id) do update set
      purchase_terms_accepted_at = coalesce(
        current_ack.purchase_terms_accepted_at,
        excluded.purchase_terms_accepted_at
      ),
      age_eligibility_accepted_at = coalesce(
        current_ack.age_eligibility_accepted_at,
        excluded.age_eligibility_accepted_at
      ),
      updated_at = clock_timestamp();
  end if;

  select * into accepted
  from public.bf_store_purchase_acknowledgements
  where user_id = uid;

  return jsonb_build_object(
    'purchase_terms', accepted.purchase_terms_accepted_at is not null,
    'age_eligibility', accepted.age_eligibility_accepted_at is not null
  );
end
$function$;

revoke all on function public.bf_store_purchase_acknowledgements(text) from public, anon, authenticated;
grant execute on function public.bf_store_purchase_acknowledgements(text) to authenticated;

commit;
