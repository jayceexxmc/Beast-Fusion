begin;

create or replace function public.bf_weekly_raffle_prizes()
returns jsonb
language sql
stable
security definer
set search_path=public,pg_temp
as $$
  with prize_list as (
    select item,ordinality
    from jsonb_array_elements(jsonb_build_array(
      jsonb_build_object('key','coins_100000','name','100,000 coins','description','Added directly to the winner’s wallet.'),
      jsonb_build_object('key','coins_10000','name','10,000 coins','description','Added directly to the winner’s wallet.'),
      jsonb_build_object('key','mythic_card','name','Mythic card','description','A random eligible Mythic animal card, added to the winner’s collection.'),
      jsonb_build_object('key','legendary_card','name','Legendary card','description','A random eligible Legendary animal card, added to the winner’s collection.'),
      jsonb_build_object('key','invaluable_trophy','name','Invaluable trophy','description','A random active public trophy in its Invaluable finish.'),
      jsonb_build_object('key','monochrome_trophy','name','Monochrome trophy','description','A random active public trophy in its Monochrome finish.'),
      jsonb_build_object('key','golden_card','name','Golden card','description','A random eligible animal card with the Golden finish.'),
      jsonb_build_object('key','monochrome_card','name','Monochrome card','description','A random eligible animal card with the Monochrome finish.'),
      jsonb_build_object('key','animated_variant','name','Animated variant','description','A random public animated variant. Exclusive variants are not included.'),
      jsonb_build_object('key','blessed_crate','name','Blessed Crate','description','Added to the winner’s sealed crates in Bible Hub.'),
      jsonb_build_object('key','mythic_plus_crate','name','Mythic+ Crate','description','Added to the winner’s unopened crates.')
    )) with ordinality as list(item,ordinality)
  )
  select coalesce(jsonb_agg(
    p.item || jsonb_build_object(
      'available',
      case when p.item->>'key' <> 'animated_variant' then true else exists(
        select 1
        from public.bf_card_variants cv
        where cv.active
          and not cv.exclusive
          and not cv.ranked_prize
          and cv.raid_event_id is null
          and cv.room_raid_template_id is null
          and not public.bf_catalog_retired(cv.parent_identity)
          and (cv.parent_identity like 'animal:%' or exists(
            select 1 from public.cards base where base.discovery_identity=cv.parent_identity
          ))
          and (not coalesce((select art_only from public.bf_catalog_presentation where singleton),false)
            or cv.image_path is not null)
          and (
            lower(coalesce(cv.label,'')) ~ '(^|[^[:alpha:]])animated([^[:alpha:]]|$)'
            or right(lower(coalesce(cv.image_path,'')),4)='.gif'
          )
      ) end
    ) order by p.ordinality
  ),'[]'::jsonb)
  from prize_list p;
$$;

revoke all on function public.bf_weekly_raffle_prizes() from public,anon,authenticated,service_role;

