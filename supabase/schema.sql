-- CycloneSafe / DISASTRON Complete Idempotent Supabase PostgreSQL Migration
-- Target Supabase Project: https://qpjmzqpomsitvdaxjgou.supabase.co
-- Run this entire script in Supabase Dashboard -> SQL Editor.

create extension if not exists "pgcrypto";

-- =====================================================================
-- 0. REUSABLE TRIGGER FUNCTION FOR AUTOMATIC updated_at TIMESTAMPS
-- =====================================================================
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- =====================================================================
-- 1. PROFILES TABLE
-- =====================================================================
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null,
  phone_number text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles add column if not exists created_at timestamptz not null default now();
alter table public.profiles add column if not exists updated_at timestamptz not null default now();

alter table public.profiles enable row level security;

drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

drop policy if exists "Users can delete own profile" on public.profiles;
create policy "Users can delete own profile"
  on public.profiles for delete
  to authenticated
  using (auth.uid() = id);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- =====================================================================
-- 2. MODULE 1: FAMILY MEMBERS TABLE (public.family_members)
-- =====================================================================
create table if not exists public.family_members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  relationship text not null,
  phone text not null,
  blood_group text default '',
  status text not null default 'Safe',
  notes text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'family_members' and column_name = 'safety_status'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'family_members' and column_name = 'status'
  ) then
    alter table public.family_members rename column safety_status to status;
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'family_members' and column_name = 'medical_notes'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'family_members' and column_name = 'notes'
  ) then
    alter table public.family_members rename column medical_notes to notes;
  end if;
end $$;

alter table public.family_members add column if not exists blood_group text default '';
alter table public.family_members add column if not exists status text not null default 'Safe';
alter table public.family_members add column if not exists notes text default '';
alter table public.family_members add column if not exists created_at timestamptz not null default now();
alter table public.family_members add column if not exists updated_at timestamptz not null default now();

alter table public.family_members enable row level security;

drop policy if exists "Users can select own family members" on public.family_members;
create policy "Users can select own family members"
  on public.family_members for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own family members" on public.family_members;
create policy "Users can insert own family members"
  on public.family_members for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own family members" on public.family_members;
create policy "Users can update own family members"
  on public.family_members for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own family members" on public.family_members;
create policy "Users can delete own family members"
  on public.family_members for delete
  to authenticated
  using (auth.uid() = user_id);

drop trigger if exists trg_family_members_updated_at on public.family_members;
create trigger trg_family_members_updated_at
  before update on public.family_members
  for each row execute function public.set_updated_at();

-- =====================================================================
-- 3. MODULE 2: EMERGENCY CONTACTS TABLE (public.emergency_contacts)
-- =====================================================================
create table if not exists public.emergency_contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  contact_name text not null,
  relationship text not null,
  phone text not null,
  email text default '',
  priority integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'emergency_contacts' and column_name = 'name'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'emergency_contacts' and column_name = 'contact_name'
  ) then
    alter table public.emergency_contacts rename column name to contact_name;
  end if;
end $$;

alter table public.emergency_contacts add column if not exists contact_name text not null default '';
alter table public.emergency_contacts add column if not exists relationship text not null default '';
alter table public.emergency_contacts add column if not exists phone text not null default '';
alter table public.emergency_contacts add column if not exists email text default '';
alter table public.emergency_contacts add column if not exists priority integer not null default 1;
alter table public.emergency_contacts add column if not exists created_at timestamptz not null default now();
alter table public.emergency_contacts add column if not exists updated_at timestamptz not null default now();

alter table public.emergency_contacts enable row level security;

drop policy if exists "Users can select own emergency contacts" on public.emergency_contacts;
create policy "Users can select own emergency contacts"
  on public.emergency_contacts for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own emergency contacts" on public.emergency_contacts;
create policy "Users can insert own emergency contacts"
  on public.emergency_contacts for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own emergency contacts" on public.emergency_contacts;
