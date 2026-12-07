begin;

do $patch$
declare
  body text;
  old text;
  replacement text;
begin
  body := pg_get_functiondef('public.bf_fusion_traits()'::regprocedure);

  old := 'weights integer[]:=array[1,1,1,1,1];';
  if strpos(body, old) = 0 then raise exception 'Expected fusion rarity weights'; end if;
  body := replace(body, old, 'weights numeric[]:=array[1,1,1,1,1]::numeric[];');

  old := 'total_weight integer:=0;';
  if strpos(body, old) = 0 then raise exception 'Expected fusion total rarity weight'; end if;
  body := replace(body, old, 'total_weight numeric:=0;');

  old := 'roll integer;';
  if strpos(body, old) = 0 then raise exception 'Expected fusion rarity roll'; end if;
  body := replace(body, old, 'roll numeric;');

  old := 'cumulative integer:=0;';
  if strpos(body, old) = 0 then raise exception 'Expected cumulative fusion rarity weight'; end if;
  body := replace(body, old, 'cumulative numeric:=0;');

  old := 'rarity_odds jsonb:=''[]''::jsonb;';
  if strpos(body, old) = 0 then raise exception 'Expected fusion rarity odds metadata'; end if;
  replacement := old || chr(10) ||
    ' mythic_chance numeric:=0;' || chr(10) ||
    ' common_weight numeric:=0;' || chr(10) ||
    ' uncommon_weight numeric:=0;' || chr(10) ||
    ' donor_weight numeric:=0;' || chr(10) ||
    ' mythic_weight numeric:=0;';
  body := replace(body, old, replacement);

  old := ' for idx in 1..max_tier+1 loop' || chr(10) ||
    '  total_weight:=total_weight+weights[idx];' || chr(10) ||
    ' end loop;' || chr(10) || chr(10) ||
    ' roll:=floor(random()*total_weight)::integer;';
  if strpos(body, old) = 0 then raise exception 'Expected fusion weighted-roll block'; end if;

  replacement := ' for idx in 1..max_tier+1 loop' || chr(10) ||
    '  total_weight:=total_weight+weights[idx];' || chr(10) ||
    ' end loop;' || chr(10) ||
    ' mythic_chance:=case when n=2 and mythics=0 then 5 when n=2 and mythics=1 then 25 else 0 end;' || chr(10) ||
    ' if mythic_chance>0 then' || chr(10) ||
    '  common_weight:=weights[1];uncommon_weight:=weights[2];' || chr(10) ||
    '  donor_weight:=common_weight+uncommon_weight;' || chr(10) ||
    '  mythic_weight:=total_weight*mythic_chance/100;' || chr(10) ||
    '  if donor_weight<mythic_weight or donor_weight<=0 then raise exception ''Common and Uncommon rarity weights cannot fund the Mythic fusion chance'';end if;' || chr(10) ||
    '  weights[1]:=common_weight-mythic_weight*common_weight/donor_weight;' || chr(10) ||
    '  weights[2]:=uncommon_weight-mythic_weight*uncommon_weight/donor_weight;' || chr(10) ||
    '  weights[5]:=mythic_weight;' || chr(10) ||
    '  max_tier:=4;' || chr(10) ||
    '  total_weight:=0;' || chr(10) ||
    '  for idx in 1..max_tier+1 loop' || chr(10) ||
    '   total_weight:=total_weight+weights[idx];' || chr(10) ||
    '  end loop;' || chr(10) ||
    ' end if;' || chr(10) || chr(10) ||
    ' roll:=random()::numeric*total_weight;';
  body := replace(body, old, replacement);
  execute body || ';';
end
$patch$;

notify pgrst, 'reload schema';
commit;
