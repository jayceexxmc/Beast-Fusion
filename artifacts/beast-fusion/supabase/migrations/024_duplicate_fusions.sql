begin;
-- The existing client always supplies this confirmation flag, even when false.
grant insert(fusion_duplicate_confirmed) on public.cards to authenticated;
-- Extend the existing atomic cell trigger, retaining admin restoration exemption.
do $$
declare d text;
begin
 d:=pg_get_functiondef('public.bf_spend_fusion_cell()'::regprocedure);
 d:=replace(d,'begin','declare ingredient uuid; remaining integer; begin');
 if position('if not found then raise exception ''One Fusion Cell' in d)=0 then raise exception 'Unexpected fusion cost function'; end if;
 d:=replace(d,'end if;return new;',$s$
  -- Wallet/care locks are acquired first, then ingredient rows in stable order.
  for ingredient in select value::uuid from jsonb_array_elements_text(new.recipe->'parents') order by value::uuid loop
   select copies into remaining from public.cards where id=ingredient and owner_id=new.owner_id for update;
   if remaining is null or remaining<2 then
    raise exception 'Each fusion ingredient needs a spare copy. Your last copy is protected.';
   end if;
   update public.cards set copies=copies-1 where id=ingredient;
  end loop;
 end if;return new;$s$);
 execute d;
end $$;
create function public.bf_protect_last_card() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 -- Account deletion still cascades safely; normal gameplay cannot delete the card row.
 if auth.uid() is not null and exists(select 1 from auth.users where id=old.owner_id) then
  raise exception 'Your last copy is protected. Cards cannot be deleted from your collection.';
 end if;
 return old;
end $$;
create trigger bf_protect_last_card before delete on public.cards for each row execute function public.bf_protect_last_card();
revoke all on function public.bf_protect_last_card() from public,anon,authenticated;

alter table public.bf_crate_openings add column bonus_copy_card_id uuid;
create function public.bf_crate_bonus_copy() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.cards;
begin
 if public.bf_random_int(20)=0 then
  -- Pick one of the actual rewards, never an unrelated/unowned animal.
  select * into c from public.cards where owner_id=new.user_id and copies<99
   and id in(select (x->>'id')::uuid from jsonb_array_elements(new.cards) x)
   order by gen_random_uuid() limit 1 for update;
  if c.id is not null then
   update public.cards set copies=copies+1 where id=c.id returning * into c;
   update public.bf_crate_openings set cards=cards||jsonb_build_array(to_jsonb(c)),bonus_copy_card_id=c.id where id=new.id;
  end if;
 end if;
 return new;
end $$;
create trigger bf_crate_bonus_copy after insert on public.bf_crate_openings for each row execute function public.bf_crate_bonus_copy();
revoke all on function public.bf_crate_bonus_copy() from public,anon,authenticated;
do $$
declare d text;
begin
 d:=pg_get_functiondef('public.bf_economy_state()'::regprocedure);
 if position('''crate_key'',o.crate_key' in d)=0 then raise exception 'Unexpected crate history'; end if;
 d:=replace(d,'''crate_key'',o.crate_key','''crate_key'',o.crate_key,''bonus_copy_card_id'',o.bonus_copy_card_id');
 execute d;
 d:=pg_get_functiondef('public.bf_crate_config(text)'::regprocedure);
 d:=replace(d,'''fusion_cell_chance'',5','''bonus_copy_chance'',5,''fusion_cell_chance'',5');
 execute d;
 d:=pg_get_functiondef('public.start_match(text,text,uuid,jsonb)'::regprocedure);
 if position('public.bf_deck(auth.uid(),p_deck_id)' in d)=0 then
  raise exception 'Solo match must validate current owned copy counts';
 end if;
end $$;
notify pgrst,'reload schema';
commit;