create policy "Users can update own emergency contacts"
  on public.emergency_contacts for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own emergency contacts" on public.emergency_contacts;
create policy "Users can delete own emergency contacts"
  on public.emergency_contacts for delete
  to authenticated
  using (auth.uid() = user_id);

drop trigger if exists trg_emergency_contacts_updated_at on public.emergency_contacts;
create trigger trg_emergency_contacts_updated_at
  before update on public.emergency_contacts
  for each row execute function public.set_updated_at();

-- =====================================================================
-- 4. MODULE 3: DISASTER REPORTS TABLE (public.disaster_reports)
-- =====================================================================
create table if not exists public.disaster_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  disaster_category text not null,
  locality text default '',
  description text not null,
  latitude double precision not null,
  longitude double precision not null,
  incident_photo_url text default '',
  incident_photo_path text default '',
  status text not null default 'SUBMITTED',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'disaster_reports' and column_name = 'category'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'disaster_reports' and column_name = 'disaster_category'
  ) then
    alter table public.disaster_reports rename column category to disaster_category;
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'disaster_reports' and column_name = 'location_label'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'disaster_reports' and column_name = 'locality'
  ) then
    alter table public.disaster_reports rename column location_label to locality;
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'disaster_reports' and column_name = 'image_url'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'disaster_reports' and column_name = 'incident_photo_url'
  ) then
    alter table public.disaster_reports rename column image_url to incident_photo_url;
  end if;
end $$;

alter table public.disaster_reports add column if not exists disaster_category text not null default 'Other';
alter table public.disaster_reports add column if not exists locality text default '';
alter table public.disaster_reports add column if not exists incident_photo_url text default '';
alter table public.disaster_reports add column if not exists incident_photo_path text default '';
alter table public.disaster_reports add column if not exists status text not null default 'SUBMITTED';
alter table public.disaster_reports add column if not exists created_at timestamptz not null default now();
alter table public.disaster_reports add column if not exists updated_at timestamptz not null default now();

alter table public.disaster_reports enable row level security;

drop policy if exists "Users can select own disaster reports" on public.disaster_reports;
drop policy if exists "Authenticated users can view community disaster reports"
  on public.disaster_reports;
create policy "Authenticated users can view community disaster reports"
  on public.disaster_reports for select
  to authenticated
  using (true);

drop policy if exists "Users can insert own disaster reports" on public.disaster_reports;
create policy "Users can insert own disaster reports"
  on public.disaster_reports for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own disaster reports" on public.disaster_reports;
create policy "Users can update own disaster reports"
  on public.disaster_reports for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own disaster reports" on public.disaster_reports;
create policy "Users can delete own disaster reports"
  on public.disaster_reports for delete
  to authenticated
  using (auth.uid() = user_id);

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

drop trigger if exists trg_disaster_reports_updated_at on public.disaster_reports;
create trigger trg_disaster_reports_updated_at
  before update on public.disaster_reports
  for each row execute function public.set_updated_at();

-- =====================================================================
-- 5. MODULE 4: SOS ALERTS TABLE (public.sos_alerts)
-- =====================================================================
create table if not exists public.sos_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  emergency_type text not null,
  emergency_details text not null,
  latitude double precision,
  longitude double precision,
  location text default '',
  location_source text not null default 'fresh',
  location_updated_at timestamptz,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sos_alerts_location_source_values_check
    check (location_source in ('fresh', 'last_known', 'unavailable')),
  constraint sos_alerts_coordinate_pair_check
    check ((latitude is null) = (longitude is null)),
  constraint sos_alerts_location_source_coordinates_check
    check ((location_source = 'unavailable') = (latitude is null))
);

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'sos_alerts' and column_name = 'alert_type'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'sos_alerts' and column_name = 'emergency_type'
  ) then
    alter table public.sos_alerts rename column alert_type to emergency_type;
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'sos_alerts' and column_name = 'alert_message'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'sos_alerts' and column_name = 'emergency_details'
  ) then
    alter table public.sos_alerts rename column alert_message to emergency_details;
  end if;
