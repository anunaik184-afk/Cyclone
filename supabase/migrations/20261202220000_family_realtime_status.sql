-- Family account links and real-time safety status.
-- Apply after the base CycloneSafe schema (profiles and set_updated_at).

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
grant usage on schema public to authenticated;
grant select on table public.profiles to authenticated;

do $$
declare
  table_name text;
begin
  if exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) then
    foreach table_name in array array[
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

notify pgrst, 'reload schema';
