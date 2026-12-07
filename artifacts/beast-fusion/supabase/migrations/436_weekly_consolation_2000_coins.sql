begin;

do $patch$
declare
  body text;
  old_text text;
  new_text text;
  changed boolean;
begin
  body:=pg_get_functiondef('public.bf_weekly_minigame_consolation(text,date)'::regprocedure);
  changed:=false;

  old_text:=$old$Claim 1,000 coins as your consolation reward.$old$;
  new_text:=$new$Claim 2,000 coins as your consolation reward.$new$;
  if position(old_text in body)>0 then
    body:=replace(body,old_text,new_text);
    changed:=true;
  elsif position(new_text in body)=0 then
    raise exception 'Weekly consolation message text changed unexpectedly';
  end if;

  old_text:=$old$jsonb_build_object('kind','coins','quantity',1000,'name','Coins')$old$;
  new_text:=$new$jsonb_build_object('kind','coins','quantity',2000,'name','Coins')$new$;
  if position(old_text in body)>0 then
    body:=replace(body,old_text,new_text);
    changed:=true;
  elsif position(new_text in body)=0 then
    raise exception 'Weekly consolation gift amount changed unexpectedly';
  end if;
  if changed then execute body;end if;

  body:=pg_get_functiondef('public.bf_minigame_weekly_state(text,date)'::regprocedure);
  old_text:=$old$jsonb_build_object('coins',1000,'mythics',0,'unowned_cards',0)$old$;
  new_text:=$new$jsonb_build_object('coins',2000,'mythics',0,'unowned_cards',0)$new$;
  if position(old_text in body)>0 then
    body:=replace(body,old_text,new_text);
    execute body;
  elsif position(new_text in body)=0 then
    raise exception 'Minigame consolation preview changed unexpectedly';
  end if;

  body:=pg_get_functiondef('public.bf_youknow_weekly_state(date)'::regprocedure);
  old_text:=$old$jsonb_build_object('coins',1000,'mythics',0)$old$;
  new_text:=$new$jsonb_build_object('coins',2000,'mythics',0)$new$;
  if position(old_text in body)>0 then
    body:=replace(body,old_text,new_text);
    execute body;
  elsif position(new_text in body)=0 then
    raise exception 'YouKnow consolation preview changed unexpectedly';
  end if;
end;
$patch$;

notify pgrst,'reload schema';
commit;