end $$;

alter table public.sos_alerts add column if not exists emergency_type text not null default 'Medical Emergency';
alter table public.sos_alerts add column if not exists emergency_details text not null default '';
alter table public.sos_alerts add column if not exists location text default '';
alter table public.sos_alerts alter column latitude drop not null;
alter table public.sos_alerts alter column longitude drop not null;
alter table public.sos_alerts add column if not exists location_source text not null default 'fresh'
  constraint sos_alerts_location_source_values_check
  check (location_source in ('fresh', 'last_known', 'unavailable'));
alter table public.sos_alerts add column if not exists location_updated_at timestamptz;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'sos_alerts_location_source_values_check'
      and conrelid = 'public.sos_alerts'::regclass
  ) then
    alter table public.sos_alerts
      add constraint sos_alerts_location_source_values_check
      check (location_source in ('fresh', 'last_known', 'unavailable'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'sos_alerts_coordinate_pair_check'
      and conrelid = 'public.sos_alerts'::regclass
  ) then
    alter table public.sos_alerts
      add constraint sos_alerts_coordinate_pair_check
      check ((latitude is null) = (longitude is null));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'sos_alerts_location_source_coordinates_check'
      and conrelid = 'public.sos_alerts'::regclass
  ) then
    alter table public.sos_alerts
      add constraint sos_alerts_location_source_coordinates_check
      check ((location_source = 'unavailable') = (latitude is null));
  end if;
end $$;
alter table public.sos_alerts add column if not exists status text not null default 'ACTIVE';
alter table public.sos_alerts add column if not exists created_at timestamptz not null default now();
alter table public.sos_alerts add column if not exists updated_at timestamptz not null default now();

alter table public.sos_alerts enable row level security;

drop policy if exists "Users can select own sos alerts" on public.sos_alerts;
create policy "Users can select own sos alerts"
  on public.sos_alerts for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own sos alerts" on public.sos_alerts;
create policy "Users can insert own sos alerts"
  on public.sos_alerts for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own sos alerts" on public.sos_alerts;
create policy "Users can update own sos alerts"
  on public.sos_alerts for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own sos alerts" on public.sos_alerts;
create policy "Users can delete own sos alerts"
  on public.sos_alerts for delete
  to authenticated
  using (auth.uid() = user_id);

drop trigger if exists trg_sos_alerts_updated_at on public.sos_alerts;
create trigger trg_sos_alerts_updated_at
  before update on public.sos_alerts
  for each row execute function public.set_updated_at();

create table if not exists public.sos_notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid not null references public.sos_alerts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  contact_id uuid not null references public.emergency_contacts(id) on delete cascade,
  contact_name text not null,
  phone text not null,
  sms_status text not null default 'sending'
    check (sms_status in ('sending', 'sent', 'failed')),
  sms_error text,
  sms_sid text,
  call_status text not null default 'sending'
    check (call_status in ('sending', 'sent', 'failed')),
  call_error text,
  call_sid text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (alert_id, contact_id)
);

alter table public.sos_notification_deliveries enable row level security;
revoke all on public.sos_notification_deliveries from anon, authenticated;
grant all on public.sos_notification_deliveries to service_role;

create table if not exists public.sos_alert_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_alert_at timestamptz not null
);

alter table public.sos_alert_rate_limits enable row level security;
revoke all on public.sos_alert_rate_limits from anon, authenticated;
grant all on public.sos_alert_rate_limits to service_role;

insert into public.sos_alert_rate_limits (user_id, last_alert_at)
select user_id, max(created_at)
from public.sos_alerts
group by user_id
on conflict (user_id) do update
  set last_alert_at = greatest(
    public.sos_alert_rate_limits.last_alert_at,
    excluded.last_alert_at
  );

