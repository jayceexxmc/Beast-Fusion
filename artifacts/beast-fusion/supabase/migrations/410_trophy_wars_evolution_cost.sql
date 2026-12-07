begin;

do $migration$
declare
  begin_definition text;
  complete_definition text;
begin
  begin_definition:=pg_get_functiondef(
    'public.bf_trophy_wars_upgrade_begin(uuid,uuid,text,text,text)'::regprocedure
  );
  if position('coalesce(balance_now,0)<1000' in begin_definition)>0 then
    if position('You need 1,000 coins to evolve this trophy' in begin_definition)=0 then
      raise exception 'Unexpected Trophy Wars evolution balance message';
    end if;
    begin_definition:=replace(begin_definition,
      'coalesce(balance_now,0)<1000',
      'coalesce(balance_now,0)<5000');
    begin_definition:=replace(begin_definition,
      'You need 1,000 coins to evolve this trophy',
      'You need 5,000 coins to evolve this trophy');
    execute begin_definition;
  elsif position('coalesce(balance_now,0)<5000' in begin_definition)=0
    or position('You need 5,000 coins to evolve this trophy' in begin_definition)=0 then
    raise exception 'Trophy Wars evolution start function is in an unexpected state';
  end if;

  complete_definition:=pg_get_functiondef(
    'public.bf_trophy_wars_upgrade_complete(uuid,text)'::regprocedure
  );
  if position('balance>=1000' in complete_definition)>0 then
    if position('balance=balance-1000' in complete_definition)=0
      or position('''trophy_upgrade'',-1000' in complete_definition)=0
      or position('''coins_spent'',1000' in complete_definition)=0
      or position('You need 1,000 coins to finish this trophy evolution' in complete_definition)=0 then
      raise exception 'Unexpected Trophy Wars evolution completion function';
    end if;
    complete_definition:=replace(complete_definition,'balance>=1000','balance>=5000');
    complete_definition:=replace(complete_definition,'balance=balance-1000','balance=balance-5000');
    complete_definition:=replace(complete_definition,'''trophy_upgrade'',-1000','''trophy_upgrade'',-5000');
    complete_definition:=replace(complete_definition,'''coins_spent'',1000','''coins_spent'',5000');
    complete_definition:=replace(complete_definition,
      'You need 1,000 coins to finish this trophy evolution',
      'You need 5,000 coins to finish this trophy evolution');
    execute complete_definition;
  elsif position('balance>=5000' in complete_definition)=0
    or position('balance=balance-5000' in complete_definition)=0
    or position('''trophy_upgrade'',-5000' in complete_definition)=0
    or position('''coins_spent'',5000' in complete_definition)=0
    or position('You need 5,000 coins to finish this trophy evolution' in complete_definition)=0 then
    raise exception 'Trophy Wars evolution completion function is in an unexpected state';
  end if;
end
$migration$;

notify pgrst, 'reload schema';
commit;
