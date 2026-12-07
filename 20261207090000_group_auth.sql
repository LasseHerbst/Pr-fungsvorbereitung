begin;

alter table public.questions
  add column if not exists question_type text not null default 'multiple_choice',
  add column if not exists correct_value numeric,
  add column if not exists answer_unit text,
  add column if not exists tolerance numeric default 0,
  add column if not exists solution_path text;

alter table public.profiles
  add column if not exists auth_user_id uuid unique references auth.users(id) on delete set null;

create or replace function public.current_group_profile()
returns bigint
language sql stable security definer
set search_path = ''
as $$
  select id::bigint from public.profiles where auth_user_id = (select auth.uid());
$$;

revoke all on function public.current_group_profile() from public, anon, authenticated;
grant execute on function public.current_group_profile() to authenticated;

-- These are the application's own tables. Replace legacy policies so a
-- permissive policy cannot widen the authenticated roles introduced here.
do $$
declare
  existing record;
begin
  for existing in
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and tablename in ('profiles', 'questions', 'user_question_stats', 'user_question_favorites')
  loop
    execute format('drop policy %I on public.%I', existing.policyname, existing.tablename);
  end loop;
end;
$$;

alter table public.profiles enable row level security;
alter table public.questions enable row level security;
alter table public.user_question_stats enable row level security;
alter table public.user_question_favorites enable row level security;

revoke all on public.profiles, public.questions, public.user_question_stats,
  public.user_question_favorites from public, anon, authenticated;

-- An optional legacy table contained client-supplied events. Restrict its
-- access while preserving its rows for an administrator.
do $$
begin
  if to_regclass('public.login_events') is not null then
    execute 'alter table public.login_events enable row level security';
    execute 'revoke all on public.login_events from public, anon, authenticated';
  end if;
end;
$$;

revoke select (pin_code), insert (pin_code), update (pin_code), references (pin_code)
  on public.profiles from public, anon, authenticated;

-- pin_code stays available only to privileged database operators. No app
-- client can read it or write the auth_user_id mapping.
grant select (id, display_name, auth_user_id) on public.profiles to authenticated;
grant select, insert on public.questions to authenticated;
grant select, insert, update, delete on public.user_question_stats to authenticated;
grant select, insert, delete on public.user_question_favorites to authenticated;

create policy group_own_profile on public.profiles for select to authenticated
  using (auth_user_id = (select auth.uid()));

create policy group_read_questions on public.questions for select to authenticated
  using ((select public.current_group_profile()) is not null);
create policy group_insert_questions on public.questions for insert to authenticated
  with check ((select public.current_group_profile()) is not null);

create policy group_own_stats on public.user_question_stats for all to authenticated
  using (profile_id = (select public.current_group_profile()))
  with check (profile_id = (select public.current_group_profile()));

create policy group_own_favorites on public.user_question_favorites for all to authenticated
  using (profile_id = (select public.current_group_profile()))
  with check (profile_id = (select public.current_group_profile()));

-- Removing a shared question also removes its dependent entries in one transaction.
create function public.delete_group_question(target_question bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if public.current_group_profile() is null then
    raise exception 'Group membership required' using errcode = '42501';
  end if;
  delete from public.user_question_favorites where question_id = target_question;
  delete from public.user_question_stats where question_id = target_question;
  delete from public.questions where id = target_question;
end;
$$;
revoke all on function public.delete_group_question(bigint) from public, anon, authenticated;
grant execute on function public.delete_group_question(bigint) to authenticated;

create unique index if not exists group_stats_profile_question_idx
  on public.user_question_stats (profile_id, question_id);

create or replace function public.record_question_answer(answered_question bigint, was_correct boolean)
returns void
language sql
set search_path = ''
as $$
  insert into public.user_question_stats as stats
    (profile_id, question_id, correct_count, wrong_count, last_answered_at)
  values (
    public.current_group_profile(), answered_question,
    case when was_correct then 1 else 0 end,
    case when was_correct then 0 else 1 end,
    now()
  )
  on conflict (profile_id, question_id) do update
  set correct_count = coalesce(stats.correct_count, 0) + excluded.correct_count,
      wrong_count = coalesce(stats.wrong_count, 0) + excluded.wrong_count,
      last_answered_at = excluded.last_answered_at;
$$;
revoke all on function public.record_question_answer(bigint, boolean) from public, anon, authenticated;
grant execute on function public.record_question_answer(bigint, boolean) to authenticated;

create table public.app_login_history (
  session_id uuid primary key,
  profile_id bigint not null,
  display_name text not null,
  logged_in_at timestamptz not null default now()
);
create index app_login_history_time_idx on public.app_login_history (logged_in_at desc, session_id desc);
alter table public.app_login_history enable row level security;
revoke all on public.app_login_history from public, anon, authenticated;
grant select on public.app_login_history to authenticated;
create policy group_admin_login_history on public.app_login_history for select to authenticated
  using ((select public.current_group_profile()) = 1);

-- Auth creates a session on successful sign-in. Refreshing a token does not
-- create a new session. The client cannot write, backdate or impersonate logs.
create function public.capture_group_login()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.app_login_history (session_id, profile_id, display_name)
  select new.id, id, display_name from public.profiles where auth_user_id = new.user_id
  on conflict (session_id) do nothing;
  return new;
end;
$$;
revoke all on function public.capture_group_login() from public, anon, authenticated;
create trigger capture_group_login after insert on auth.sessions
  for each row execute function public.capture_group_login();

-- Restrictive policies scope any old permissive Storage policies for this
-- bucket. Public downloads keep working for images referenced by existing rows.
create policy group_guard_insert on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'question-images' or (
    (select auth.uid()) is not null and name like 'questions/%'
    and (select public.current_group_profile()) is not null
  ));
create policy group_guard_update on storage.objects as restrictive for update to anon, authenticated
  using (bucket_id <> 'question-images')
  with check (bucket_id <> 'question-images');
create policy group_guard_delete on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'question-images' or (
    (select auth.uid()) is not null and name like 'questions/%'
    and owner_id = (select auth.uid())::text
    and (select public.current_group_profile()) is not null
  ));
create policy group_upload_question_image on storage.objects for insert to authenticated
  with check (bucket_id = 'question-images' and name like 'questions/%'
    and (select public.current_group_profile()) is not null);
create policy group_read_own_question_image on storage.objects for select to authenticated
  using (bucket_id = 'question-images' and name like 'questions/%'
    and owner_id = (select auth.uid())::text
    and (select public.current_group_profile()) is not null);
create policy group_clean_up_own_question_image on storage.objects for delete to authenticated
  using (bucket_id = 'question-images' and name like 'questions/%'
    and owner_id = (select auth.uid())::text
    and (select public.current_group_profile()) is not null);

-- Public image URLs continue to resolve, while access via the object listing API is scoped.
create policy group_guard_list on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'question-images' or (
    name like 'questions/%' and (select public.current_group_profile()) is not null
  ));
create policy group_guard_anon_list on storage.objects as restrictive for select to anon
  using (bucket_id <> 'question-images');

-- Anonymous clients cannot upload or delete question images.
create policy group_guard_anon_insert on storage.objects as restrictive for insert to anon
  with check (bucket_id <> 'question-images');
create policy group_guard_anon_delete on storage.objects as restrictive for delete to anon
  using (bucket_id <> 'question-images');

commit;
