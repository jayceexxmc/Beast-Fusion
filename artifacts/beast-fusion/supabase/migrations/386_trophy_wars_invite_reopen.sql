begin;

create or replace function public.bf_trophy_wars_join(p_match_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  match_row public.bf_trophy_wars_matches;
  state_value jsonb;
begin
  if uid is null then raise exception 'Sign in to join Trophy Wars'; end if;
  if p_match_id is null then raise exception 'This Trophy Wars invitation is invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended('trophy-wars:'||uid::text,0));
  select * into match_row from public.bf_trophy_wars_matches where id=p_match_id for update;
  if match_row.id is null then raise exception 'This Trophy Wars invitation is no longer available'; end if;
  if match_row.co_op_user_id=uid then
    return jsonb_build_object('id',match_row.id,'status',match_row.status,
      'state',match_row.state,
      'payout',case when match_row.payout ? 'players'
        then match_row.payout->'players'->uid::text else match_row.payout end,
      'already_applied',true);
  end if;
  if match_row.status<>'active'
    or match_row.co_op_status<>'waiting'
    or match_row.co_op_invited_user_id is distinct from uid then
    raise exception 'This Trophy Wars invitation is no longer available';
  end if;
  if match_row.created_at<clock_timestamp()-interval '30 minutes' then
    raise exception 'This Trophy Wars invitation expired';
  end if;
  if exists(select 1 from public.bf_trophy_wars_matches
      where status='active' and (user_id=uid or co_op_user_id=uid)) then
    raise exception 'Finish or leave your active Trophy Wars match first';
  end if;
  state_value:=match_row.state||jsonb_build_object(
    'co_op_status','playing',
    'co_op_user_id',uid,
    'co_op_moves',jsonb_build_object(match_row.user_id::text,0,uid::text,0),
    'player_stats',jsonb_build_object(
      match_row.user_id::text,jsonb_build_object('knockouts',0,'base_hits',0),
      uid::text,jsonb_build_object('knockouts',0,'base_hits',0)
    ),
    'turn_expires_at',clock_timestamp()+interval '10 seconds',
    'last_event',jsonb_build_object('kind','co_op_joined','message','Your teammate joined. You each control three trophies.')
  );
  update public.bf_trophy_wars_matches
    set co_op_user_id=uid,co_op_status='playing',state=state_value,updated_at=clock_timestamp()
    where id=p_match_id returning * into match_row;
  insert into public.bf_trophy_wars_gems(user_id,balance) values(uid,0) on conflict do nothing;
  return jsonb_build_object('id',match_row.id,'status',match_row.status,
    'state',match_row.state,'payout',match_row.payout,'already_applied',false);
end
$$;

notify pgrst,'reload schema';
commit;
