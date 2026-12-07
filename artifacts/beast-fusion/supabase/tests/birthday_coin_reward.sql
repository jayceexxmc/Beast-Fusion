begin;

insert into auth.users(id,email,raw_user_meta_data)
values('29500000-0000-0000-0000-000000000001','birthday-coins@game.test','{"username":"BirthdayCoinsQA"}')
on conflict(id) do nothing;

do $$
declare
  uid uuid:='29500000-0000-0000-0000-000000000001';
  today date:=(clock_timestamp() at time zone 'America/New_York')::date;
  message_id uuid;
  before_coins bigint;
  result jsonb;
begin
  select coalesce((select balance from public.bf_wallets where user_id=uid),0)
  into before_coins;

  perform set_config('request.jwt.claim.sub',uid::text,true);
  perform public.bf_profile_birthday_set(extract(month from today)::integer,extract(day from today)::integer);
  perform public.bf_birthday_rewards_deliver();

  select d.message_id into message_id
  from public.bf_birthday_reward_deliveries d
  where d.user_id=uid and d.reward_year=extract(year from today)::integer;
  assert message_id is not null;
  assert exists(
    select 1 from public.bf_inbox_messages m
    where m.id=message_id
      and m.gifts @> '[{"kind":"coins","quantity":10000,"name":"10,000 Coins"}]'::jsonb
  );

  result:=public.bf_inbox_claim(message_id);
  assert jsonb_array_length(result->'gifts')=4;
  assert (select balance=before_coins+10000 from public.bf_wallets where user_id=uid);
  assert (public.bf_birthday_rewards_deliver()->>'sent')::integer=0;
  raise notice 'PASS: the annual birthday Inbox package grants 10,000 coins with its exclusive cosmetics, exactly once.';
end $$;

rollback;
