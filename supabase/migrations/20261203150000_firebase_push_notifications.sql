create table if not exists public.push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  fcm_token text not null,
  enabled boolean not null default true,
  device_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  constraint push_devices_fcm_token_unique unique (fcm_token)
);

create index if not exists push_devices_enabled_user_idx
  on public.push_devices (user_id)
  where enabled = true;

alter table public.push_devices enable row level security;
revoke all on public.push_devices from public, anon, authenticated;
grant select, insert, update, delete on public.push_devices to authenticated;
grant all on public.push_devices to service_role;

drop policy if exists "Users can view own push devices" on public.push_devices;
create policy "Users can view own push devices"
  on public.push_devices for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can register own push devices" on public.push_devices;
create policy "Users can register own push devices"
  on public.push_devices for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own push devices" on public.push_devices;
create policy "Users can update own push devices"
  on public.push_devices for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own push devices" on public.push_devices;
create policy "Users can delete own push devices"
  on public.push_devices for delete
  to authenticated
  using (auth.uid() = user_id);

create table if not exists public.sos_push_notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid not null references public.sos_alerts(id) on delete cascade,
  sender_user_id uuid not null references auth.users(id) on delete cascade,
  recipient_user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid not null references public.push_devices(id) on delete cascade,
  recipient_name text not null default 'Family member',
  device_name text not null default 'Browser',
  status text not null default 'sending'
    check (status in ('sending', 'sent', 'failed')),
  error text,
  fcm_message_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sos_push_delivery_alert_device_unique unique (alert_id, device_id)
);

create index if not exists sos_push_deliveries_sender_alert_idx
  on public.sos_push_notification_deliveries (sender_user_id, alert_id);

alter table public.sos_push_notification_deliveries enable row level security;
revoke all on public.sos_push_notification_deliveries from public, anon, authenticated;
grant all on public.sos_push_notification_deliveries to service_role;
