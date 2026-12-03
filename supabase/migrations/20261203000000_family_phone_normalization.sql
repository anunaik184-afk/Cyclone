create or replace function public.normalize_family_phone_number(p_phone text)
returns text
language plpgsql
immutable
set search_path = pg_catalog, public, pg_temp
as $$
declare
  input_value text := trim(coalesce(p_phone, ''));
  digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  has_international_prefix boolean :=
    left(trim(coalesce(p_phone, '')), 1) = '+'
    or left(trim(coalesce(p_phone, '')), 2) = '00';
begin
  if left(input_value, 2) = '00' then
    digits := substring(digits from 3);
  end if;

  if digits = '' then
    return '';
  end if;

  if length(digits) = 13 and left(digits, 3) = '910' then
    return '91' || substring(digits from 4);
  end if;

  if not has_international_prefix then
    if length(digits) = 10 then
      return '91' || digits;
    elsif length(digits) = 11 and left(digits, 1) = '0' then
      return '91' || substring(digits from 2);
    elsif length(digits) = 13 and left(digits, 3) = '091' then
      return substring(digits from 2);
    end if;
  end if;

  return digits;
end;
$$;

revoke all on function public.normalize_family_phone_number(text)
  from public, anon;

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
  request_id uuid;
  normalized_phone text := public.normalize_family_phone_number(p_phone);
begin
  if requester_id is null then
    raise exception 'Sign in before requesting a family link.';
  end if;
  if length(normalized_phone) < 8
    or length(normalized_phone) > 15
    or nullif(trim(p_relationship), '') is null
  then
    raise exception 'Enter a valid registered phone number and relationship.';
  end if;

  select count(*)
    into matched_count
  from public.profiles p
  where public.normalize_family_phone_number(p.phone_number) = normalized_phone;

  if matched_count = 0 then
    raise exception 'No CycloneSafe account uses that phone number.';
  elsif matched_count > 1 then
    raise exception 'That phone number matches multiple accounts. Ask the family member to update their profile phone number.';
  end if;

  select p.id
    into matched_user_id
  from public.profiles p
  where public.normalize_family_phone_number(p.phone_number) = normalized_phone;

  if matched_user_id = requester_id then
    raise exception 'You cannot link your own account.';
  end if;

  select p.full_name, p.phone_number
    into requester_name, requester_phone
  from public.profiles p
  where p.id = requester_id;

  if requester_name is null then
    raise exception 'Your CycloneSafe profile is not ready. Sign out and sign in again.';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(least(requester_id::text, matched_user_id::text), 0)
  );
  perform pg_advisory_xact_lock(
    hashtextextended(greatest(requester_id::text, matched_user_id::text), 0)
  );

  if exists (
    select 1
    from public.family_link_requests r
    where r.status = 'accepted'
      and (
        (r.inviter_id = requester_id and r.invitee_id = matched_user_id)
        or (r.invitee_id = requester_id and r.inviter_id = matched_user_id)
      )
  ) then
    raise exception 'These accounts are already linked.';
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

  if exists (
    select 1
    from public.family_link_requests r
    where r.inviter_id = matched_user_id
      and r.invitee_id = requester_id
      and r.status = 'pending'
  ) then
    raise exception 'This member already sent you a request. Respond to that in-app request.';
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

revoke all on function public.request_family_link(text, text, text)
  from public, anon;
grant execute on function public.request_family_link(text, text, text)
  to authenticated;
