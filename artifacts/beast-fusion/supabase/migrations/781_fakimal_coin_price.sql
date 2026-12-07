-- New purchases cost 2,500 coins. Existing receipts and other currencies stay intact.
begin;
do $$
declare
  definition text;
  target regprocedure;
begin
  foreach target in array array[
    'public.bf_buy_fakimal_pack(uuid,text)'::regprocedure,
    'public.bf_fakimal_shop_state()'::regprocedure
  ] loop
    definition:=pg_get_functiondef(target);
    if target='public.bf_buy_fakimal_pack(uuid,text)'::regprocedure then
      if position('when ''coins'' then 5000' in definition)=0
        and position('when ''coins'' then 2500' in definition)=0 then
        raise exception 'Unexpected Fakimal purchase pricing';
      end if;
      definition:=replace(definition,'when ''coins'' then 5000','when ''coins'' then 2500');
    else
      if position('''coins'',5000' in definition)=0
        and position('''coins'',2500' in definition)=0 then
        raise exception 'Unexpected Fakimal display pricing';
      end if;
      definition:=replace(definition,'''coins'',5000','''coins'',2500');
    end if;
    execute definition;
  end loop;
end $$;
notify pgrst,'reload schema';
commit;
