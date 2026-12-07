-- Keep the verified store fulfillment logic, but update the existing Care Den
-- wallet using only columns that exist in that wallet schema.
BEGIN;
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
      UPDATE public.bf_care_wallets SET fusion_cells=fusion_cells+amount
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
COMMIT;
