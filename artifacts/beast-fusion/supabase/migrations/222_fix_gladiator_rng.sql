begin;
do $$
declare body text;
begin
 body:=pg_get_functiondef('public.bf_gladiator_advance()'::regprocedure);
 if strpos(body,'public.bf_random_int(1,10000)')>0
   and strpos(body,'public.bf_random_int(50,6000)')>0 then
  body:=replace(body,'public.bf_random_int(1,10000)','public.bf_random_int(10000)+1');
  body:=replace(body,'public.bf_random_int(50,6000)','public.bf_random_int(5951)+50');
  execute body;
 elsif strpos(body,'public.bf_random_int(10000)+1')=0
   or strpos(body,'public.bf_random_int(5951)+50')=0 then
  raise exception 'Unexpected Gladiator Pit random-range calls; inspect the live worker definition before updating';
 end if;
end $$;
commit;
