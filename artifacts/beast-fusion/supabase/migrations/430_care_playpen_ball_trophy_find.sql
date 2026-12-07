begin;

create or replace function public.bf_care_playpen_ball_catch(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  session_id uuid;
  requested_id uuid;
  session_row public.bf_care_playpen_sessions;
  companion public.bf_companions;
  stamp timestamptz:=clock_timestamp();
  result_value jsonb;
  xp_gain bigint:=0;
  cooldown_left integer:=0;
  award_trophy_id uuid;
  trophy_name text;
  trophy_image_path text;
  trophy_reward jsonb;
  trophy_rows integer:=0;
begin
  if uid is null then raise exception 'Sign in to play with your pet';end if;
  if coalesce(p_payload->>'session_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or coalesce(p_payload->>'request_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'This ball toss expired. Try again.';
  end if;
  session_id:=(p_payload->>'session_id')::uuid;
  requested_id:=(p_payload->>'request_id')::uuid;

  perform 1 from public.profiles where id=uid for update;
  if not found then raise exception 'Player profile not found';end if;

  select event into result_value
  from public.bf_care_playpen_ball_receipts receipt
  where receipt.user_id=uid and receipt.request_id=requested_id;
  if found then return result_value;end if;

  select * into session_row
  from public.bf_care_playpen_sessions
  where user_id=uid
  for update;
  if not found or session_row.session_id is distinct from session_id or session_row.card_id is null then
    raise exception 'Your Playpen session ended. Reopen the Playpen to continue.';
  end if;
  if session_row.last_heartbeat_at is null or stamp-session_row.last_heartbeat_at>interval '30 seconds' then
    raise exception 'Your Playpen session expired. Reopen the Playpen to continue.';
  end if;
  if not exists (
    select 1
    from public.bf_care_pet_slots slot
    join public.cards owned on owned.id=slot.card_id
    where slot.user_id=uid
      and slot.card_id=session_row.card_id
      and owned.owner_id=uid
      and owned.copies>0
      and owned.category in('Animal','Fusion')
  ) then
    raise exception 'Choose an assigned Care Den pet';
  end if;

  if exists(
    select 1 from public.bf_care_pet_slots slot
    where slot.user_id=uid and slot.card_id=session_row.card_id and slot.exploration is not null
  ) then
    raise exception 'This pet is away exploring and cannot play until it returns';
  end if;

  select * into companion
  from public.bf_companions
  where user_id=uid and card_id=session_row.card_id
  for update;
  if not found then raise exception 'Your assigned pet is unavailable';end if;

  if session_row.last_ball_catch_at>stamp-interval '30 seconds' then
    cooldown_left:=greatest(1,ceil(extract(epoch from(session_row.last_ball_catch_at+interval '30 seconds'-stamp)))::integer);
    result_value:=jsonb_build_object(
      'pet_xp',0,'bonus_awarded',false,'outcome','cooldown',
      'cooldown_seconds',cooldown_left,'trophy_awarded',false,'trophy',null
    );
  else
    update public.bf_care_playpen_sessions
    set last_ball_catch_at=stamp,updated_at=stamp
    where user_id=uid;

    if public.bf_random_int(4)=0 then
      xp_gain:=least(
        5::bigint,
        greatest(0::bigint,public.bf_care_xp_needed(companion.level::integer)::bigint-companion.xp)
      );
      if xp_gain>0 then
        update public.bf_companions
        set xp=xp+xp_gain
        where user_id=uid and card_id=session_row.card_id;
      end if;
    end if;

    if public.bf_random_int(100)<5 then
      -- Use the same account lock as Trophy Machine rolls, then insert only if
      -- this trophy is still unowned. This keeps the find unique across retries
      -- and concurrent Trophy Machine rewards.
      perform pg_advisory_xact_lock(hashtextextended('trophy-buy:' || uid::text, 0));
      select catalog.id,catalog.name,catalog.image_path
        into award_trophy_id,trophy_name,trophy_image_path
      from public.bf_trophy_catalog catalog
      where catalog.active and catalog.is_public
        and not exists(
          select 1 from public.bf_player_trophies owned
          where owned.user_id=uid
            and owned.trophy_id=catalog.id
            and owned.quantity>0
        )
      order by random(),catalog.id
      limit 1;

      if award_trophy_id is not null then
        insert into public.bf_player_trophies(
          user_id,trophy_id,quantity,invaluable_quantity,monochrome_quantity
        ) values(uid,award_trophy_id,1,0,0)
        on conflict(user_id,trophy_id) do nothing;
        get diagnostics trophy_rows=row_count;
        if trophy_rows=1 then
          trophy_reward:=jsonb_build_object(
            'id',award_trophy_id,'name',trophy_name,'image_path',trophy_image_path
          );
        end if;
      end if;
    end if;

    result_value:=jsonb_build_object(
      'pet_xp',xp_gain,'bonus_awarded',xp_gain>0,
      'outcome',case when xp_gain>0 then 'bonus' else 'no_bonus' end,
      'cooldown_seconds',30,
      'trophy_awarded',trophy_reward is not null,'trophy',trophy_reward
    );
  end if;

  delete from public.bf_care_playpen_ball_receipts
  where user_id=uid and created_at<stamp-interval '2 days';
  insert into public.bf_care_playpen_ball_receipts(user_id,request_id,event,created_at)
  values(uid,requested_id,result_value,stamp);
  return result_value;
end
$$;

revoke all on function public.bf_care_playpen_ball_catch(jsonb) from public,anon,authenticated;
grant execute on function public.bf_care_playpen_ball_catch(jsonb) to authenticated;

notify pgrst,'reload schema';
commit;
