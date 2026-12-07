begin;

-- Exploration rewards are resolved from the server-stored assigned duration.
-- Add a guaranteed 5 account XP and 5 Care XP per minute, keeping the existing
-- random find rewards as additional bonuses and the Care XP level cap intact.
do $patch$
declare
 body text;
 declaration text;
 marker text;
 replacement text;
begin
 body:=pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);
 if position('care_exploration_account_xp' in body)>0 then
  raise exception 'Exploration per-minute XP is already installed';
 end if;

 declaration:='event jsonb;odds jsonb;delta integer:=0;n integer;minutes integer;roll integer;amount integer;';
 if position(declaration in body)=0 then
  raise exception 'Unexpected current care action variable declarations';
 end if;
 body:=replace(body,declaration,
  declaration||'account_xp integer;old_level integer;new_level integer;');

 marker:=$marker$    update public.bf_care_active set exploration=null where user_id=uid;$marker$;
 if position(marker in body)=0 then
  raise exception 'Unexpected current exploration completion block';
 end if;

 replacement:=$replacement$    -- care_exploration_account_xp: fixed reward per server-assigned minute.
    account_xp:=minutes*5;
    select level into old_level from public.profiles where id=uid;
    update public.profiles
      set total_xp=total_xp+account_xp,
          level=public.level_for_xp(total_xp+account_xp)
      where id=uid returning level into new_level;
    if not found then raise exception 'Care exploration profile is unavailable';end if;
    delta:=delta+account_xp;
    event:=event||jsonb_build_object(
      'account_xp',account_xp,
      'level_before',old_level,
      'level_after',new_level,
      'message',(event->>'message')||' Guaranteed trip bonus: +'||account_xp||
        ' account XP and up to +'||account_xp||' Care XP.');
    update public.bf_care_active set exploration=null where user_id=uid;$replacement$;

 execute replace(body,marker,replacement);
end
$patch$;

notify pgrst,'reload schema';
commit;
