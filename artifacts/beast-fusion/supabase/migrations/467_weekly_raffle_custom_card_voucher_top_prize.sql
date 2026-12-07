begin;
set local lock_timeout='5s';

alter table public.bf_weekly_raffle_awards
  drop constraint if exists bf_weekly_raffle_awards_award_order_check,
  drop constraint if exists bf_weekly_raffle_awards_prize_key_check;
alter table public.bf_weekly_raffle_awards
  add constraint bf_weekly_raffle_awards_award_order_check
    check (award_order >= 1 and award_order <= 12),
  add constraint bf_weekly_raffle_awards_prize_key_check
    check (prize_key = any(array[
      'custom_card_voucher','coins_100000','coins_10000','mythic_card','legendary_card',
      'invaluable_trophy','monochrome_trophy','golden_card','monochrome_card',
      'animated_variant','blessed_crate','mythic_plus_crate'
    ]::text[]));

do $patch_prize_list$
declare
  definition text := pg_get_functiondef('public.bf_weekly_raffle_prizes()'::regprocedure);
  existing_first text := $old$jsonb_build_object('key','coins_100000','name','100,000 coins','description','Added directly to the winner’s wallet.'),$old$;
  voucher_first text := $new$jsonb_build_object('key','custom_card_voucher','name','Custom-card voucher','description','An admin-reviewed voucher to propose one custom card.'),$new$
    || chr(10) || '      ' || existing_first;
begin
  if position($key$'custom_card_voucher'$key$ in definition)=0 then
    if position(existing_first in definition)=0 then
      raise exception 'Weekly raffle prize list changed; refusing to add the voucher to an unexpected definition';
    end if;
    definition:=replace(definition,existing_first,voucher_first);
    execute definition;
  end if;
end;
$patch_prize_list$;

do $patch_settlement$
declare
  definition text := pg_get_functiondef('public.bf_weekly_raffle_settle()'::regprocedure);
  old_declaration text := $old$v_card_id uuid;
  v_coin_amount integer;$old$;
  new_declaration text := $new$v_card_id uuid;
  v_voucher_id uuid;
  v_coin_amount integer;$new$;
  old_prize_order text := $old$select item
        from jsonb_array_elements(public.bf_weekly_raffle_prizes()) as pool(item)
        order by random()$old$;
  new_prize_order text := $new$select item
        from jsonb_array_elements(public.bf_weekly_raffle_prizes()) with ordinality as pool(item, prize_order)
        order by prize_order$new$;
  voucher_branch text := $branch$        elsif prize_key='custom_card_voucher' then
          insert into public.bf_ranked_custom_requests(user_id,month,source)
          values(winner_id,null,'raffle')
          returning id into v_voucher_id;
          update public.bf_weekly_raffle_draws
          set voucher_id=v_voucher_id
          where id=draw_id;
          reward:=jsonb_build_object('kind','custom_voucher','voucher_id',v_voucher_id);
          message_body:='A custom-card voucher was added to your account. Open Ranked to propose your card; an admin will review it.';

        elsif prize_key in ('mythic_card','legendary_card','golden_card','monochrome_card') then$branch$;
  old_card_branch text := $old$        elsif prize_key in ('mythic_card','legendary_card','golden_card','monochrome_card') then$old$;
  old_message_insert text := $old$insert into public.bf_inbox_messages(
          sender_name,request_id,audience,target_id,title,body,gifts,request_payload
        ) values(
          'Beast Fusion',award_id,'player',winner_id,'You won the weekly raffle!',
          message_body,'[]'::jsonb,
          jsonb_build_object(
            'weekly_raffle_win',draw_id,
            'raffle_award_id',award_id,
            'prize_key',prize_key,
            'prize_name',prize_name,
            'reward',reward
          )
        ) returning id into v_message_id;$old$;
  new_message_insert text := $new$insert into public.bf_inbox_messages(
          sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path
        ) values(
          'Beast Fusion',award_id,'player',winner_id,'You won the weekly raffle!',
          message_body,'[]'::jsonb,
          jsonb_build_object(
            'weekly_raffle_win',draw_id,
            'raffle_award_id',award_id,
            'prize_key',prize_key,
            'prize_name',prize_name,
            'reward',reward
          ),
          case when prize_key='custom_card_voucher' then '/ranked#custom-card' else null end
        ) returning id into v_message_id;$new$;
begin
  if position('prize_key=''custom_card_voucher''' in definition)=0 then
    if position(old_declaration in definition)=0 then
      raise exception 'Weekly raffle settlement variables changed; refusing to patch voucher handling';
    end if;
    definition:=replace(definition,old_declaration,new_declaration);
    if position(old_prize_order in definition)=0 then
      raise exception 'Weekly raffle prize iteration changed; refusing to alter prize priority';
    end if;
    definition:=replace(definition,old_prize_order,new_prize_order);
    if position(old_card_branch in definition)=0 then
      raise exception 'Weekly raffle reward branches changed; refusing to add voucher award';
    end if;
    definition:=replace(definition,old_card_branch,voucher_branch);
    if position(old_message_insert in definition)=0 then
      raise exception 'Weekly raffle Inbox creation changed; refusing to omit the voucher shortcut';
    end if;
    definition:=replace(definition,old_message_insert,new_message_insert);
    execute definition;
  end if;
end;
$patch_settlement$;

notify pgrst,'reload schema';
commit;
