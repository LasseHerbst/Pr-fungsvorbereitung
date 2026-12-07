begin;

-- Install only after the group-auth migration has been reviewed and applied.
alter table public.questions add column exam_metadata jsonb not null default '{}'::jsonb;
alter table public.questions add constraint questions_exam_metadata_object
  check (jsonb_typeof(exam_metadata) = 'object');

create table public.exam_sets (
  set_key text primary key,
  definition jsonb not null check (jsonb_typeof(definition) = 'object'),
  check (definition ->> 'key' = set_key)
);
create table public.exam_source_files (
  sha256 text primary key check (sha256 ~ '^[0-9a-f]{64}$'),
  set_key text not null references public.exam_sets(set_key)
);
create unique index questions_original_identity
  on public.questions ((exam_metadata ->> 'setKey'), (exam_metadata ->> 'area'),
    (coalesce(exam_metadata ->> 'variant', '')), (exam_metadata ->> 'number'))
  where exam_metadata ? 'setKey';

alter table public.exam_sets enable row level security;
alter table public.exam_source_files enable row level security;
revoke all on public.exam_sets, public.exam_source_files from public, anon, authenticated;
grant select on public.exam_sets to authenticated;
create policy exam_sets_group_read on public.exam_sets for select to authenticated
  using ((select public.current_group_profile()) is not null);

drop policy group_read_questions on public.questions;
create policy group_read_questions on public.questions for select to authenticated
  using ((select public.current_group_profile()) is not null and (
    not (exam_metadata ? 'setKey')
    or exam_metadata ->> 'review' in ('official', 'checked')
    or (select public.current_group_profile()) = 1
  ));

drop policy group_insert_questions on public.questions;
create policy group_insert_questions on public.questions for insert to authenticated
  with check ((select public.current_group_profile()) is not null
    and not (exam_metadata ?| array['setKey','review']));

create or replace function public.delete_group_question(target_question bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if public.current_group_profile() is null or exists (
    select 1 from public.questions where id = target_question and exam_metadata ? 'setKey'
  ) then
    raise exception 'Shared original questions are managed through the import' using errcode = '42501';
  end if;
  delete from public.user_question_favorites where question_id = target_question;
  delete from public.user_question_stats where question_id = target_question;
  delete from public.questions where id = target_question;
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exam-originals', 'exam-originals', false, 10485760, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = false,
 file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- The restrictive policies take precedence over any legacy broad grants.
create policy exam_originals_anon_guard on storage.objects as restrictive for all to anon
  using (bucket_id <> 'exam-originals') with check (bucket_id <> 'exam-originals');
create policy exam_originals_read_guard on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'exam-originals' or ((select public.current_group_profile()) is not null and (
    (select public.current_group_profile()) = 1 or exists (
      select 1 from public.questions as question
      where question.exam_metadata ->> 'review' in ('official', 'checked')
        and ((question.exam_metadata -> 'images') ? objects.name
          or (question.exam_metadata -> 'groupImages') ? objects.name)
    )
  )));
create policy exam_originals_upload_guard on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'exam-originals' or (
    (select public.current_group_profile()) = 1
    and name ~ '^import/[0-9a-f]{64}/[a-zA-Z0-9_-]+\.(png|jpe?g|webp)$'
  ));
create policy exam_originals_update_guard on storage.objects as restrictive for update to authenticated
  using (bucket_id <> 'exam-originals') with check (bucket_id <> 'exam-originals');
create policy exam_originals_delete_guard on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'exam-originals');
create policy exam_originals_read on storage.objects for select to authenticated
  using (bucket_id = 'exam-originals');
create policy exam_originals_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'exam-originals');

create function public.exam_import_storage_ready()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce(public.current_group_profile() = 1, false)
    and exists (select 1 from storage.buckets where id = 'exam-originals' and not public);
$$;
revoke all on function public.exam_import_storage_ready() from public, anon, authenticated;
grant execute on function public.exam_import_storage_ready() to authenticated;

create function public.import_exam_package(definition jsonb, items jsonb)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  package_key text := definition ->> 'key';
  old_definition jsonb;
  stored_definition jsonb;
  source jsonb;
  item jsonb;
  image_path text;
  mapped public.questions;
  inserted integer := 0;
  changed integer;
