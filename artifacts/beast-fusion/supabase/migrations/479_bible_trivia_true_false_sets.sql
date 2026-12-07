begin;
set local lock_timeout='5s';

alter table public.bf_bible_trivia_sets
  drop constraint bf_bible_trivia_sets_id_check;
alter table public.bf_bible_trivia_sets
  add constraint bf_bible_trivia_sets_id_check
  check(id in(
    'genesis','exodus','kingdom','wisdom','gospels','church',
    'tf-genesis','tf-exodus','tf-kingdom','tf-wisdom','tf-gospels','tf-church'
  ));

insert into public.bf_bible_trivia_sets(id,title,description) values
  ('tf-genesis','Genesis & the Patriarchs · True or False','Judge statements about creation, the early families, and the stories of Abraham, Isaac, Jacob, and Joseph.'),
  ('tf-exodus','Exodus & the Wilderness · True or False','Test your recall of Moses, the deliverance from Egypt, the covenant, and Israel’s wilderness journey.'),
  ('tf-kingdom','Israel’s Leaders & Kings · True or False','Decide whether statements about Joshua, the judges, Ruth, Samuel, and Israel’s kings are true.'),
  ('tf-wisdom','Prophets & Wisdom · True or False','Check statements drawn from wisdom literature and the prophetic stories of Isaiah, Daniel, and Jonah.'),
  ('tf-gospels','Jesus & the Gospels · True or False','Judge statements about Jesus’ teaching, miracles, parables, death, and resurrection.'),
  ('tf-church','Acts, Letters & Revelation · True or False','Test statements about the early church, apostolic teaching, faith, and Revelation.')
on conflict(id) do nothing;

do $patch$
declare
  definition text;
  old_id_check text := $old$qid!~'^(genesis|exodus|kingdom|wisdom|gospels|church)-[0-9]{3}$'$old$;
  new_id_check text := $new$qid!~'^(genesis|exodus|kingdom|wisdom|gospels|church|tf-genesis|tf-exodus|tf-kingdom|tf-wisdom|tf-gospels|tf-church)-[0-9]{3}$'$new$;
  old_option_check text := $old$jsonb_array_length(p_payload->'options')<>4$old$;
  old_distinct_check text := 'option_count<>4';
begin
  definition:=pg_get_functiondef('public.bf_bible_trivia_store_question(uuid,integer,jsonb,integer)'::regprocedure);
  if position(old_id_check in definition)=0 or position(old_option_check in definition)=0
     or position(old_distinct_check in definition)=0 then
    raise exception 'Unexpected Bible Trivia question validation; refusing to patch';
  end if;
  definition:=replace(definition,old_id_check,new_id_check);
  definition:=replace(definition,old_option_check,$new$jsonb_array_length(p_payload->'options') not in (2,4)$new$);
  definition:=replace(definition,old_distinct_check,'option_count<>jsonb_array_length(p_payload->''options'')');
  execute definition;
end
$patch$;

do $patch$
declare
  signature text;
  definition text;
  anchor text := 'Choose one of the six Bible Trivia sets';
begin
  foreach signature in array array[
    'public.bf_bible_trivia_start(uuid,text,jsonb)',
    'public.bf_bible_trivia_offline_prepare(uuid,text,jsonb)'
  ] loop
    definition:=pg_get_functiondef(signature::regprocedure);
    if position(anchor in definition)=0 then
      raise exception 'Unexpected Bible Trivia set-validation message in %',signature;
    end if;
    execute replace(definition,anchor,'Choose an available Bible Trivia set.');
  end loop;
end
$patch$;

notify pgrst,'reload schema';
commit;