drop trigger if exists trg_sos_notification_deliveries_updated_at
  on public.sos_notification_deliveries;
create trigger trg_sos_notification_deliveries_updated_at
  before update on public.sos_notification_deliveries
  for each row execute function public.set_updated_at();

create or replace function public.enforce_sos_alert_cooldown()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  claimed_at timestamptz := clock_timestamp();
begin
  if auth.role() is distinct from 'service_role'
    and auth.uid() is distinct from new.user_id then
    raise exception 'not authorized';
  end if;

  insert into public.sos_alert_rate_limits (user_id, last_alert_at)
  values (new.user_id, claimed_at)
  on conflict (user_id) do update
    set last_alert_at = excluded.last_alert_at
    where public.sos_alert_rate_limits.last_alert_at
      <= excluded.last_alert_at - interval '1 minute'
  returning last_alert_at into claimed_at;

  if not found then
    raise exception 'SOS_RATE_LIMIT';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_sos_alert_cooldown()
  from public, anon, authenticated;

drop trigger if exists trg_sos_alerts_rate_limit on public.sos_alerts;
create trigger trg_sos_alerts_rate_limit
  before insert on public.sos_alerts
  for each row execute function public.enforce_sos_alert_cooldown();

drop function if exists public.create_sos_alert_with_cooldown(
  uuid, text, text, double precision, double precision, text
);

create or replace function public.create_sos_alert_with_cooldown(
  p_user_id uuid,
  p_emergency_type text,
  p_emergency_details text,
  p_latitude double precision,
  p_longitude double precision,
  p_location text,
  p_location_source text,
  p_location_updated_at timestamptz
)
returns setof public.sos_alerts
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'not authorized';
  end if;

  return query
    insert into public.sos_alerts (
      user_id,
      emergency_type,
      emergency_details,
      latitude,
      longitude,
      location,
      location_source,
      location_updated_at,
      status,
      updated_at
    )
    values (
      p_user_id,
      p_emergency_type,
      p_emergency_details,
      p_latitude,
      p_longitude,
      p_location,
      p_location_source,
      p_location_updated_at,
      'ACTIVE',
      clock_timestamp()
    )
    returning *;
end;
$$;

revoke all on function public.create_sos_alert_with_cooldown(
  uuid, text, text, double precision, double precision, text, text, timestamptz
) from public, anon, authenticated;
grant execute on function public.create_sos_alert_with_cooldown(
  uuid, text, text, double precision, double precision, text, text, timestamptz
) to service_role;

-- =====================================================================
-- 6. USER SETTINGS TABLE (public.user_settings)
-- =====================================================================
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  region_mode text not null default 'IN',
  weather_unit text not null default 'celsius',
  sos_auto_share_location boolean not null default true,
  alert_notifications_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.user_settings add column if not exists created_at timestamptz not null default now();
alter table public.user_settings add column if not exists updated_at timestamptz not null default now();

alter table public.user_settings enable row level security;

drop policy if exists "Users can select own settings" on public.user_settings;
create policy "Users can select own settings"
  on public.user_settings for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own settings" on public.user_settings;
create policy "Users can insert own settings"
  on public.user_settings for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own settings" on public.user_settings;
create policy "Users can update own settings"
  on public.user_settings for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own settings" on public.user_settings;
create policy "Users can delete own settings"
  on public.user_settings for delete
  to authenticated
  using (auth.uid() = user_id);

drop trigger if exists trg_user_settings_updated_at on public.user_settings;
create trigger trg_user_settings_updated_at
  before update on public.user_settings
  for each row execute function public.set_updated_at();

-- =====================================================================
-- 7. MODULE 5: STORAGE BUCKET (disaster-reports) & STORAGE RLS POLICIES
-- =====================================================================
insert into storage.buckets (id, name, public)
values ('disaster-reports', 'disaster-reports', false)
on conflict (id) do update set public = false;