begin
  if not public.exam_import_storage_ready() then
    raise exception 'Administrator and private exam storage required' using errcode = '42501';
  end if;
  if package_key is null or package_key !~ '^[a-z0-9][a-z0-9_-]{0,99}$'
    or coalesce(definition ->> 'part', '') not in ('AP1', 'AP2')
    or coalesce(definition ->> 'term', '') = ''
    or coalesce(definition ->> 'year', '') !~ '^[0-9]{4}$'
    or jsonb_typeof(items) is distinct from 'array'
    or jsonb_typeof(definition -> 'sections') is distinct from 'array' or jsonb_array_length(definition -> 'sections') = 0
    or jsonb_typeof(definition -> 'files') is distinct from 'array' or jsonb_array_length(definition -> 'files') = 0 then
    raise exception 'Invalid exam package';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(package_key, 0));
  select exam_sets.definition into old_definition from public.exam_sets where set_key = package_key;
  if old_definition is null and jsonb_array_length(items) = 0 then
    raise exception 'An initial package must include questions';
  end if;
  if old_definition is not null and (
    (old_definition ->> 'year', old_definition ->> 'term', old_definition ->> 'part')
    is distinct from (definition ->> 'year', definition ->> 'term', definition ->> 'part')
  ) then
    raise exception 'Exam identity belongs to a different edition';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(coalesce(old_definition -> 'files', '[]')) as old_file
    join jsonb_array_elements(definition -> 'files') as new_file
      on old_file.value ->> 'name' = new_file.value ->> 'name'
    where old_file.value ->> 'sha256' is distinct from new_file.value ->> 'sha256'
       or old_file.value ->> 'pages' is distinct from new_file.value ->> 'pages'
  ) then
    raise exception 'An existing PDF name refers to a different file';
  end if;

  -- A new delivery can cover one area. Keep all existing sources and areas
  -- that are absent from this delivery, under the same advisory lock.
  select definition || jsonb_build_object(
    'complete', coalesce((old_definition ->> 'complete')::boolean, false)
                 or coalesce((definition ->> 'complete')::boolean, false),
    'files', (
      select coalesce(jsonb_agg(coalesce(previous.value, incoming.value)
                               order by coalesce(previous.position, 9223372036854775807), incoming.position), '[]'::jsonb)
      from jsonb_array_elements(coalesce(old_definition -> 'files', '[]')) with ordinality as previous(value, position)
      full join jsonb_array_elements(definition -> 'files') with ordinality as incoming(value, position)
        on previous.value ->> 'name' = incoming.value ->> 'name'
    ),
    'sections', (
      select coalesce(jsonb_agg(
        case when previous.value -> 'confirmed' = 'true'::jsonb
               and coalesce(incoming.value -> 'confirmed', 'false'::jsonb) <> 'true'::jsonb
          then previous.value else coalesce(incoming.value, previous.value) end
        order by coalesce(previous.position, 9223372036854775807), incoming.position), '[]'::jsonb)
      from jsonb_array_elements(coalesce(old_definition -> 'sections', '[]')) with ordinality as previous(value, position)
      full join jsonb_array_elements(definition -> 'sections') with ordinality as incoming(value, position)
        on previous.value ->> 'area' = incoming.value ->> 'area'
    )
  ) into stored_definition;
  insert into public.exam_sets values (package_key, stored_definition)
    on conflict (set_key) do update set definition = excluded.definition;

  for source in select value from jsonb_array_elements(definition -> 'files') loop
    insert into public.exam_source_files values (source ->> 'sha256', package_key)
      on conflict (sha256) do nothing;
    if not exists (
      select 1 from public.exam_source_files where sha256 = source ->> 'sha256' and set_key = package_key
    ) then
      raise exception 'PDF already belongs to a different edition';
    end if;
  end loop;

  for item in select value from jsonb_array_elements(items) loop
    if coalesce(item ->> 'review', '') not in ('official', 'checked', 'pending')
      or coalesce(item ->> 'area', '') not in ('ap1', 'design', 'analysis', 'wiso', 'work')
      or coalesce(item ->> 'type', '') not in ('multiple_choice', 'calculation', 'open')
      or coalesce(item ->> 'number', '') = '' or coalesce(item ->> 'text', '') = ''
      or jsonb_typeof(item -> 'topics') is distinct from 'array' or jsonb_array_length(item -> 'topics') = 0
      or (item ->> 'review' <> 'pending' and coalesce((item ->> 'points')::numeric, 0) <= 0)
      or coalesce((item ->> 'order')::integer, 0) <= 0
      or coalesce((item ->> 'page')::integer, 0) <= 0
      or not exists (select 1 from jsonb_array_elements(definition -> 'files') as files
        where files.value ->> 'name' = item ->> 'file' and (item ->> 'page')::integer <= (files.value ->> 'pages')::integer)
      or not exists (select 1 from jsonb_array_elements(definition -> 'sections') as sections
        where sections.value ->> 'area' = item ->> 'area')
    then
      raise exception 'Invalid question metadata';
    end if;

    if item ->> 'review' <> 'pending' and (
      coalesce(item ->> 'reviewReference', '') = '' or coalesce(item ->> 'explanation', '') = ''
      or (item ->> 'type' = 'multiple_choice' and (
        jsonb_typeof(item -> 'options') is distinct from 'array'
        or jsonb_array_length(item -> 'options') < 2
        or coalesce((item ->> 'correctIndex')::integer, -1) < 0
        or (item ->> 'correctIndex')::integer >= jsonb_array_length(item -> 'options')
        or (item ->> 'review' = 'official' and coalesce(item ->> 'correctKey', item ->> 'correctLetter') is distinct from
          coalesce(item -> 'optionKeys' ->> ((item ->> 'correctIndex')::integer), chr(65 + (item ->> 'correctIndex')::integer)))
      ))
      or (item ->> 'type' = 'calculation' and (
        jsonb_typeof(item -> 'value') is distinct from 'number'
        or coalesce((item ->> 'tolerance')::numeric, -1) < 0
        or jsonb_typeof(item -> 'unit') is distinct from 'string'
      ))
    ) then
      raise exception 'Verified question is missing a valid answer key';
    end if;

    for image_path in select value from jsonb_array_elements_text(coalesce(item -> 'images', '[]') || coalesce(item -> 'groupImages', '[]')) loop
      if image_path !~ '^import/[0-9a-f]{64}/[a-zA-Z0-9_-]+\.(png|jpe?g|webp)$'
        or not exists (select 1 from storage.objects where bucket_id = 'exam-originals' and name = image_path) then
        raise exception 'Private attachment missing: %', image_path;
      end if;
    end loop;

    select * into mapped from jsonb_populate_record(null::public.questions, jsonb_build_object(
      'answers', case when jsonb_typeof(item -> 'options') = 'array' then item -> 'options' else '[]'::jsonb end
    ));
    insert into public.questions (text, category, answers, correct_index, question_type,
      correct_value, answer_unit, tolerance, solution_path, stats_correct, stats_wrong, exam_metadata)
    values (item ->> 'text', item -> 'topics' ->> 0, mapped.answers,
      coalesce((item ->> 'correctIndex')::integer, 0), item ->> 'type',
      (item ->> 'value')::numeric, item ->> 'unit', coalesce((item ->> 'tolerance')::numeric, 0),
      item ->> 'explanation', 0, 0,
      (item - array['text','options','correctIndex','value','unit','tolerance','explanation','resolvePending','correctLetter','correctKey'])
        || jsonb_build_object('setKey', package_key, 'year', definition -> 'year', 'term', definition -> 'term'))
    on conflict ((exam_metadata ->> 'setKey'), (exam_metadata ->> 'area'),
      (coalesce(exam_metadata ->> 'variant', '')), (exam_metadata ->> 'number'))
      where exam_metadata ? 'setKey'
    do update set text = excluded.text, category = excluded.category, answers = excluded.answers,
      correct_index = excluded.correct_index, question_type = excluded.question_type,
      correct_value = excluded.correct_value, answer_unit = excluded.answer_unit, tolerance = excluded.tolerance,
      solution_path = excluded.solution_path, exam_metadata = excluded.exam_metadata
    where questions.exam_metadata ->> 'review' = 'pending'
      and item -> 'resolvePending' = 'true'::jsonb
      and excluded.exam_metadata ->> 'review' in ('official', 'checked');
    get diagnostics changed = row_count;
    inserted := inserted + changed;
  end loop;
  return inserted;
end;
$$;
revoke all on function public.import_exam_package(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.import_exam_package(jsonb, jsonb) to authenticated;

commit;
