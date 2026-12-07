begin;

do $$
declare
  function_signature regprocedure;
  definition text;
  phrase record;
begin
  foreach function_signature in array array[
    'public.bf_trophy_wars_upgrade_begin(uuid,uuid,text,text,text)'::regprocedure,
    'public.bf_trophy_wars_upgrade_complete(uuid,text)'::regprocedure,
    'public.bf_trophy_wars_upgrade_cancel(uuid)'::regprocedure
  ] loop
    definition:=pg_get_functiondef(function_signature);
    for phrase in
      select * from (values
        ('Sign in to upgrade a Trophy Wars trophy','Sign in to evolve a Trophy Wars trophy'),
        ('Choose a trophy to upgrade','Choose a trophy to evolve'),
        ('Upgrade prompt must be 8–500 characters','Evolution prompt must be 8–500 characters'),
        ('This upgrade was cancelled. Start a new request','This evolution was cancelled. Start a new request'),
        ('Retry this upgrade with the same name and prompt','Retry this evolution with the same name and prompt'),
        ('Finish or cancel your pending trophy upgrade first','Finish or cancel your pending trophy evolution first'),
        ('This trophy needs 10 more levels before it can be upgraded','This trophy needs 10 more levels before it can evolve'),
        ('You need 1,000 coins to upgrade this trophy','You need 1,000 coins to evolve this trophy'),
        ('Sign in to complete a Trophy Wars upgrade','Sign in to complete a Trophy Wars evolution'),
        ('Trophy upgrade request not found','Trophy evolution request not found'),
        ('This trophy upgrade is no longer active','This trophy evolution is no longer active'),
        ('Generated trophy art is missing; retry the upgrade','Generated trophy art is missing; retry the evolution'),
        ('You need 1,000 coins to finish this trophy upgrade','You need 1,000 coins to finish this trophy evolution'),
        ('Sign in to cancel a Trophy Wars upgrade','Sign in to cancel a Trophy Wars evolution')
      ) as wording(old_text,new_text)
    loop
      definition:=replace(definition,phrase.old_text,phrase.new_text);
    end loop;
    execute definition;
  end loop;
end
$$;

notify pgrst,'reload schema';
commit;
