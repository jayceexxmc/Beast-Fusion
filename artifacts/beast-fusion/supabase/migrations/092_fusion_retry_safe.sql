begin;
create table public.bf_fusion_create_requests (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  payload jsonb not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key(user_id,request_id)
);
alter table public.bf_fusion_create_requests enable row level security;
revoke all on public.bf_fusion_create_requests from public,anon,authenticated;

create function public.bf_fusion_create_once(
  p_request uuid,p_name text,p_element text,p_secondary_element text,p_power integer,
  p_parent_cards uuid[],p_image_path text,p_confirmed_duplicate boolean
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid(); args jsonb; prior public.bf_fusion_create_requests; result jsonb;
begin
  if uid is null or p_request is null then raise exception 'Sign in and supply a fusion request ID'; end if;
  args:=jsonb_build_object('name',p_name,'element',p_element,'secondary_element',p_secondary_element,
    'power',p_power,'parents',p_parent_cards,'image',p_image_path,'confirmed',p_confirmed_duplicate);
  perform pg_advisory_xact_lock(hashtextextended('fusion-request:'||uid::text||':'||p_request::text,0));
  select * into prior from public.bf_fusion_create_requests where user_id=uid and request_id=p_request;
  if found then
    if prior.payload is distinct from args then raise exception 'This fusion request was already used for a different draft'; end if;
    return prior.result;
  end if;
  result:=public.bf_fusion_create(p_name,p_element,p_secondary_element,p_power,p_parent_cards,p_image_path,p_confirmed_duplicate);
  insert into public.bf_fusion_create_requests(user_id,request_id,payload,result) values(uid,p_request,args,result);
  return result;
end $$;
revoke all on function public.bf_fusion_create_once(uuid,text,text,text,integer,uuid[],text,boolean) from public,anon;
grant execute on function public.bf_fusion_create_once(uuid,text,text,text,integer,uuid[],text,boolean) to authenticated;
commit;
