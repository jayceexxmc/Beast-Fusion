begin;
set local lock_timeout = '5s';

alter table public.bf_bible_trivia_sets
  drop constraint bf_bible_trivia_sets_id_check;
alter table public.bf_bible_trivia_sets
  add constraint bf_bible_trivia_sets_id_check
  check (id in (
    'genesis','exodus','kingdom','wisdom','gospels','church',
    'tf-genesis','tf-exodus','tf-kingdom','tf-wisdom','tf-gospels','tf-church',
    'who-ot','who-jesus','who-church'
  ));

insert into public.bf_bible_trivia_sets(id, title, description) values
  ('who-ot','Who Said This? · Old Testament','Identify speakers from clearly labeled NIV-based paraphrases of Old Testament passages; these are not direct quotations.'),
  ('who-jesus','Who Said This? · Jesus & the Gospels','Identify speakers from clearly labeled NIV-based paraphrases of Gospel passages; these are not direct quotations.'),
  ('who-church','Who Said This? · Acts & the Early Church','Identify speakers from clearly labeled NIV-based paraphrases of Acts, letters, and Revelation; these are not direct quotations.')
on conflict (id) do nothing;

do $patch$
declare
  definition text;
  old_id_check text := $old$qid!~'^(genesis|exodus|kingdom|wisdom|gospels|church|tf-genesis|tf-exodus|tf-kingdom|tf-wisdom|tf-gospels|tf-church)-[0-9]{3}$'$old$;
  new_id_check text := $new$qid!~'^(genesis|exodus|kingdom|wisdom|gospels|church|tf-genesis|tf-exodus|tf-kingdom|tf-wisdom|tf-gospels|tf-church|who-ot|who-jesus|who-church)-[0-9]{3}$'$new$;
begin
  definition := pg_get_functiondef(
    'public.bf_bible_trivia_store_question(uuid,integer,jsonb,integer)'::regprocedure
  );
  if position(old_id_check in definition) = 0 then
    raise exception 'Unexpected Bible Trivia question ID validation; refusing to patch';
  end if;
  execute replace(definition, old_id_check, new_id_check);
end
$patch$;

notify pgrst, 'reload schema';
commit;
