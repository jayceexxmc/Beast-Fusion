begin;

do $release$
declare
  post uuid;
  marker text := 'CONNECT FOUR & WEEKLY LEADERBOARDS — WOODEN UI';
  notes text := $notes$CONNECT FOUR & WEEKLY LEADERBOARDS — WOODEN UI
• Connect Four now has its own blue-board and wood-frame card in the Minigames hub.
• Weekly leaderboard cards share a wooden finish across the Minigames hub, standings pages, and the Animal Art Quiz board.
• The Wiki explains that each completed solo Connect Four win counts toward the weekly top-100 board and monthly league progress; losses, draws, and unfinished games do not count.

Interface changes appear after the latest site build is published.$notes$;
begin
  select id into post
  from public.bf_announcements
  where update_number is not null
  order by update_number desc
  limit 1
  for update;

  if post is null then
    raise exception 'Publish a numbered site update before appending these Minigame notes.';
  end if;

  update public.bf_announcements
  set body = body || E'\n\n' || notes,
      updated_at = clock_timestamp(),
      version = version + 1
  where id = post
    and strpos(body, marker) = 0;
end $release$;

notify pgrst, 'reload schema';
commit;