drop policy if exists "Authenticated users can upload disaster report photos" on storage.objects;
create policy "Authenticated users can upload disaster report photos"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'disaster-reports'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Authenticated users can view own disaster report photos" on storage.objects;
create policy "Authenticated users can view own disaster report photos"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'disaster-reports'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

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

drop policy if exists "Authenticated users can update own disaster report photos" on storage.objects;
create policy "Authenticated users can update own disaster report photos"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'disaster-reports'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'disaster-reports'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Authenticated users can delete own disaster report photos" on storage.objects;
create policy "Authenticated users can delete own disaster report photos"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'disaster-reports'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- =====================================================================
-- 8. MODULE 6 & 9: SCHEMA/TABLE PRIVILEGES & POSTGREST SCHEMA RELOAD
-- =====================================================================
-- =====================================================================
-- 8A. FAMILY ACCOUNT LINKS & REALTIME SAFETY STATUS
-- =====================================================================
create table if not exists public.family_groups (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.family_group_members (
  group_id uuid not null references public.family_groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  relationship text not null,
  blood_group text not null default '',
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id),
  unique (user_id)
);

create table if not exists public.family_link_requests (
  id uuid primary key default gen_random_uuid(),
  inviter_id uuid not null references public.profiles(id) on delete cascade,
  invitee_id uuid not null references public.profiles(id) on delete cascade,
  inviter_name text not null,
  inviter_phone text not null default '',
  relationship text not null,
  blood_group text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (inviter_id <> invitee_id)
);

create unique index if not exists family_link_requests_one_pending_pair
  on public.family_link_requests (inviter_id, invitee_id)
  where status = 'pending';

create index if not exists family_link_requests_invitee_pending
  on public.family_link_requests (invitee_id, created_at desc)
  where status = 'pending';

create table if not exists public.family_member_safety_status (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  status text not null default 'NOT_UPDATED'
    check (status in ('SAFE', 'NEED_ASSISTANCE', 'EMERGENCY', 'NOT_UPDATED')),
  updated_at timestamptz not null default now()
);

insert into public.family_member_safety_status (user_id)
select id from public.profiles
on conflict (user_id) do nothing;

alter table public.family_groups enable row level security;
alter table public.family_group_members enable row level security;
alter table public.family_link_requests enable row level security;
alter table public.family_member_safety_status enable row level security;

create or replace function public.is_family_group_member(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.family_group_members m
    where m.group_id = p_group_id
      and m.user_id = auth.uid()
  );
$$;

