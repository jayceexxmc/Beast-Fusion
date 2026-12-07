begin;

insert into auth.users(id,email,raw_user_meta_data)
values('29400000-0000-0000-0000-000000000001','birthday-reward@game.test','{"username":"BirthdayRewardQA"}')
on conflict(id) do nothing;

do $$
declare
  uid uuid:='29400000-0000-0000-0000-000000000001';
  today date:=(clock_timestamp() at time zone 'America/New_York')::date;
  state jsonb;
  sent jsonb;
  reward_message uuid;
  result jsonb;
begin
  perform set_config('request.jwt.claim.sub',uid::text,true);

  state:=public.bf_profile_birthday_set(2,29);
  assert state->>'birthday_month'='2' and state->>'birthday_day'='29';
  state:=public.bf_profile_birthday_set(extract(month from today)::integer,extract(day from today)::integer);
  assert state->>'reward_sent_this_year'='false';

  sent:=public.bf_birthday_rewards_deliver();
  assert (sent->>'sent')::integer>=1;
  select message_id into reward_message
  from public.bf_birthday_reward_deliveries
  where user_id=uid and reward_year=extract(year from today)::integer;
  assert reward_message is not null;
  assert (select count(*)=3 from public.bf_inbox_messages m
    cross join lateral jsonb_array_elements(m.gifts) gifts(value)
    where m.id=reward_message and gifts.value->>'kind' in('avatar_cosmetic','cosmetic'));
  assert (select count(*)=1 from public.bf_inbox_recipients
    where user_id=uid and message_id=reward_message);

  result:=public.bf_inbox_claim(reward_message);
  assert jsonb_array_length(result->'gifts')=3;
  assert (select count(*)=1 from public.bf_avatar_cosmetics
    where user_id=uid and cosmetic_type='hat' and cosmetic_key='birthday-party-hat' and source='birthday');
  assert (select count(*)=1 from public.bf_cosmetic_items
    where user_id=uid and key='birthday-cake-sticker');
  assert (select count(*)=1 from public.bf_cosmetic_items
    where user_id=uid and key='birthday-confetti-border');
  assert (public.bf_birthday_rewards_deliver()->>'sent')::integer=0;
  assert (public.bf_profile_birthday_state()->>'reward_sent_this_year')::boolean;
  assert (select exclusive from public.bf_cosmetic_catalog where key='birthday-cake-sticker');
  assert (select exclusive from public.bf_cosmetic_catalog where key='birthday-confetti-border');
  assert (select is_exclusive from public.bf_avatar_cosmetic_catalog
    where cosmetic_type='hat' and cosmetic_key='birthday-party-hat');
  raise notice 'PASS: private month/day settings deliver one annual Inbox gift with the exclusive hat, cake sticker, and animated confetti border.';
end $$;

rollback;
