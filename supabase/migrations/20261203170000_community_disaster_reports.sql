-- Authenticated users can read the community feed, while mutations remain
-- restricted by the existing owner-scoped policies.
alter table public.disaster_reports enable row level security;

drop policy if exists "Users can select own disaster reports"
  on public.disaster_reports;
drop policy if exists "Authenticated users can view community disaster reports"
  on public.disaster_reports;
create policy "Authenticated users can view community disaster reports"
  on public.disaster_reports for select
  to authenticated
  using (true);

drop policy if exists "Users can insert own disaster reports"
  on public.disaster_reports;
create policy "Users can insert own disaster reports"
  on public.disaster_reports for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own disaster reports"
  on public.disaster_reports;
create policy "Users can update own disaster reports"
  on public.disaster_reports for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own disaster reports"
  on public.disaster_reports;
create policy "Users can delete own disaster reports"
  on public.disaster_reports for delete
  to authenticated
  using (auth.uid() = user_id);

grant select, insert on table public.disaster_reports to authenticated;

create or replace function public.get_disaster_reporter_names()
returns table (user_id uuid, full_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct profile.id, nullif(btrim(profile.full_name), '')
  from public.profiles as profile
  join public.disaster_reports as report
    on report.user_id = profile.id
  where auth.uid() is not null
    and nullif(btrim(profile.full_name), '') is not null
$$;

revoke all on function public.get_disaster_reporter_names()
  from public, anon, authenticated;
grant execute on function public.get_disaster_reporter_names()
  to authenticated;

drop policy if exists "Authenticated users can view community disaster report photos"
  on storage.objects;
create policy "Authenticated users can view community disaster report photos"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'disaster-reports'
    and exists (
      select 1
      from public.disaster_reports as report
      where report.incident_photo_path = storage.objects.name
    )
  );

do $$
begin
  if not exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) then
    raise exception 'Supabase Realtime publication supabase_realtime is missing.';
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'disaster_reports'
  ) then
    alter publication supabase_realtime add table public.disaster_reports;
  end if;
end $$;

notify pgrst, 'reload schema';