create table public.bf_weekly_raffle_awards (
  id uuid primary key default gen_random_uuid(),
  draw_id uuid not null references public.bf_weekly_raffle_draws(id) on delete cascade,
  week_start date not null,
  award_order smallint not null check (award_order between 1 and 11),
  prize_key text not null check (prize_key = any(array[
    'coins_100000','coins_10000','mythic_card','legendary_card',
    'invaluable_trophy','monochrome_trophy','golden_card','monochrome_card',
    'animated_variant','blessed_crate','mythic_plus_crate'
  ]::text[])),
  prize_name text not null,
  winner_id uuid references public.profiles(id) on delete set null,
  winning_entry_id uuid references public.bf_weekly_raffle_entries(id) on delete set null,
  reward jsonb not null,
  message_id uuid references public.bf_inbox_messages(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  unique (week_start,award_order),
  unique (week_start,prize_key),
  unique (week_start,winner_id)
);

alter table public.bf_weekly_raffle_awards enable row level security;
revoke all on public.bf_weekly_raffle_awards from public,anon,authenticated;

create or replace function public.bf_weekly_raffle_settle()
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
set "TimeZone"='America/New_York'
as $function$
declare
  current_week date:=date_trunc('week',clock_timestamp() at time zone 'America/New_York')::date;
  due record;
  prize jsonb;
  prize_key text;
  prize_name text;
  total bigint;
  remaining_tickets bigint;
  winning_ticket bigint;
  winner_id uuid;
  winning_entry uuid;
  draw_id uuid;
  award_id uuid;
  v_message_id uuid;
  first_winner uuid;
  first_entry uuid;
  award_order integer;
  week_awards integer;
  awards_created integer:=0;
  settled integer:=0;
  has_remaining boolean;
  v_card_rarity text;
  v_is_golden boolean;
  v_is_monochrome boolean;
  card_row public.bf_animal_catalog;
  trophy_row public.bf_trophy_catalog;
  variant_row public.bf_card_variants;
  v_card_id uuid;
  v_coin_amount integer;
  variant_name text;
  reward jsonb;
  message_body text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service only';
  end if;

  -- These awards are not card pulls; preserve the exact finishes selected below.
  perform set_config('bf.golden_roll_suppressed','on',true);

  for due in
    select e.week_start
    from public.bf_weekly_raffle_entries e
    where e.week_start<current_week
      and not exists(select 1 from public.bf_weekly_raffle_draws d where d.week_start=e.week_start)
    group by e.week_start
    order by e.week_start
  loop
    perform pg_advisory_xact_lock(hashtextextended('weekly-raffle-draw:'||due.week_start::text,0));
    if exists(select 1 from public.bf_weekly_raffle_draws d where d.week_start=due.week_start) then
      continue;
    end if;

    select coalesce(sum(e.ticket_count),0)::bigint
      into total
    from public.bf_weekly_raffle_entries e
    where e.week_start=due.week_start;

    insert into public.bf_weekly_raffle_draws(
      week_start,total_tickets,winner_id,winning_entry_id,voucher_id
    ) values(due.week_start,total,null,null,null)
    returning id into draw_id;

    first_winner:=null;
    first_entry:=null;
    week_awards:=0;
    award_order:=0;

    if total>0 then
      for prize in
        select item
        from jsonb_array_elements(public.bf_weekly_raffle_prizes()) as pool(item)
        order by random()
      loop
        prize_key:=prize->>'key';
        prize_name:=prize->>'name';

        -- Public animated variants are currently the only eligible source.
        -- Skip this prize without consuming a player if none are available.
        if not coalesce((prize->>'available')::boolean,false) then
          continue;
        end if;

        select exists(
          select 1 from public.bf_weekly_raffle_entries e
          where e.week_start=due.week_start
            and not exists(
              select 1 from public.bf_weekly_raffle_awards a
              where a.week_start=due.week_start and a.winner_id=e.user_id
            )
        ) into has_remaining;
        if not has_remaining then
          exit;
        end if;

        winner_id:=null;
        winning_entry:=null;
        remaining_tickets:=0;
        with eligible_entries as materialized (
          select e.id,e.user_id,e.ticket_count,e.created_at
          from public.bf_weekly_raffle_entries e
          where e.week_start=due.week_start
            and not exists(
              select 1 from public.bf_weekly_raffle_awards a
              where a.week_start=due.week_start and a.winner_id=e.user_id
            )
            and (
              prize_key not in ('mythic_card','legendary_card','golden_card','monochrome_card')
              or exists(
                select 1
                from public.bf_active_animal_catalog active
                join public.bf_animal_catalog a on a.id=active.id
                where (
                  (prize_key='mythic_card' and a.rarity='mythical')
                  or (prize_key='legendary_card' and a.rarity='legendary')
                  or prize_key in ('golden_card','monochrome_card')
                )
              )
            )
            and (
              prize_key not in ('invaluable_trophy','monochrome_trophy')
              or exists(select 1 from public.bf_trophy_catalog t where t.active and t.is_public)
            )
            and (
              prize_key<>'animated_variant'
              or exists(
                select 1
                from public.bf_card_variants cv
                where cv.active
                  and not cv.exclusive
                  and not cv.ranked_prize
                  and cv.raid_event_id is null
                  and cv.room_raid_template_id is null
                  and not public.bf_catalog_retired(cv.parent_identity)
                  and (cv.parent_identity like 'animal:%' or exists(
                    select 1 from public.cards base where base.discovery_identity=cv.parent_identity
                  ))
                  and (not coalesce((select art_only from public.bf_catalog_presentation where singleton),false)
                    or cv.image_path is not null)
                  and (
                    lower(coalesce(cv.label,'')) ~ '(^|[^[:alpha:]])animated([^[:alpha:]]|$)'
                    or right(lower(coalesce(cv.image_path,'')),4)='.gif'
                  )
                  and not exists(
                    select 1 from public.bf_variant_ownership own
                    where own.user_id=e.user_id and own.variant_id=cv.id
                  )
              )
            )
        ),
        tally as (
          select coalesce(sum(e.ticket_count),0)::bigint as ticket_total
          from eligible_entries e
        ),
        threshold as materialized (
          select floor(random()*t.ticket_total::double precision)::bigint+1 as ticket_number
          from tally t
          where t.ticket_total>0
        ),
        weighted as (
          select e.id,e.user_id,
            sum(e.ticket_count) over(order by e.created_at,e.id) as ticket_end
          from eligible_entries e
        )
        select t.ticket_total,chosen.id,chosen.user_id
          into remaining_tickets,winning_entry,winner_id
        from tally t
        left join lateral (
          select w.id,w.user_id
          from weighted w
          cross join threshold x
          where w.ticket_end>=x.ticket_number
          order by w.ticket_end
          limit 1
        ) chosen on true;

        if remaining_tickets<=0 or winner_id is null or winning_entry is null then
          continue;
        end if;

        perform 1 from public.profiles p where p.id=winner_id for update;
        if not found then
          continue;
        end if;

        reward:='{}'::jsonb;
        message_body:='';
        if prize_key in ('coins_100000','coins_10000') then
          v_coin_amount:=case prize_key when 'coins_100000' then 100000 else 10000 end;
          perform public.bf_credit_coins(
            winner_id,
            'weekly-raffle:'||draw_id::text||':'||prize_key,
            'raffle',
            v_coin_amount,
            jsonb_build_object(
              'draw_id',draw_id,'week_start',due.week_start,'prize_key',prize_key,
              'fixed_coin_reward',true
            )
          );
          reward:=jsonb_build_object('kind','coins','amount',v_coin_amount);
          message_body:=to_char(v_coin_amount,'FM999,999,999')||' coins were added to your wallet.';

        elsif prize_key in ('mythic_card','legendary_card','golden_card','monochrome_card') then
          v_card_rarity:=case prize_key
            when 'mythic_card' then 'mythical'
            when 'legendary_card' then 'legendary'
            else null
          end;
          v_is_golden:=prize_key='golden_card';
          v_is_monochrome:=prize_key='monochrome_card';
          select a.* into card_row
          from public.bf_active_animal_catalog active
          join public.bf_animal_catalog a on a.id=active.id
          where (v_card_rarity is null or a.rarity=v_card_rarity)
            and not exists(
              select 1 from public.cards owned
              where owned.owner_id=winner_id
                and owned.source_catalog_id=a.id
                and owned.is_golden=v_is_golden
                and owned.is_monochrome=v_is_monochrome
                and owned.copies>=99
            )
          order by random()
          limit 1;
          if card_row.id is null then
            continue;
          end if;
          insert into public.cards(
            owner_id,name,element,power,category,rarity,source_catalog_id,
            discovery_identity,species,art_seed,description,copies,is_golden,is_monochrome
          ) values(
            winner_id,card_row.name,card_row.element,card_row.power,'Animal',card_row.rarity,
             card_row.id,'animal:'||card_row.id::text,card_row.species,card_row.art_seed,
             'A weekly raffle reward.',1,v_is_golden,v_is_monochrome
          )
          on conflict(owner_id,source_catalog_id,is_golden,is_monochrome)
            where source_catalog_id is not null
          do update set copies=least(99,public.cards.copies+excluded.copies)
           returning id into v_card_id;
          reward:=jsonb_build_object(
             'kind','card','card_id',v_card_id,'name',card_row.name,'rarity',card_row.rarity,
            'element',card_row.element,
             'finish',case when v_is_golden then 'golden' when v_is_monochrome then 'monochrome' else 'standard' end
          );
          message_body:=case
            when prize_key='mythic_card' then 'You won a Mythic card: '||card_row.name||'. It is in your collection.'
            when prize_key='legendary_card' then 'You won a Legendary card: '||card_row.name||'. It is in your collection.'
            when prize_key='golden_card' then 'You won a Golden card: '||card_row.name||'. It is in your collection.'
            else 'You won a Monochrome card: '||card_row.name||'. It is in your collection.'
          end;

        elsif prize_key in ('invaluable_trophy','monochrome_trophy') then
          select t.* into trophy_row
          from public.bf_trophy_catalog t
          where t.active and t.is_public
          order by random()
          limit 1;
          if trophy_row.id is null then
            continue;
          end if;
          insert into public.bf_player_trophies(
            user_id,trophy_id,quantity,invaluable_quantity,monochrome_quantity
          ) values(
            winner_id,trophy_row.id,1,
            case when prize_key='invaluable_trophy' then 1 else 0 end,
            case when prize_key='monochrome_trophy' then 1 else 0 end
          )
          on conflict(user_id,trophy_id) do update
          set quantity=public.bf_player_trophies.quantity+1,
              invaluable_quantity=public.bf_player_trophies.invaluable_quantity
                +case when prize_key='invaluable_trophy' then 1 else 0 end,
              monochrome_quantity=public.bf_player_trophies.monochrome_quantity
                +case when prize_key='monochrome_trophy' then 1 else 0 end,
              acquired_at=clock_timestamp();
          reward:=jsonb_build_object(
            'kind','trophy','trophy_id',trophy_row.id,'name',trophy_row.name,
            'form',case when prize_key='invaluable_trophy' then 'invaluable' else 'monochrome' end
          );
          message_body:='You won a '||
            case when prize_key='invaluable_trophy' then 'Invaluable' else 'Monochrome' end||
            ' trophy: '||trophy_row.name||'. It is in your trophy collection.';

        elsif prize_key='animated_variant' then
          select cv.* into variant_row
          from public.bf_card_variants cv
          where cv.active
            and not cv.exclusive
            and not cv.ranked_prize
            and cv.raid_event_id is null
            and cv.room_raid_template_id is null
            and not public.bf_catalog_retired(cv.parent_identity)
            and (cv.parent_identity like 'animal:%' or exists(
              select 1 from public.cards base where base.discovery_identity=cv.parent_identity
            ))
            and (not coalesce((select art_only from public.bf_catalog_presentation where singleton),false)
              or cv.image_path is not null)
            and (
              lower(coalesce(cv.label,'')) ~ '(^|[^[:alpha:]])animated([^[:alpha:]]|$)'
              or right(lower(coalesce(cv.image_path,'')),4)='.gif'
            )
            and not exists(
              select 1 from public.bf_variant_ownership own
              where own.user_id=winner_id and own.variant_id=cv.id
            )
          order by random()
          limit 1
          for update skip locked;
          if variant_row.id is null then
            continue;
          end if;
          update public.bf_card_variants
          set founder_id=coalesce(founder_id,winner_id),
              founder_username=coalesce(founder_username,(select username from public.profiles where id=winner_id)),
              discovered_at=coalesce(discovered_at,clock_timestamp())
          where id=variant_row.id;
          perform public.bf_variant_add_copies(winner_id,variant_row.id,1);
          variant_name:=case
            when variant_row.parent_identity is null then variant_row.label
            else coalesce(public.bf_variant_parent(variant_row.parent_identity),'Card')||' · '||variant_row.label
          end;
          reward:=jsonb_build_object(
            'kind','variant','variant_id',variant_row.id,'name',variant_name,'animated',true
          );
          message_body:='You won an animated variant: '||variant_name||'. It has been added to your collection.';

        elsif prize_key='blessed_crate' then
          insert into public.bf_bible_progress(user_id,sealed_crates)
          values(winner_id,1)
          on conflict(user_id) do update
            set sealed_crates=public.bf_bible_progress.sealed_crates+1;
          reward:=jsonb_build_object('kind','blessed_crate','quantity',1);
          message_body:='A Blessed Crate was added to your sealed crates in Bible Hub.';

        elsif prize_key='mythic_plus_crate' then
          insert into public.bf_crate_inventory(user_id,crate_key,quantity)
          values(winner_id,'mythic_plus',1)
          on conflict(user_id,crate_key) do update
            set quantity=public.bf_crate_inventory.quantity+excluded.quantity,
                updated_at=clock_timestamp();
          reward:=jsonb_build_object('kind','crate','crate_key','mythic_plus','quantity',1);
          message_body:='A Mythic+ Crate was added to your unopened crates.';
        end if;

        if reward='{}'::jsonb then
          continue;
        end if;

        award_order:=award_order+1;
        insert into public.bf_weekly_raffle_awards(
          draw_id,week_start,award_order,prize_key,prize_name,
          winner_id,winning_entry_id,reward
        ) values(
          draw_id,due.week_start,award_order,prize_key,prize_name,
          winner_id,winning_entry,reward
        ) returning id into award_id;

        insert into public.bf_inbox_messages(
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
        ) returning id into v_message_id;
        insert into public.bf_inbox_recipients(user_id,message_id)
        values(winner_id,v_message_id);
        update public.bf_weekly_raffle_awards
        set message_id=v_message_id
        where id=award_id;

        if week_awards=0 then
          first_winner:=winner_id;
          first_entry:=winning_entry;
        end if;
        week_awards:=week_awards+1;
        awards_created:=awards_created+1;
      end loop;
    end if;

    update public.bf_weekly_raffle_draws
    set winner_id=first_winner,winning_entry_id=first_entry
    where id=draw_id;
    settled:=settled+1;
  end loop;

  return jsonb_build_object('settled_weeks',settled,'awards_created',awards_created);
end
$function$;

revoke all on function public.bf_weekly_raffle_settle() from public,anon,authenticated;
grant execute on function public.bf_weekly_raffle_settle() to service_role;

do $patch_state$
declare
  definition text;
  old_return text;
  new_return text;
begin
  definition:=pg_get_functiondef('public.bf_weekly_raffle_state()'::regprocedure);
  old_return:=$old$
  return jsonb_build_object(
    'server_time',sampled_at,
    'week_start',current_week,
    'week_end',current_week+7,'week_end_at',public.bf_game_midnight(current_week+7),
    'my_tickets',(select coalesce(sum(e.ticket_count),0)::bigint
      from public.bf_weekly_raffle_entries e
      where e.week_start=current_week and e.user_id=uid),
    'total_tickets',public_total,
    'public_total_updated_at',public_refreshed_at,
    'coin_purchase_enabled',true,
    'coin_ticket_price',10,
    'coin_ticket_max_batch',10000,
    'daily_claimed',exists(
      select 1 from public.bf_weekly_raffle_entries e
      where e.user_id=uid and e.week_start=current_week and e.source='daily' and e.claim_day=today_utc
    ),
    'last_draw',(select jsonb_build_object(
      'week_start',d.week_start,'drawn_at',d.drawn_at,'total_tickets',d.total_tickets,
      'winner_username',p.username,'has_winner',(d.winner_id is not null)
    ) from public.bf_weekly_raffle_draws d
      left join public.profiles p on p.id=d.winner_id
      order by d.week_start desc limit 1)
  );
$old$;
  new_return:=$new$
  return jsonb_build_object(
    'server_time',sampled_at,
    'week_start',current_week,
    'week_end',current_week+7,'week_end_at',public.bf_game_midnight(current_week+7),
    'my_tickets',(select coalesce(sum(e.ticket_count),0)::bigint
      from public.bf_weekly_raffle_entries e
      where e.week_start=current_week and e.user_id=uid),
    'total_tickets',public_total,
    'public_total_updated_at',public_refreshed_at,
    'coin_purchase_enabled',true,
    'coin_ticket_price',10,
    'coin_ticket_max_batch',10000,
    'daily_claimed',exists(
      select 1 from public.bf_weekly_raffle_entries e
      where e.user_id=uid and e.week_start=current_week and e.source='daily' and e.claim_day=today_utc
    ),
    'prizes',public.bf_weekly_raffle_prizes(),
    'last_draw',(select jsonb_build_object(
      'week_start',d.week_start,'drawn_at',d.drawn_at,'total_tickets',d.total_tickets,
      'winner_username',p.username,'has_winner',(d.winner_id is not null),
      'awards',coalesce((
        select jsonb_agg(jsonb_build_object(
          'prize_key',a.prize_key,
          'prize_name',a.prize_name,
          'winner_username',winner.username,
          'reward',a.reward
        ) order by a.award_order)
        from public.bf_weekly_raffle_awards a
        left join public.profiles winner on winner.id=a.winner_id
        where a.draw_id=d.id
      ),'[]'::jsonb)
    ) from public.bf_weekly_raffle_draws d
      left join public.profiles p on p.id=d.winner_id
      order by d.week_start desc limit 1)
  );
$new$;
  if position(old_return in definition)=0 then
    raise exception 'Weekly raffle state response changed; prize results were not installed';
  end if;
  execute replace(definition,old_return,new_return);
end
$patch_state$;

notify pgrst,'reload schema';
commit;
