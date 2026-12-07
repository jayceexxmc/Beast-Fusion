begin;

create or replace function public.bf_beastdoku_solved(b integer[])
returns boolean
language plpgsql immutable set search_path=public,pg_temp as $$
declare cell_count integer;size integer;box_rows integer;box_cols integer;box_count_cols integer;i integer;j integer;r integer;c integer;k integer;mask integer;
begin
 cell_count:=cardinality(b);
 if cell_count not in (36,81) or array_lower(b,1) is distinct from 1 then return false;end if;
 size:=case when cell_count=36 then 6 else 9 end;
 box_rows:=case when size=6 then 2 else 3 end;
 box_cols:=size/box_rows;
 box_count_cols:=size/box_cols;
 for i in 1..cell_count loop if b[i] is null or b[i]<1 or b[i]>size then return false;end if;end loop;
 for k in 0..2 loop
  for i in 0..size-1 loop
   mask:=0;
   for j in 0..size-1 loop
    if k=0 then r:=i;c:=j;
    elsif k=1 then r:=j;c:=i;
    else
     r:=(i/box_count_cols)*box_rows+j/box_cols;
     c:=mod(i,box_count_cols)*box_cols+mod(j,box_cols);
    end if;
    mask:=mask | (1 << (b[r*size+c+1]-1));
   end loop;
   if mask<>((1 << size)-1) then return false;end if;
  end loop;
 end loop;
 return true;
end $$;

notify pgrst,'reload schema';
commit;
