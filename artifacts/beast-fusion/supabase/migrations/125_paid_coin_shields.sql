BEGIN;

-- A Coin Shield is a one-use protection from a minigame coin loss.
CREATE TABLE IF NOT EXISTS public.bf_coin_shields (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  balance integer NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS public.bf_coin_shield_ledger (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_key text NOT NULL CHECK (length(event_key) BETWEEN 1 AND 240),
  source text NOT NULL CHECK (length(source) BETWEEN 1 AND 64),
  delta integer NOT NULL CHECK (delta BETWEEN -1 AND 1000),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (user_id, event_key)
);
ALTER TABLE public.bf_coin_shields ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS bf_coin_shields_read_own ON public.bf_coin_shields;
CREATE POLICY bf_coin_shields_read_own ON public.bf_coin_shields
  FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.bf_coin_shields FROM anon, authenticated;
GRANT SELECT ON public.bf_coin_shields TO authenticated;
REVOKE ALL ON public.bf_coin_shield_ledger FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.bf_coin_shield_record(
  p_user uuid, p_event_key text, p_source text, p_delta integer, p_details jsonb DEFAULT '{}'::jsonb
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE inserted boolean; prior_delta integer;
BEGIN
  IF p_user IS NULL OR p_event_key IS NULL OR p_source IS NULL OR p_delta NOT BETWEEN -1 AND 1000 THEN
    RAISE EXCEPTION 'Invalid Coin Shield ledger event';
  END IF;
  IF auth.uid() IS NOT NULL AND auth.uid() <> p_user AND auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Coin Shield account mismatch';
  END IF;
  INSERT INTO public.bf_coin_shield_ledger(user_id,event_key,source,delta,details)
    VALUES(p_user,p_event_key,p_source,p_delta,coalesce(p_details,'{}'::jsonb))
    ON CONFLICT(user_id,event_key) DO NOTHING;
  inserted := FOUND;
  IF NOT inserted THEN
    SELECT delta INTO prior_delta FROM public.bf_coin_shield_ledger
      WHERE user_id=p_user AND event_key=p_event_key;
    IF prior_delta IS DISTINCT FROM p_delta THEN RAISE EXCEPTION 'Coin Shield event key reused'; END IF;
    RETURN prior_delta > 0;
  END IF;
  IF p_delta > 0 THEN
    INSERT INTO public.bf_coin_shields(user_id,balance,updated_at)
      VALUES(p_user,p_delta,clock_timestamp())
      ON CONFLICT(user_id) DO UPDATE
        SET balance=public.bf_coin_shields.balance+EXCLUDED.balance,updated_at=clock_timestamp();
  ELSIF p_delta < 0 THEN
    UPDATE public.bf_coin_shields SET balance=balance+p_delta,updated_at=clock_timestamp()
      WHERE user_id=p_user AND balance >= -p_delta;
    IF NOT FOUND THEN RAISE EXCEPTION 'Coin Shield balance changed'; END IF;
  END IF;
  RETURN p_delta > 0;
END
$function$;

CREATE OR REPLACE FUNCTION public.bf_coin_shield_roll(
  p_user uuid, p_source text, p_event_key text, p_details jsonb DEFAULT '{}'::jsonb
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE prior_delta integer; won boolean;
BEGIN
  SELECT delta INTO prior_delta FROM public.bf_coin_shield_ledger
    WHERE user_id=p_user AND event_key=p_event_key;
  IF FOUND THEN RETURN prior_delta > 0; END IF;
  won := public.bf_random_int(100) < 5;
  PERFORM public.bf_coin_shield_record(p_user,p_event_key,p_source,CASE WHEN won THEN 1 ELSE 0 END,
    coalesce(p_details,'{}'::jsonb)||jsonb_build_object('chance_percent',5));
  RETURN won;
END
$function$;

CREATE OR REPLACE FUNCTION public.bf_coin_shield_consume(
  p_user uuid, p_event_key text, p_details jsonb DEFAULT '{}'::jsonb
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE current_balance integer; prior_delta integer;
BEGIN
  SELECT delta INTO prior_delta FROM public.bf_coin_shield_ledger
    WHERE user_id=p_user AND event_key=p_event_key;
  IF FOUND THEN RETURN prior_delta = -1; END IF;
  SELECT balance INTO current_balance FROM public.bf_coin_shields WHERE user_id=p_user FOR UPDATE;
  IF coalesce(current_balance,0) < 1 THEN RETURN false; END IF;
  PERFORM public.bf_coin_shield_record(p_user,p_event_key,'minigame',-1,
    coalesce(p_details,'{}'::jsonb));
  RETURN true;
END
$function$;
REVOKE ALL ON FUNCTION public.bf_coin_shield_record(uuid,text,text,integer,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bf_coin_shield_roll(uuid,text,text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bf_coin_shield_consume(uuid,text,jsonb) FROM PUBLIC, anon, authenticated;

-- Discounts are calculated from the server-verified product quantity. Existing orders
-- keep their original price validation because their eligibility timestamp is NULL.
ALTER TABLE public.bf_store_orders
  ADD COLUMN IF NOT EXISTS buyer_eligibility_confirmed_at timestamptz;
ALTER TABLE public.bf_store_orders DROP CONSTRAINT IF EXISTS bf_store_orders_check;
ALTER TABLE public.bf_store_orders DROP CONSTRAINT IF EXISTS bf_store_orders_check1;
ALTER TABLE public.bf_store_orders DROP CONSTRAINT IF EXISTS bf_store_orders_sku_check;
ALTER TABLE public.bf_store_orders ADD CONSTRAINT bf_store_orders_sku_check CHECK (sku = ANY (ARRAY[
  'coins-20000','custom-voucher','fusion-cells-5','fusion-cells-20','fusion-cells-50',
  'coin-shield-1','coin-shield-3','coin-shield-10'
]));
ALTER TABLE public.bf_store_orders ADD CONSTRAINT bf_store_orders_check1 CHECK (
  CASE WHEN sku IN ('coin-shield-1','coin-shield-3','coin-shield-10') THEN quantity = 1
       ELSE quantity BETWEEN 1 AND 10 END
);
ALTER TABLE public.bf_store_orders ADD CONSTRAINT bf_store_orders_check CHECK (
  buyer_eligibility_confirmed_at IS NULL OR price_cents =
    CASE sku
      WHEN 'coins-20000' THEN round(500::numeric*quantity*(100-least(25,5*(quantity-1)))/100)::integer
      WHEN 'custom-voucher' THEN round(500::numeric*quantity*(100-least(25,5*(quantity-1)))/100)::integer
      WHEN 'fusion-cells-5' THEN round(100::numeric*quantity*(100-least(25,5*(quantity-1)))/100)::integer
      WHEN 'fusion-cells-20' THEN round(300::numeric*quantity*(100-least(25,5*(quantity-1)))/100)::integer
      WHEN 'fusion-cells-50' THEN round(500::numeric*quantity*(100-least(25,5*(quantity-1)))/100)::integer
      WHEN 'coin-shield-1' THEN 100
      WHEN 'coin-shield-3' THEN 200
      WHEN 'coin-shield-10' THEN 500
    END
);

-- One bulk voucher order may deliver several separately redeemable vouchers.
ALTER TABLE public.bf_ranked_custom_requests
  ADD COLUMN IF NOT EXISTS order_item_index integer NOT NULL DEFAULT 1;
ALTER TABLE public.bf_ranked_custom_requests DROP CONSTRAINT IF EXISTS bf_ranked_custom_requests_order_id_key;
ALTER TABLE public.bf_ranked_custom_requests
  ADD CONSTRAINT bf_ranked_custom_requests_order_item_index_check CHECK (order_item_index > 0);
CREATE UNIQUE INDEX IF NOT EXISTS bf_ranked_custom_requests_order_item_key
  ON public.bf_ranked_custom_requests(order_id,order_item_index) WHERE order_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.bf_store_server(p_action text, p_data jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  o public.bf_store_orders; inserted boolean; v uuid; voucher_ids uuid[]; i integer;
  amount integer; receipt text; bal bigint; q integer; expected integer; base_price integer; shield_count integer;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service only'; END IF;
  IF p_action='create' THEN
    q := (p_data->>'quantity')::integer;
    IF coalesce((p_data->>'buyer_eligibility_confirmed')::boolean,false) IS NOT TRUE THEN
      RAISE EXCEPTION 'Buyer age and country eligibility confirmation is required';
    END IF;
    CASE p_data->>'sku'
      WHEN 'coins-20000' THEN base_price:=500;
      WHEN 'custom-voucher' THEN base_price:=500;
      WHEN 'fusion-cells-5' THEN base_price:=100;
      WHEN 'fusion-cells-20' THEN base_price:=300;
      WHEN 'fusion-cells-50' THEN base_price:=500;
      WHEN 'coin-shield-1' THEN base_price:=100;
      WHEN 'coin-shield-3' THEN base_price:=200;
      WHEN 'coin-shield-10' THEN base_price:=500;
      ELSE RAISE EXCEPTION 'Unknown store item';
    END CASE;
    IF q < 1 OR q > 10 THEN RAISE EXCEPTION 'Invalid item quantity'; END IF;
    IF p_data->>'sku' IN ('coin-shield-1','coin-shield-3','coin-shield-10') THEN
      IF q<>1 THEN RAISE EXCEPTION 'Choose one fixed Coin Shield pack'; END IF;
      expected:=base_price;
    ELSE
      expected:=round(base_price::numeric*q*(100-least(25,5*(q-1)))/100)::integer;
    END IF;
    IF (p_data->>'price_cents')::integer IS DISTINCT FROM expected THEN
      RAISE EXCEPTION 'Store price does not match the server offer';
    END IF;
    INSERT INTO public.bf_store_orders(user_id,request_id,sku,quantity,price_cents,plan_id,buyer_eligibility_confirmed_at)
    VALUES((p_data->>'user_id')::uuid,(p_data->>'request_id')::uuid,p_data->>'sku',q,
      expected,p_data->>'plan_id',clock_timestamp())
    ON CONFLICT(user_id,request_id) DO NOTHING RETURNING * INTO o;
    inserted:=FOUND;
    IF NOT inserted THEN
      SELECT * INTO o FROM public.bf_store_orders WHERE user_id=(p_data->>'user_id')::uuid
        AND request_id=(p_data->>'request_id')::uuid;
      IF o.sku IS DISTINCT FROM p_data->>'sku' OR o.quantity<>q OR o.price_cents<>expected
        OR o.plan_id IS DISTINCT FROM p_data->>'plan_id' THEN
        RAISE EXCEPTION 'Request ID belongs to another purchase';
      END IF;
    END IF;
    RETURN to_jsonb(o)||jsonb_build_object('claimed',inserted);
  ELSIF p_action='pending' THEN
    RETURN coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM
      (SELECT * FROM public.bf_store_orders WHERE status='pending'
       ORDER BY coalesce(checked_at,created_at) LIMIT 25)x),'[]'::jsonb);
  ELSIF p_action='find_checkout' THEN
    SELECT * INTO o FROM public.bf_store_orders WHERE checkout_id=p_data->>'checkout_id';
    RETURN to_jsonb(o);
  END IF;
  SELECT * INTO o FROM public.bf_store_orders WHERE id=(p_data->>'id')::uuid FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'Purchase not found'; END IF;
  IF p_action='get' THEN RETURN to_jsonb(o); END IF;
  IF p_action='touch' THEN UPDATE public.bf_store_orders SET checked_at=now() WHERE id=o.id; RETURN '{}'; END IF;
  IF p_action='attach' THEN
    IF o.status<>'creating' THEN RAISE EXCEPTION 'Checkout is already attached'; END IF;
    UPDATE public.bf_store_orders SET checkout_id=p_data->>'checkout_id',
      checkout_url=p_data->>'checkout_url',status='pending' WHERE id=o.id RETURNING * INTO o;
    RETURN to_jsonb(o);
  ELSIF p_action='error' THEN
    UPDATE public.bf_store_orders SET status='error' WHERE id=o.id AND status='creating'; RETURN '{}';
  ELSIF p_action='fulfill' THEN
    IF o.status='fulfilled' THEN RETURN o.result||jsonb_build_object('already_applied',true); END IF;
    IF o.status<>'pending' OR o.checkout_id IS DISTINCT FROM p_data->>'checkout_id' THEN RAISE EXCEPTION 'Wrong checkout'; END IF;
    receipt:=p_data->>'payment_id';
    IF receipt IS NULL OR receipt NOT LIKE 'pay_%' THEN RAISE EXCEPTION 'Invalid payment'; END IF;
    INSERT INTO public.bf_store_receipts(payment_id,order_id,buyer_id)
      VALUES(receipt,o.id,p_data->>'buyer_id');
    IF o.sku='coins-20000' THEN
      amount:=20000*o.quantity;
      PERFORM pg_advisory_xact_lock(hashtextextended('economy:'||o.user_id,0));
      INSERT INTO public.bf_wallets(user_id) VALUES(o.user_id) ON CONFLICT DO NOTHING;
      UPDATE public.bf_wallets SET balance=balance+amount,updated_at=now()
        WHERE user_id=o.user_id RETURNING balance INTO bal;
      INSERT INTO public.bf_coin_events(user_id,event_key,kind,amount,details)
        VALUES(o.user_id,'whop:'||receipt,'paid_store',amount,jsonb_build_object('order_id',o.id));
      o.result:=jsonb_build_object('coins',amount,'balance',bal);
    ELSIF o.sku='custom-voucher' THEN
      voucher_ids:='{}'::uuid[];
      FOR i IN 1..o.quantity LOOP
        INSERT INTO public.bf_ranked_custom_requests(user_id,month,source,order_id,order_item_index)
          VALUES(o.user_id,NULL,'paid',o.id,i) RETURNING id INTO v;
        voucher_ids:=array_append(voucher_ids,v);
      END LOOP;
      o.result:=CASE WHEN o.quantity=1 THEN jsonb_build_object('voucher_id',voucher_ids[1])
        ELSE jsonb_build_object('voucher_ids',to_jsonb(voucher_ids)) END;
    ELSIF o.sku LIKE 'coin-shield-%' THEN
      shield_count:=CASE o.sku WHEN 'coin-shield-1' THEN 1 WHEN 'coin-shield-3' THEN 3 ELSE 10 END;
      PERFORM public.bf_coin_shield_record(o.user_id,'store:'||receipt,'paid_store',shield_count,
        jsonb_build_object('order_id',o.id,'payment_id',receipt));
      SELECT balance INTO amount FROM public.bf_coin_shields WHERE user_id=o.user_id;
      o.result:=jsonb_build_object('coin_shields',shield_count,'balance',amount);
    ELSE
      amount:=CASE o.sku WHEN 'fusion-cells-5' THEN 5 WHEN 'fusion-cells-20' THEN 20 ELSE 50 END*o.quantity;
      INSERT INTO public.bf_care_wallets(user_id) VALUES(o.user_id) ON CONFLICT DO NOTHING;
      UPDATE public.bf_care_wallets SET fusion_cells=fusion_cells+amount,updated_at=now()
        WHERE user_id=o.user_id RETURNING fusion_cells INTO bal;
      o.result:=jsonb_build_object('fusion_cells',amount,'balance',bal);
    END IF;
    UPDATE public.bf_store_orders SET status='fulfilled',result=o.result,fulfilled_at=now() WHERE id=o.id;
    RETURN o.result;
  ELSE
    RAISE EXCEPTION 'Unknown purchase action';
  END IF;
END
$function$;

CREATE OR REPLACE FUNCTION public.bf_store_state()
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'orders',coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM
      (SELECT id,sku,quantity,price_cents,status,checkout_url,result,created_at
       FROM public.bf_store_orders WHERE user_id=auth.uid()
       ORDER BY created_at DESC LIMIT 50)x),'[]'::jsonb),
    'vouchers',coalesce((SELECT jsonb_agg(to_jsonb(c)) FROM public.bf_ranked_custom_requests c
      WHERE user_id=auth.uid() AND source='paid'),'[]'::jsonb),
    'coin_shields',coalesce((SELECT balance FROM public.bf_coin_shields WHERE user_id=auth.uid()),0)
  )
$function$;

-- A separate 5% roll per crate opening, recorded even on a miss for retry safety.
ALTER TABLE public.bf_crate_openings ADD COLUMN IF NOT EXISTS coin_shield_awarded boolean NOT NULL DEFAULT false;
CREATE OR REPLACE FUNCTION public.bf_crate_coin_shield_drop()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  NEW.coin_shield_awarded := public.bf_coin_shield_roll(
    NEW.user_id,'crate_opening','crate:'||NEW.id::text,jsonb_build_object('crate_key',NEW.crate_key)
  );
  RETURN NEW;
END
$function$;
DROP TRIGGER IF EXISTS bf_crate_coin_shield_drop ON public.bf_crate_openings;
CREATE TRIGGER bf_crate_coin_shield_drop BEFORE INSERT ON public.bf_crate_openings
  FOR EACH ROW EXECUTE FUNCTION public.bf_crate_coin_shield_drop();

-- A finished exploration is one eligible Care Den reward event. Retries do not reroll it.
CREATE OR REPLACE FUNCTION public.bf_care_action(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE uid uuid; req uuid; already_done boolean; result jsonb; reward_event jsonb; shield boolean;
BEGIN
  IF p_action IN ('start_explore','tap') THEN
    RETURN public.bf_care_exploration_action(p_action,p_payload);
  ELSIF p_action='finish_explore' THEN
    uid:=auth.uid();
    IF coalesce(p_payload->>'request_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
      req:=(p_payload->>'request_id')::uuid;
      SELECT EXISTS(SELECT 1 FROM public.bf_care_receipts WHERE user_id=uid AND request_id=req) INTO already_done;
    END IF;
    result:=public.bf_care_exploration_action(p_action,p_payload);
    IF uid IS NOT NULL AND req IS NOT NULL AND NOT already_done THEN
      shield:=public.bf_coin_shield_roll(uid,'care_exploration','care:'||req::text,jsonb_build_object('request_id',req));
      IF shield THEN
        reward_event:=coalesce(result->'event','{}'::jsonb)||jsonb_build_object(
          'coin_shields',1,'message',concat_ws(' ',nullif(result->'event'->>'message',''),'Your companion found a Coin Shield!')
        );
        result:=result||jsonb_build_object('event',reward_event);
        UPDATE public.bf_care_receipts SET event=reward_event WHERE user_id=uid AND request_id=req;
      END IF;
    END IF;
    RETURN result;
  ELSIF p_action IN ('buy_slot','assign_slot','activate_slot','claim_slot_level','select') THEN
    RETURN public.bf_care_slot_action(p_action,p_payload);
  END IF;
  RETURN public.bf_care_action_before_pet_slots(p_action,p_payload);
END
$function$;

-- Raids use the same independently logged 5% roll for each awarded contributor.
CREATE OR REPLACE FUNCTION public.bf_record_completion_drop(p_user uuid, p_source text, p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE n integer;
BEGIN
  IF p_user IS NULL THEN RETURN; END IF;
  n:=public.bf_random_int(100);
  INSERT INTO public.bf_completion_card_drops(user_id,source,source_id,roll,status)
    VALUES(p_user,p_source,p_id,n,CASE WHEN n<5 THEN 'pending' ELSE 'miss' END)
    ON CONFLICT DO NOTHING;
  IF p_source='raid' THEN
    PERFORM public.bf_coin_shield_roll(p_user,'raid_award','raid:'||p_id::text,
      jsonb_build_object('raid_id',p_id));
  END IF;
END
$function$;

-- Apply a shield only to actual user wallet losses. One shield covers a single
-- minigame result; other players' rewards and all prior wager charges are unchanged.
CREATE OR REPLACE FUNCTION public.bf_mini_commit(
  p_room uuid, p_version integer, p_state jsonb, p_uid uuid DEFAULT NULL::uuid, p_request uuid DEFAULT NULL::uuid
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r public.bf_mini_rooms; result jsonb; s public.bf_mini_seats; outcome text;
  amount integer; protected integer;
BEGIN
  SELECT * INTO r FROM public.bf_mini_rooms WHERE id=p_room FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Room not found'; END IF;
  IF r.version<>p_version THEN RETURN false; END IF;
  IF r.status NOT IN('preparing','active') OR p_state->>'game'<>r.game THEN RAISE EXCEPTION 'Game is not active'; END IF;
  IF p_request IS NOT NULL THEN
    IF p_uid IS NULL OR NOT EXISTS(SELECT 1 FROM public.bf_mini_seats WHERE room_id=p_room AND user_id=p_uid) THEN RAISE EXCEPTION 'Membership required'; END IF;
    IF EXISTS(SELECT 1 FROM public.bf_mini_receipts WHERE room_id=p_room AND user_id=p_uid AND request_id=p_request) THEN RETURN false; END IF;
    INSERT INTO public.bf_mini_receipts VALUES(p_room,p_uid,p_request);
  END IF;
  IF jsonb_typeof(p_state->'results')='array' AND r.game IN('war','youknow') THEN
    PERFORM 1 FROM public.profiles WHERE id IN
      (SELECT user_id FROM public.bf_mini_seats WHERE room_id=p_room AND NOT is_bot)
      ORDER BY id FOR UPDATE;
  END IF;
  IF jsonb_typeof(p_state->'results')='array' THEN
    IF jsonb_array_length(p_state->'results')<>r.capacity THEN RAISE EXCEPTION 'Invalid results'; END IF;
    IF r.game='youknow' AND r.reward_version>=2 THEN
      p_state:=jsonb_set(p_state,'{results}',CASE WHEN r.reward_version>=3
        THEN public.bf_youknow_results_v3(p_state,r.mode,r.capacity)
        ELSE public.bf_youknow_results(p_state,r.mode,r.capacity) END);
      p_state:=jsonb_set(p_state,'{results}',(SELECT jsonb_agg(
        x||jsonb_build_object('coin_multiplier',seat_row.coin_multiplier,
          'base_scored_coins',(x->>'coins')::integer,
          'coins',(x->>'coins')::integer*seat_row.coin_multiplier,
          'scored_coins',(x->>'scored_coins')::integer*seat_row.coin_multiplier) ORDER BY ord)
        FROM jsonb_array_elements(p_state->'results') WITH ORDINALITY d(x,ord)
        JOIN public.bf_mini_seats seat_row ON seat_row.room_id=p_room AND seat_row.seat=(x->>'seat')::integer));
      p_state:=jsonb_set(p_state,'{results}',(SELECT jsonb_agg(
        CASE WHEN seat_row.is_bot OR (seat_row.forfeited AND (x->>'coins')::integer>0)
          THEN x||'{"coins":0}'::jsonb ELSE x END ORDER BY ord)
        FROM jsonb_array_elements(p_state->'results') WITH ORDINALITY d(x,ord)
        JOIN public.bf_mini_seats seat_row ON seat_row.room_id=p_room AND seat_row.seat=(x->>'seat')::integer));
    END IF;
    FOR s IN SELECT * FROM public.bf_mini_seats WHERE room_id=p_room AND NOT is_bot
      AND (NOT forfeited OR (r.game='youknow' AND r.reward_version>=2))
      AND user_id IS NOT NULL ORDER BY user_id
    LOOP
      SELECT value INTO result FROM jsonb_array_elements(p_state->'results') WHERE (value->>'seat')::integer=s.seat;
      outcome:=result->>'outcome';
      IF outcome IS NULL OR outcome NOT IN('win','loss','draw') THEN RAISE EXCEPTION 'Invalid result'; END IF;
      IF r.game='youknow' AND r.reward_version>=2 THEN
        INSERT INTO public.bf_wallets(user_id) VALUES(s.user_id) ON CONFLICT DO NOTHING;
        PERFORM 1 FROM public.bf_wallets WHERE user_id=s.user_id FOR UPDATE;
        amount:=greatest((result->>'coins')::integer,-(SELECT balance FROM public.bf_wallets WHERE user_id=s.user_id));
        IF amount<0 AND public.bf_coin_shield_consume(s.user_id,'mini:'||p_room::text||':'||s.user_id::text,
          jsonb_build_object('room_id',p_room,'game',r.game)) THEN
          protected:=-amount; amount:=0;
          result:=result||jsonb_build_object('coin_shield_used',true,'coins_protected',protected);
        END IF;
        IF amount<>0 THEN
          INSERT INTO public.bf_coin_events(user_id,event_key,kind,amount,details)
          VALUES(s.user_id,'mini-result:'||p_room,'minigame',amount,
            jsonb_build_object('room_id',p_room,'game',r.game,'outcome',outcome,'place',result->'place',
              'hand_value',result->'hand_value','scored_coins',result->'scored_coins','mode',r.mode,
              'coin_multiplier',s.coin_multiplier,'base_scored_coins',result->'base_scored_coins'));
        END IF;
        UPDATE public.bf_wallets SET balance=balance+amount,updated_at=clock_timestamp() WHERE user_id=s.user_id;
        p_state:=jsonb_set(p_state,'{results}',(SELECT jsonb_agg(
          CASE WHEN (x->>'seat')::integer=s.seat THEN x||jsonb_build_object('coins',amount) ELSE x END ORDER BY ord)
          FROM jsonb_array_elements(p_state->'results') WITH ORDINALITY d(x,ord)));
        IF (result->>'coin_shield_used')::boolean IS TRUE THEN
          p_state:=jsonb_set(p_state,'{results}',(SELECT jsonb_agg(
            CASE WHEN (x->>'seat')::integer=s.seat THEN x||jsonb_build_object(
              'coin_shield_used',true,'coins_protected',protected) ELSE x END ORDER BY ord)
            FROM jsonb_array_elements(p_state->'results') WITH ORDINALITY d(x,ord)));
        END IF;
      ELSE
        amount:=CASE WHEN r.game='blackjack'
          THEN CASE outcome WHEN 'win' THEN s.bet*3 WHEN 'draw' THEN s.bet ELSE 0 END
          ELSE CASE outcome WHEN 'win' THEN 20 WHEN 'draw' THEN 10 ELSE 5 END END;
        IF r.game='blackjack' AND outcome='loss' AND coalesce(s.bet,0)>0
          AND public.bf_coin_shield_consume(s.user_id,'mini:'||p_room::text||':'||s.user_id::text,
            jsonb_build_object('room_id',p_room,'game',r.game)) THEN
          protected:=s.bet; amount:=s.bet;
          result:=result||jsonb_build_object('coin_shield_used',true,'coins_protected',protected);
          p_state:=jsonb_set(p_state,'{results}',(SELECT jsonb_agg(
            CASE WHEN (x->>'seat')::integer=s.seat THEN x||jsonb_build_object(
              'coins',amount,'coin_shield_used',true,'coins_protected',protected) ELSE x END ORDER BY ord)
            FROM jsonb_array_elements(p_state->'results') WITH ORDINALITY d(x,ord)));
          PERFORM public.bf_credit_coins(s.user_id,'mini-shield:'||p_room,'minigame',amount,
            jsonb_build_object('room_id',p_room,'game',r.game,'coin_shield_used',true,'coins_protected',protected));
        ELSIF amount>0 THEN
          PERFORM public.bf_credit_coins(s.user_id,'mini-result:'||p_room,'minigame',amount,
            jsonb_build_object('room_id',p_room,'game',r.game,'outcome',outcome,'bet',s.bet));
        END IF;
      END IF;
    END LOOP;
  END IF;
  UPDATE public.bf_mini_rooms SET state=p_state,version=version+1,updated_at=clock_timestamp(),
    status=CASE WHEN jsonb_typeof(p_state->'results')='array' THEN 'completed' ELSE 'active' END WHERE id=p_room;
  INSERT INTO public.bf_mini_events(room_id,version)
    SELECT id,version FROM public.bf_mini_rooms WHERE id=p_room;
  RETURN true;
END
$function$;

COMMIT;
