drop table if exists public.care_xp_rebase_fixture;
create table public.care_xp_rebase_fixture(
  user_id uuid not null,
  card_id uuid not null,
  old_level bigint not null,
  old_xp bigint not null,
  total_xp numeric not null,
  notice_id uuid not null
);

do $fixture$
declare u uuid:=gen_random_uuid();c uuid;notice uuid;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(u,'care-xp-rebase-'||u||'@example.test',jsonb_build_object('username','CareRebaseQA'));
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.initialize_profile();
  select id into c from public.cards where owner_id=u and category='Animal' order by id limit 1;
  if c is null then raise exception 'Care XP rebase fixture needs a starter Animal card'; end if;
  perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));
  update public.bf_companions
  set level=5,xp=700,last_tick=clock_timestamp()
  where user_id=u and card_id=c;
  select message_id into notice from public.bf_care_level_notifications
  where user_id=u and card_id=c and level=5;
  if notice is null then raise exception 'Care XP rebase fixture did not create its original Inbox notice'; end if;
  insert into public.care_xp_rebase_fixture(user_id,card_id,old_level,old_xp,total_xp,notice_id)
  values(u,c,5,700,1620,notice);
end
$fixture$;