create or replace function public.shares_family_group_with(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select auth.uid() is not null and (
    p_user_id = auth.uid()
    or exists (
      select 1
      from public.family_group_members viewer
      join public.family_group_members target
        on target.group_id = viewer.group_id
      where viewer.user_id = auth.uid()
        and target.user_id = p_user_id
    )
  );
$$;

revoke all on function public.is_family_group_member(uuid) from public, anon;
revoke all on function public.shares_family_group_with(uuid) from public, anon;
grant execute on function public.is_family_group_member(uuid) to authenticated;
grant execute on function public.shares_family_group_with(uuid) to authenticated;

drop policy if exists "Family members can view shared profiles" on public.profiles;
create policy "Family members can view shared profiles"
  on public.profiles for select
  to authenticated
  using (public.shares_family_group_with(id));

drop policy if exists "Family members can view their group memberships"
  on public.family_group_members;
create policy "Family members can view their group memberships"
  on public.family_group_members for select
  to authenticated
  using (public.is_family_group_member(group_id));

drop policy if exists "Family members can view their groups" on public.family_groups;
create policy "Family members can view their groups"
  on public.family_groups for select
  to authenticated
  using (public.is_family_group_member(id));

drop policy if exists "Users can view their family link requests"
  on public.family_link_requests;
create policy "Users can view their family link requests"
  on public.family_link_requests for select
  to authenticated
  using (auth.uid() = inviter_id or auth.uid() = invitee_id);

drop policy if exists "Family can view shared safety statuses"
  on public.family_member_safety_status;
create policy "Family can view shared safety statuses"
  on public.family_member_safety_status for select
  to authenticated
  using (public.shares_family_group_with(user_id));

drop policy if exists "Users can insert their own safety status"
  on public.family_member_safety_status;
create policy "Users can insert their own safety status"
  on public.family_member_safety_status for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own safety status"
  on public.family_member_safety_status;
create policy "Users can update their own safety status"
  on public.family_member_safety_status for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop trigger if exists trg_family_link_requests_updated_at
  on public.family_link_requests;
create trigger trg_family_link_requests_updated_at
  before update on public.family_link_requests
  for each row execute function public.set_updated_at();

drop trigger if exists trg_family_member_safety_status_updated_at
  on public.family_member_safety_status;
create trigger trg_family_member_safety_status_updated_at
  before update on public.family_member_safety_status
  for each row execute function public.set_updated_at();

create or replace function public.request_family_link(
  p_phone text,
  p_relationship text,
  p_blood_group text default ''
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  requester_id uuid := auth.uid();
  matched_user_id uuid;
  matched_count integer;
  requester_name text;
  requester_phone text;
  requester_group_id uuid;
  request_id uuid;
  normalized_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
begin
  if requester_id is null then
    raise exception 'Sign in before requesting a family link.';
  end if;
  if length(normalized_phone) < 7 or nullif(trim(p_relationship), '') is null then
    raise exception 'Enter a valid registered phone number and relationship.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(requester_id::text, 0));

  select count(*)
    into matched_count
  from public.profiles p
  where regexp_replace(coalesce(p.phone_number, ''), '[^0-9]', '', 'g') = normalized_phone;

  if matched_count = 0 then
    raise exception 'No CycloneSafe account uses that phone number.';
  elsif matched_count > 1 then
    raise exception 'That phone number matches multiple accounts. Ask the family member to update their profile phone number.';
  end if;

  select p.id
    into matched_user_id
  from public.profiles p
  where regexp_replace(coalesce(p.phone_number, ''), '[^0-9]', '', 'g') = normalized_phone;

  if matched_user_id = requester_id then
    raise exception 'You cannot add your own account to your family group.';
  end if;

  select p.full_name, p.phone_number
    into requester_name, requester_phone
  from public.profiles p
  where p.id = requester_id;

  if requester_name is null then
    raise exception 'Your CycloneSafe profile is not ready. Sign out and sign in again.';
  end if;

  select m.group_id
    into requester_group_id
  from public.family_group_members m
  where m.user_id = requester_id;

  if requester_group_id is null then
    insert into public.family_groups (created_by)
    values (requester_id)
    returning id into requester_group_id;

    insert into public.family_group_members (group_id, user_id, relationship)
    values (requester_group_id, requester_id, 'Self')
    on conflict (user_id) do nothing;
  end if;

  if exists (
    select 1
    from public.family_group_members m
    where m.group_id = requester_group_id
      and m.user_id = matched_user_id
  ) then
    raise exception 'This account is already in your family group.';
  end if;

  select r.id
    into request_id
  from public.family_link_requests r
  where r.inviter_id = requester_id
    and r.invitee_id = matched_user_id
    and r.status = 'pending';

  if request_id is not null then
    return request_id;
  end if;

  insert into public.family_link_requests (
    inviter_id,
    invitee_id,
    inviter_name,
    inviter_phone,
    relationship,
    blood_group
  )
  values (
    requester_id,
    matched_user_id,
    requester_name,
    coalesce(requester_phone, ''),
    trim(p_relationship),
    coalesce(trim(p_blood_group), '')
  )
  returning id into request_id;

  return request_id;
end;
$$;

create or replace function public.respond_to_family_link_request(
  p_request_id uuid,
  p_accept boolean
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  request_row public.family_link_requests%rowtype;
  inviter_group_id uuid;
  invitee_group_id uuid;
  selected_group_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in before responding to a family link request.';
  end if;

  select *
    into request_row
  from public.family_link_requests r
  where r.id = p_request_id
    and r.invitee_id = auth.uid()
    and r.status = 'pending'
  for update;

  if not found then
    raise exception 'This family link request is no longer pending.';
  end if;

  if not p_accept then
    update public.family_link_requests
      set status = 'rejected'
    where id = p_request_id;
    return;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(least(request_row.inviter_id::text, request_row.invitee_id::text), 0)
  );
  perform pg_advisory_xact_lock(
    hashtextextended(greatest(request_row.inviter_id::text, request_row.invitee_id::text), 0)
  );

  select m.group_id into inviter_group_id
  from public.family_group_members m
  where m.user_id = request_row.inviter_id;

  select m.group_id into invitee_group_id
  from public.family_group_members m
  where m.user_id = request_row.invitee_id;

  selected_group_id := coalesce(inviter_group_id, invitee_group_id);

  if selected_group_id is null then
    insert into public.family_groups (created_by)
    values (request_row.inviter_id)
    returning id into selected_group_id;
  end if;

  if invitee_group_id is not null and invitee_group_id <> selected_group_id then
    update public.family_group_members
      set group_id = selected_group_id
    where group_id = invitee_group_id;
    delete from public.family_groups
    where id = invitee_group_id;
  end if;

  insert into public.family_group_members (group_id, user_id, relationship)
  values (selected_group_id, request_row.inviter_id, 'Self')
  on conflict (user_id) do update
    set group_id = excluded.group_id;

  insert into public.family_group_members (
    group_id,
    user_id,
    relationship,
    blood_group
  )
  values (
    selected_group_id,
    request_row.invitee_id,
    request_row.relationship,
    request_row.blood_group
  )
  on conflict (user_id) do update
    set group_id = excluded.group_id,
        relationship = excluded.relationship,
        blood_group = excluded.blood_group;

  insert into public.family_member_safety_status (user_id)
  values (request_row.inviter_id), (request_row.invitee_id)
  on conflict (user_id) do nothing;

  update public.family_link_requests
    set status = 'accepted'
  where id = p_request_id;
end;
$$;

revoke all on function public.request_family_link(text, text, text)
  from public, anon;
revoke all on function public.respond_to_family_link_request(uuid, boolean)
  from public, anon;
grant execute on function public.request_family_link(text, text, text)
  to authenticated;
grant execute on function public.respond_to_family_link_request(uuid, boolean)
  to authenticated;

revoke all on table public.family_groups from anon, authenticated;
revoke all on table public.family_group_members from anon, authenticated;
revoke all on table public.family_link_requests from anon, authenticated;
revoke all on table public.family_member_safety_status from anon, authenticated;
grant select on table public.family_groups to authenticated;
grant select on table public.family_group_members to authenticated;
grant select on table public.family_link_requests to authenticated;
grant select, insert, update on table public.family_member_safety_status
  to authenticated;

do $$
declare
  table_name text;
begin
  if exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) then
    foreach table_name in array array[
      'disaster_reports',
      'family_group_members',
      'family_link_requests',
      'family_member_safety_status'
    ]
    loop
      if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = table_name
      ) then
        execute format(
          'alter publication supabase_realtime add table public.%I',
          table_name
        );
      end if;
    end loop;
  end if;
end $$;

grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.profiles to authenticated;
grant select on table public.profiles to service_role;
grant select, insert, update, delete on table public.family_members to authenticated;
grant select, insert, update, delete on table public.emergency_contacts to authenticated;
grant select, insert, update, delete on table public.disaster_reports to authenticated;
grant select, insert, update, delete on table public.sos_alerts to authenticated;
grant select, insert, update, delete on table public.user_settings to authenticated;

notify pgrst, 'reload schema';
