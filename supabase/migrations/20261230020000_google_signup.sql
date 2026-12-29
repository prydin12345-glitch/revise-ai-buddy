-- Only the auth.users INSERT trigger can mint a pending Google registration.
-- Never backfill this table, including for accounts with no current role.
create table public.pending_google_signups (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.pending_google_signups enable row level security;
revoke all on public.pending_google_signups from public, anon, authenticated;

create or replace function public.handle_new_user_signup()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := new.raw_user_meta_data;
  google boolean := coalesce(new.raw_app_meta_data->>'provider'='google',false);
  full_label text := nullif(btrim(coalesce(nullif(meta->>'full_name',''),meta->>'name')),'');
  given text := coalesce(nullif(btrim(meta->>'first_name'),''), nullif(btrim(meta->>'given_name'),''),split_part(full_label,' ',1));
  family text := coalesce(nullif(btrim(meta->>'last_name'),''), nullif(btrim(meta->>'family_name'),''),
    nullif(btrim(substr(full_label,length(given)+1)),''));
  chosen public.app_role;
  code text;
begin
  code := public.generate_student_code(given,family);
  if google then
    insert into public.pending_google_signups(user_id) values(new.id);
  else
    chosen := case when meta->>'signup_role' in ('teacher','tutor') then (meta->>'signup_role')::public.app_role
                   else 'student'::public.app_role end;
    insert into public.user_roles(user_id,role,metadata) values(new.id,chosen,
      jsonb_build_object('is_primary',true,'signup_method','email'));
  end if;
  insert into public.user_profiles(id,first_name,last_name,display_name,student_code)
    values(new.id,given,family,coalesce(nullif(meta->>'display_name',''),full_label,concat_ws(' ',given,family)),code);
  insert into public.audit_log(user_id,action,resource_type,new_values)
    values(new.id,'user_signup','user_role',jsonb_build_object('role',chosen,'email',new.email,'student_code',code));
  return new;
end;
$$;
revoke all on function public.handle_new_user_signup() from public, anon, authenticated;

create or replace function public.finish_google_signup(p_role text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  started timestamptz;
  chosen public.app_role;
begin
  if owner_id is null or p_role is null or p_role not in ('student','teacher','tutor') then
    raise exception 'Invalid sign-up choice.';
  end if;
  delete from public.pending_google_signups where user_id=owner_id returning created_at into started;
  if not found or exists(select 1 from public.user_roles where user_id=owner_id) then return false; end if;
  -- Interrupted new accounts can resume later only with the default student role.
  chosen := case when started >= now()-interval '15 minutes' then p_role::public.app_role else 'student' end;
  insert into public.user_roles(user_id,role,metadata) values(owner_id,chosen,
    jsonb_build_object('is_primary',true,'signup_method','google'));
  insert into public.audit_log(user_id,action,resource_type,new_values)
    values(owner_id,'google_signup_completed','user_role',jsonb_build_object('role',chosen));
  return true;
end;
$$;
revoke all on function public.finish_google_signup(text) from public, anon;
grant execute on function public.finish_google_signup(text) to authenticated;
