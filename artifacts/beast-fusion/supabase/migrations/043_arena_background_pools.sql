begin;
-- Keep all existing entries and objects; remove only the single-image limit.
drop index public.bf_arena_background_slot;
do $$declare d text;a integer;b integer;begin
 d:=pg_get_functiondef('public.bf_admin_background(text,jsonb)'::regprocedure);
 a:=position('  elsif v_target in(''arena_air'',''arena_water'',''arena_earth'') then' in d);
 b:=position(E'  else\n   -- UI-generated IDs' in d);
 if a=0 or b<=a then raise exception 'Unexpected background save definition';end if;
 -- All five targets now use the existing bounded, retry-safe pool path.
 d:=overlay(d placing '' from a for b-a);
 d:=replace(d,'Use at most 50 backgrounds per minigame','Use at most 50 backgrounds per category');
 execute d;
end $$;
commit;
