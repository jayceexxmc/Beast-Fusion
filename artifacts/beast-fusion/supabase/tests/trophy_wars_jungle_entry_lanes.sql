begin;

do $$
declare
  board_value jsonb;
  state_value jsonb;
  piece_value jsonb;
begin
  board_value:=public.bf_trophy_wars_map_art('jungle');
  state_value:=board_value||jsonb_build_object(
    'pieces',jsonb_build_array(
      jsonb_build_object('id','south-mover','side','south','class','all_rounder','node_id','r6c0','hp',1,'movement_bonus',0),
      jsonb_build_object('id','center-blocker','side','south','class','all_rounder','node_id','j18','hp',1,'movement_bonus',0)
    )
  );

  piece_value:=state_value->'pieces'->0;
  if not public.bf_trophy_wars_can_move(state_value,piece_value,'j16') then
    raise exception 'South left base lane must bypass an occupied central entrance';
  end if;

  state_value:=jsonb_set(state_value,'{pieces,0,node_id}','"j16"'::jsonb,true);
  piece_value:=state_value->'pieces'->0;
  if not public.bf_trophy_wars_can_move(state_value,piece_value,'j13') then
    raise exception 'South left lane must continue beyond the first gridline';
  end if;

  state_value:=board_value||jsonb_build_object(
    'pieces',jsonb_build_array(
      jsonb_build_object('id','south-mover','side','south','class','all_rounder','node_id','r6c1','hp',1,'movement_bonus',0),
      jsonb_build_object('id','center-blocker','side','south','class','all_rounder','node_id','j18','hp',1,'movement_bonus',0)
    )
  );
  piece_value:=state_value->'pieces'->0;
  if not public.bf_trophy_wars_can_move(state_value,piece_value,'j17') then
    raise exception 'South right base lane must bypass an occupied central entrance';
  end if;
end
$$;

rollback;
