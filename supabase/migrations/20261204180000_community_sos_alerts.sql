-- Community SOS uses a safe projection instead of making precise SOS rows public.

alter table public.push_devices
  add column if not exists community_enabled boolean not null default false;

alter table public.sos_push_notification_deliveries
  add column if not exists notification_type text not null default 'family'
    check (notification_type in ('family', 'community'));

alter table public.sos_push_notification_deliveries
  drop constraint if exists sos_push_delivery_alert_device_unique;

alter table public.sos_push_notification_deliveries
  drop constraint if exists sos_push_delivery_alert_device_type_unique;

alter table public.sos_push_notification_deliveries
  add constraint sos_push_delivery_alert_device_type_unique
  unique (alert_id, device_id, notification_type);

create table if not exists public.community_sos_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  latitude double precision,
  longitude double precision,
  location_updated_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint community_sos_preferences_coordinate_pair_check
    check ((latitude is null) = (longitude is null)),
  constraint community_sos_preferences_coordinate_range_check
    check (
      latitude is null
      or (latitude between -90 and 90 and longitude between -180 and 180)
    ),
  constraint community_sos_preferences_enabled_location_check
    check (not enabled or (latitude is not null and location_updated_at is not null))
);

alter table public.community_sos_preferences enable row level security;
revoke all on public.community_sos_preferences from public, anon, authenticated;
grant all on public.community_sos_preferences to service_role;

create table if not exists public.community_sos_alerts (
  alert_id uuid primary key references public.sos_alerts(id) on delete cascade,
  emergency_type text not null,
  share_details boolean not null default false,
  status text not null default 'ACTIVE'
    check (status in ('ACTIVE', 'HELP_OFFERED', 'RESOLVED', 'CANCELLED')),
  helper_count integer not null default 0 check (helper_count >= 0),
  created_at timestamptz not null,
  updated_at timestamptz not null default now()
);

alter table public.community_sos_alerts enable row level security;
revoke all on public.community_sos_alerts from public, anon;
grant select on public.community_sos_alerts to authenticated;
grant all on public.community_sos_alerts to service_role;

drop policy if exists "Authenticated users can view community SOS alerts"
  on public.community_sos_alerts;
create policy "Authenticated users can view community SOS alerts"
  on public.community_sos_alerts for select
  to authenticated
  using (auth.uid() is not null);

create or replace function public.is_community_sos_reporter(p_alert_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.sos_alerts a
    where a.id = p_alert_id
      and a.user_id = auth.uid()
  );
$$;

create table if not exists public.community_sos_responses (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid not null references public.community_sos_alerts(alert_id) on delete cascade,
  helper_user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'offered' check (status in ('offered', 'withdrawn')),
  responded_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint community_sos_responses_alert_helper_unique
    unique (alert_id, helper_user_id)
);

create index if not exists community_sos_responses_alert_status_idx
  on public.community_sos_responses (alert_id, status);

alter table public.community_sos_responses enable row level security;
revoke all on public.community_sos_responses from public, anon, authenticated;
grant select on public.community_sos_responses to authenticated;
grant all on public.community_sos_responses to service_role;

drop policy if exists "Helpers and reporters can view SOS responses"
  on public.community_sos_responses;
create policy "Helpers and reporters can view SOS responses"
  on public.community_sos_responses for select
  to authenticated
  using (
    auth.uid() = helper_user_id
    or public.is_community_sos_reporter(community_sos_responses.alert_id)
  );

create or replace function public.sync_community_sos_alert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  community_status text;
begin
  community_status := case upper(new.status)
    when 'RESOLVED' then 'RESOLVED'
    when 'CANCELLED' then 'CANCELLED'
    else 'ACTIVE'
  end;

  insert into public.community_sos_alerts (
    alert_id,
    emergency_type,
    share_details,
    status,
    created_at,
    updated_at
  )
  values (
    new.id,
    new.emergency_type,
    false,
    community_status,
    new.created_at,
    now()
  )
  on conflict (alert_id) do update
  set emergency_type = excluded.emergency_type,
      status = excluded.status,
      updated_at = now();

  return new;
end;
$$;

drop trigger if exists trg_sync_community_sos_alert on public.sos_alerts;
create trigger trg_sync_community_sos_alert
  after insert or update of status on public.sos_alerts
  for each row execute function public.sync_community_sos_alert();

create or replace function public.sync_community_sos_response_count()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_alert_id uuid := coalesce(new.alert_id, old.alert_id);
  active_count integer;
begin
  select count(*)::integer
    into active_count
  from public.community_sos_responses
  where alert_id = target_alert_id
    and status = 'offered';

  update public.community_sos_alerts
  set helper_count = active_count,
      status = case
        when status in ('RESOLVED', 'CANCELLED') then status
        when active_count > 0 then 'HELP_OFFERED'
        else 'ACTIVE'
      end,
      updated_at = now()
  where alert_id = target_alert_id;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sync_community_sos_response_count
  on public.community_sos_responses;
create trigger trg_sync_community_sos_response_count
  after insert or update or delete on public.community_sos_responses
  for each row execute function public.sync_community_sos_response_count();

insert into public.community_sos_alerts (
  alert_id,
  emergency_type,
  share_details,
  status,
  helper_count,
  created_at,
  updated_at
)
select
  a.id,
  a.emergency_type,
  false,
  case
    when upper(a.status) = 'RESOLVED' then 'RESOLVED'
    when upper(a.status) = 'CANCELLED' then 'CANCELLED'
    when coalesce(r.helper_count, 0) > 0 then 'HELP_OFFERED'
    else 'ACTIVE'
  end,
  coalesce(r.helper_count, 0),
  a.created_at,
  now()
from public.sos_alerts a
left join (
  select alert_id, count(*)::integer as helper_count
  from public.community_sos_responses
  where status = 'offered'
  group by alert_id
) r on r.alert_id = a.id
on conflict (alert_id) do nothing;

revoke all on function public.sync_community_sos_alert()
  from public, anon, authenticated;
revoke all on function public.sync_community_sos_response_count()
  from public, anon, authenticated;
revoke all on function public.is_community_sos_reporter(uuid)
  from public, anon;
grant execute on function public.is_community_sos_reporter(uuid)
  to authenticated;

do $$
declare
  table_name text;
begin
  if exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) then
    foreach table_name in array array[
      'community_sos_alerts',
      'community_sos_responses'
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

notify pgrst, 'reload schema';
