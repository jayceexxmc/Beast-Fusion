begin;
set local lock_timeout = '5s';

alter table public.bf_bible_trivia_sets
 add column difficulty text not null default 'hard';
alter table public.bf_bible_trivia_sets
 add constraint bf_bible_trivia_sets_difficulty_check
 check(difficulty in('normal','hard'));

alter table public.bf_bible_trivia_sets
 drop constraint bf_bible_trivia_sets_id_check;
alter table public.bf_bible_trivia_sets
 add constraint bf_bible_trivia_sets_id_check check(id in(
  'normal-genesis','normal-exodus','normal-jesus','normal-israel','normal-church',
  'genesis','exodus','kingdom','wisdom','gospels','church',
  'tf-genesis','tf-exodus','tf-kingdom','tf-wisdom','tf-gospels','tf-church',
  'who-ot','who-jesus','who-church'
 ));

insert into public.bf_bible_trivia_sets(id,title,description,difficulty) values
 ('normal-genesis','Genesis Stories','Simple questions about familiar stories from Genesis.','normal'),
 ('normal-exodus','Moses & Egypt','Simple questions about Moses and the escape from Egypt.','normal'),
 ('normal-jesus','Jesus & His Family','Simple questions about Jesus and the people closest to him.','normal'),
 ('normal-israel','Israel’s People','Simple questions about familiar people in Israel’s history.','normal'),
 ('normal-church','The Early Church','Simple questions about Jesus’ followers and the early church.','normal');

do $$
declare
 definition text;
 old_regex text:='^(genesis|exodus|kingdom|wisdom|gospels|church|tf-genesis|tf-exodus|tf-kingdom|tf-wisdom|tf-gospels|tf-church|who-ot|who-jesus|who-church)-[0-9]{3}$';
 new_regex text:='^(normal-genesis|normal-exodus|normal-jesus|normal-israel|normal-church|genesis|exodus|kingdom|wisdom|gospels|church|tf-genesis|tf-exodus|tf-kingdom|tf-wisdom|tf-gospels|tf-church|who-ot|who-jesus|who-church)-[0-9]{3}$';
begin
 definition:=pg_get_functiondef('public.bf_bible_trivia_store_question(uuid,integer,jsonb,integer)'::regprocedure);
 if position(old_regex in definition)=0 then
  raise exception 'Bible Trivia question validator changed; inspect before applying normal-set IDs';
 end if;
 execute replace(definition,old_regex,new_regex);

 definition:=pg_get_functiondef('public.bf_bible_trivia_answer(uuid,uuid,uuid)'::regprocedure);
 if position('reward:=2+(r.score+1)+bonus;' in definition)=0 then
  raise exception 'Bible Trivia online reward logic changed; inspect before applying Hard rewards';
 end if;
 execute replace(
  definition,
  'reward:=2+(r.score+1)+bonus;',
  $replacement$if exists(
    select 1 from public.bf_bible_trivia_sets where id=r.set_id and difficulty='hard'
   ) then
    reward:=(2+(r.score+1)+bonus)*2;
    bonus:=bonus*2;
   else
    reward:=2+(r.score+1)+bonus;
   end if;$replacement$
 );

 definition:=pg_get_functiondef('public.bf_bible_trivia_offline_complete(uuid,uuid,uuid,jsonb)'::regprocedure);
 if position('answer_reward:=2+running_score+bonus;' in definition)=0 then
  raise exception 'Bible Trivia offline reward logic changed; inspect before applying Hard rewards';
 end if;
 execute replace(
  definition,
  'answer_reward:=2+running_score+bonus;',
  $replacement$answer_reward:=(2+running_score+bonus)*case when exists(
    select 1 from public.bf_bible_trivia_sets where id=s.set_id and difficulty='hard'
   ) then 2 else 1 end;
   if exists(select 1 from public.bf_bible_trivia_sets where id=s.set_id and difficulty='hard') then
    bonus:=bonus*2;
   end if;$replacement$
 );
 definition:=pg_get_functiondef('public.bf_bible_trivia_offline_complete(uuid,uuid,uuid,jsonb)'::regprocedure);
 if position('''account_xp'',reward,''milestone_bonus'',((r.score+score_value)/10-(r.score/10))*10))' in definition)=0 then
  raise exception 'Bible Trivia offline reward receipt changed; inspect before updating Hard milestone reporting';
 end if;
 execute replace(
  definition,
  '''account_xp'',reward,''milestone_bonus'',((r.score+score_value)/10-(r.score/10))*10))',
  $replacement$'account_xp',reward,'milestone_bonus',
    ((r.score+score_value)/10-(r.score/10))*10
     *case when exists(select 1 from public.bf_bible_trivia_sets where id=s.set_id and difficulty='hard') then 2 else 1 end))$replacement$
 );

 if not exists(
  select 1 from public.bf_bible_trivia_sets
  where id='normal-genesis' and difficulty='normal'
 ) then
  raise exception 'Normal Bible Trivia sets were not installed';
 end if;
end $$;

commit;
