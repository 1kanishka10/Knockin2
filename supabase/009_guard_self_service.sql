-- Knockin Migration: 009_guard_self_service.sql
-- Safe to run on top of supabase/schema.sql through supabase/008_retention_cleanup.sql.
-- Safe to re-run (idempotent). Does not edit older SQL files.
-- Keeps RLS enabled on every table, zero anon access, and set search_path = '' on
-- every SECURITY DEFINER function.
--
-- Covers:
--   1. Join society as Resident OR Guard (guards do not provide block/flat; secretary approves).
--   2. Approved guards can set and change their own daily shift without the secretary.
--   3. Guard shift cover & swap requests (applies only after target guard accepts;
--      secretary sees all shift changes and request history).
--   4. Off-shift guards have read-only access to all visitors, visits (flat and general),
--      visit_houses, visitor_house_verifications, houses (for flat labels), and visitor
--      photos in storage. All writes, OTP verification, resident contact RPCs, and APIs
--      remain strictly on-shift only.

-- ============================================================================
-- 1. SCHEMA ADDITIONS (safe on existing data)
-- ============================================================================

alter table public.guard_shifts
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists change_note text;

drop trigger if exists guard_shifts_set_updated_at on public.guard_shifts;
create trigger guard_shifts_set_updated_at
  before update on public.guard_shifts
  for each row execute function public.set_updated_at();

-- Table: guard_shift_requests (cover or swap requests between approved guards).
create table if not exists public.guard_shift_requests (
  id uuid primary key default gen_random_uuid(),
  society_id uuid not null references public.societies (id) on delete cascade,
  request_type text not null check (request_type in ('cover', 'swap')),
  requester_guard_id uuid not null,
  target_guard_id uuid not null,
  requester_shift_id uuid references public.guard_shifts (id) on delete set null,
  target_shift_id uuid references public.guard_shifts (id) on delete set null,
  requester_gate_name text not null,
  requester_start_time time not null,
  requester_end_time time not null,
  target_gate_name text,
  target_start_time time,
  target_end_time time,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  note text,
  response_note text,
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint gsr_different_guards_check check (requester_guard_id <> target_guard_id),
  constraint gsr_requester_same_society_fk
    foreign key (requester_guard_id, society_id)
    references public.memberships (user_id, society_id)
    on delete cascade,
  constraint gsr_target_same_society_fk
    foreign key (target_guard_id, society_id)
    references public.memberships (user_id, society_id)
    on delete cascade,
  constraint gsr_swap_target_shift_snapshot_check check (
    request_type = 'cover'
    or (
      target_gate_name is not null
      and target_start_time is not null
      and target_end_time is not null
    )
  ),
  constraint gsr_response_consistency_check check (
    (status = 'pending' and responded_at is null)
    or (status <> 'pending' and responded_at is not null)
  )
);

create index if not exists gsr_society_created_at_idx
  on public.guard_shift_requests (society_id, created_at desc);
create index if not exists gsr_requester_status_idx
  on public.guard_shift_requests (requester_guard_id, status);
create index if not exists gsr_target_status_idx
  on public.guard_shift_requests (target_guard_id, status);

alter table public.guard_shift_requests enable row level security;

revoke all on public.guard_shift_requests from public, anon, authenticated;
grant select on public.guard_shift_requests to authenticated;

drop policy if exists gsr_select_scoped on public.guard_shift_requests;
create policy gsr_select_scoped
  on public.guard_shift_requests
  for select
  to authenticated
  using (
    public.has_approved_role(society_id, 'secretary')
    or requester_guard_id = (select auth.uid())
    or target_guard_id = (select auth.uid())
  );

-- ============================================================================
-- 2. REQUIREMENT 1: JOIN SOCIETY AS RESIDENT OR GUARD
-- ============================================================================

-- Replace previous 7-arg join_society signature so PostgREST resolves cleanly.
drop function if exists public.join_society(text, text, text, text, text, text, integer);

create or replace function public.join_society(
  p_society_name text,
  p_society_code text,
  p_name text,
  p_photo_path text,
  p_block text default null,
  p_flat text default null,
  p_residents_count integer default null,
  p_role text default 'resident'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_society public.societies%rowtype;
  v_existing public.memberships%rowtype;
  v_house_id uuid := null;
  v_membership public.memberships%rowtype;
  v_clean_name text := btrim(coalesce(p_name, ''));
  v_clean_photo text := btrim(coalesce(p_photo_path, ''));
  v_role text := lower(btrim(coalesce(p_role, 'resident')));
  v_block text := null;
  v_flat text := null;
  v_residents_count integer := null;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if v_role not in ('resident', 'guard') then
    raise exception 'Role must be resident or guard';
  end if;

  if btrim(coalesce(p_society_name, '')) = '' or btrim(coalesce(p_society_code, '')) = '' then
    raise exception 'Society name and join code are required';
  end if;

  if v_clean_name = '' then
    raise exception 'Your name is required';
  end if;

  if v_clean_photo = ''
     or position('..' in v_clean_photo) > 0
     or split_part(v_clean_photo, '/', 1) <> 'members'
     or split_part(v_clean_photo, '/', 2) <> v_uid::text then
    raise exception 'A valid personal camera photo is required';
  end if;

  if v_role = 'resident' then
    v_block := upper(btrim(coalesce(p_block, '')));
    v_flat := btrim(coalesce(p_flat, ''));
    if v_block = '' or v_flat = '' then
      raise exception 'Block and flat are required for residents';
    end if;
    if p_residents_count is not null and p_residents_count < 1 then
      raise exception 'Residents count must be at least 1';
    end if;
    v_residents_count := p_residents_count;
  else
    -- Guard applicants never store block, flat, or residents_count.
    v_block := null;
    v_flat := null;
    v_residents_count := null;
    v_house_id := null;
  end if;

  select s.*
    into v_society
  from public.societies s
  where lower(btrim(s.name)) = lower(btrim(p_society_name))
    and upper(btrim(s.code)) = upper(btrim(p_society_code));

  if v_society.id is null then
    raise exception 'No society matched that name and join code';
  end if;

  insert into public.profiles (id, name, photo_path)
  values (v_uid, v_clean_name, v_clean_photo)
  on conflict (id) do update
    set name = excluded.name,
        photo_path = excluded.photo_path;

  select m.*
    into v_existing
  from public.memberships m
  where m.society_id = v_society.id
    and m.user_id = v_uid
  for update;

  if v_existing.id is not null and v_existing.status <> 'rejected' then
    raise exception 'You already have a membership or pending request for this society';
  end if;

  if v_role = 'resident' then
    insert into public.houses (society_id, block, flat)
    values (v_society.id, v_block, v_flat)
    on conflict (society_id, block, flat)
    do update set flat = excluded.flat
    returning id into v_house_id;
  end if;

  if v_existing.id is not null then
    update public.memberships
    set role = v_role,
        house_id = v_house_id,
        residents_count = v_residents_count,
        status = 'pending',
        responded_by = null,
        responded_at = null,
        note = null
    where id = v_existing.id
    returning * into v_membership;
  else
    insert into public.memberships (
      society_id,
      user_id,
      role,
      house_id,
      residents_count,
      status
    )
    values (
      v_society.id,
      v_uid,
      v_role,
      v_house_id,
      v_residents_count,
      'pending'
    )
    returning * into v_membership;
  end if;

  return jsonb_build_object(
    'requestId', v_membership.id,
    'societyId', v_society.id,
    'societyName', v_society.name,
    'role', v_membership.role,
    'applicantName', v_clean_name,
    'photoPath', v_clean_photo,
    'block', v_block,
    'flat', v_flat,
    'residentsCount', v_membership.residents_count,
    'status', v_membership.status,
    'requestedAt', v_membership.created_at
  );
end;
$$;

-- ============================================================================
-- 3. REQUIREMENT 2: GUARD SETS / CHANGES OWN SHIFT WITHOUT SECRETARY
-- ============================================================================

create or replace function public.set_my_guard_shift(
  p_society_id uuid default null,
  p_shift text default null,
  p_gate_name text default 'Main Gate',
  p_shift_start_time time default null,
  p_shift_end_time time default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_society_id uuid;
  v_shift_key text := lower(btrim(coalesce(p_shift, '')));
  v_start_time time;
  v_end_time time;
  v_gate text := coalesce(nullif(btrim(coalesce(p_gate_name, '')), ''), 'Main Gate');
  v_note text;
  v_shift public.guard_shifts%rowtype;
  v_guard_name text;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_society_id is not null then
    select m.society_id
      into v_society_id
    from public.memberships m
    where m.user_id = v_uid
      and m.society_id = p_society_id
      and m.role = 'guard'
      and m.status = 'approved';
  else
    select m.society_id
      into v_society_id
    from public.memberships m
    where m.user_id = v_uid
      and m.role = 'guard'
      and m.status = 'approved'
    order by m.created_at desc
    limit 1;
  end if;

  if v_society_id is null then
    raise exception 'Only an approved guard can set or change their own shift'
      using errcode = '42501';
  end if;

  if v_shift_key <> '' and v_shift_key <> 'custom' then
    case v_shift_key
      when 'morning' then
        v_start_time := '06:00:00'::time;
        v_end_time := '14:00:00'::time;
        v_note := 'Set by guard (morning shift)';
      when 'evening' then
        v_start_time := '14:00:00'::time;
        v_end_time := '22:00:00'::time;
        v_note := 'Set by guard (evening shift)';
      when 'night' then
        v_start_time := '22:00:00'::time;
        v_end_time := '06:00:00'::time;
        v_note := 'Set by guard (night shift)';
      else
        raise exception 'Shift must be morning, evening, night, or custom';
    end case;
  else
    if p_shift_start_time is null or p_shift_end_time is null then
      raise exception 'Provide both shift start time and end time';
    end if;
    if p_shift_start_time = p_shift_end_time then
      raise exception 'Shift start time and end time must be different';
    end if;
    v_start_time := p_shift_start_time;
    v_end_time := p_shift_end_time;
    v_note := 'Set by guard (custom shift)';
  end if;

  delete from public.guard_shifts
  where society_id = v_society_id
    and guard_user_id = v_uid;

  insert into public.guard_shifts (
    society_id,
    guard_user_id,
    gate_name,
    shift_start,
    shift_end,
    shift_start_time,
    shift_end_time,
    is_active,
    assigned_by,
    change_note,
    updated_at
  )
  values (
    v_society_id,
    v_uid,
    v_gate,
    null,
    null,
    v_start_time,
    v_end_time,
    true,
    v_uid,
    v_note,
    now()
  )
  returning * into v_shift;

  select p.name
    into v_guard_name
  from public.profiles p
  where p.id = v_uid;

  return jsonb_build_object(
    'shift', jsonb_build_object(
      'id', v_shift.id,
      'societyId', v_shift.society_id,
      'guardUserId', v_shift.guard_user_id,
      'guardName', coalesce(v_guard_name, 'Unnamed Guard'),
      'gateName', v_shift.gate_name,
      'shiftStartTime', to_char(v_shift.shift_start_time, 'HH24:MI'),
      'shiftEndTime', to_char(v_shift.shift_end_time, 'HH24:MI'),
      'isActive', v_shift.is_active,
      'changeNote', v_shift.change_note,
      'assignedAt', v_shift.created_at,
      'updatedAt', v_shift.updated_at
    )
  );
end;
$$;

-- ============================================================================
-- 4. REQUIREMENT 3: GUARD SHIFT COVER & SWAP REQUESTS
-- ============================================================================

-- Allows approved guards (even off shift) and approved secretaries to view
-- colleague guards and their active daily shifts for cover/swap requests.
create or replace function public.list_society_guards(p_society_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not (
    public.has_approved_role(p_society_id, 'guard')
    or public.has_approved_role(p_society_id, 'secretary')
  ) then
    raise exception 'Only approved guards or the secretary can list society guards'
      using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'userId', m.user_id,
        'name', coalesce(nullif(btrim(p.name), ''), 'Unnamed Guard'),
        'phone', coalesce(p.phone, ''),
        'shifts', coalesce(
          (
            select jsonb_agg(
              jsonb_build_object(
                'id', gs.id,
                'gateName', gs.gate_name,
                'shiftStartTime', to_char(gs.shift_start_time, 'HH24:MI'),
                'shiftEndTime', to_char(gs.shift_end_time, 'HH24:MI'),
                'isActive', gs.is_active,
                'changeNote', gs.change_note,
                'updatedAt', gs.updated_at
              )
              order by gs.shift_start_time asc nulls last, gs.created_at desc
            )
            from public.guard_shifts gs
            where gs.society_id = p_society_id
              and gs.guard_user_id = m.user_id
              and gs.is_active = true
              and gs.shift_start_time is not null
          ),
          '[]'::jsonb
        )
      )
      order by coalesce(nullif(btrim(p.name), ''), 'Unnamed Guard') asc
    ),
    '[]'::jsonb
  )
    into v_result
  from public.memberships m
  join public.profiles p on p.id = m.user_id
  where m.society_id = p_society_id
    and m.role = 'guard'
    and m.status = 'approved';

  return v_result;
end;
$$;

-- List cover/swap requests visible to the caller (guards see own sent/received;
-- secretary sees every request in the society).
create or replace function public.list_guard_shift_requests(p_society_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_is_secretary boolean;
  v_is_guard boolean;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  v_is_secretary := public.has_approved_role(p_society_id, 'secretary');
  v_is_guard := public.has_approved_role(p_society_id, 'guard');

  if not (v_is_secretary or v_is_guard) then
    raise exception 'Only approved guards or the secretary can view shift requests'
      using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'societyId', r.society_id,
        'requestType', r.request_type,
        'requesterGuardId', r.requester_guard_id,
        'requesterGuardName', coalesce(nullif(btrim(rp.name), ''), 'Unnamed Guard'),
        'targetGuardId', r.target_guard_id,
        'targetGuardName', coalesce(nullif(btrim(tp.name), ''), 'Unnamed Guard'),
        'requesterShiftId', r.requester_shift_id,
        'targetShiftId', r.target_shift_id,
        'requesterGateName', r.requester_gate_name,
        'requesterStartTime', to_char(r.requester_start_time, 'HH24:MI'),
        'requesterEndTime', to_char(r.requester_end_time, 'HH24:MI'),
        'targetGateName', r.target_gate_name,
        'targetStartTime', case when r.target_start_time is not null then to_char(r.target_start_time, 'HH24:MI') else null end,
        'targetEndTime', case when r.target_end_time is not null then to_char(r.target_end_time, 'HH24:MI') else null end,
        'status', r.status,
        'note', r.note,
        'responseNote', r.response_note,
        'createdAt', r.created_at,
        'respondedAt', r.responded_at
      )
      order by r.created_at desc
    ),
    '[]'::jsonb
  )
    into v_result
  from public.guard_shift_requests r
  join public.profiles rp on rp.id = r.requester_guard_id
  join public.profiles tp on tp.id = r.target_guard_id
  where r.society_id = p_society_id
    and (
      v_is_secretary
      or r.requester_guard_id = v_uid
      or r.target_guard_id = v_uid
    );

  return v_result;
end;
$$;

-- Create a pending cover or swap request. Does NOT modify guard_shifts until target accepts.
create or replace function public.request_shift_cover_or_swap(
  p_society_id uuid,
  p_target_guard_id uuid,
  p_request_type text,
  p_requester_shift_id uuid,
  p_target_shift_id uuid default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_type text := lower(btrim(coalesce(p_request_type, '')));
  v_req_shift public.guard_shifts%rowtype;
  v_tgt_shift public.guard_shifts%rowtype;
  v_request public.guard_shift_requests%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not public.has_approved_role(p_society_id, 'guard') then
    raise exception 'Only an approved guard can request a shift cover or swap'
      using errcode = '42501';
  end if;

  if v_type not in ('cover', 'swap') then
    raise exception 'Request type must be cover or swap';
  end if;

  if p_target_guard_id is null or p_target_guard_id = v_uid then
    raise exception 'Choose another guard to cover or swap with';
  end if;

  if not exists (
    select 1
    from public.memberships m
    where m.society_id = p_society_id
      and m.user_id = p_target_guard_id
      and m.role = 'guard'
      and m.status = 'approved'
  ) then
    raise exception 'Target must be an approved guard in the same society';
  end if;

  select gs.*
    into v_req_shift
  from public.guard_shifts gs
  where gs.id = p_requester_shift_id
    and gs.society_id = p_society_id
    and gs.guard_user_id = v_uid
    and gs.is_active = true
    and gs.shift_start_time is not null;

  if v_req_shift.id is null then
    raise exception 'Choose one of your active daily shifts first';
  end if;

  if v_type = 'swap' then
    if p_target_shift_id is null then
      raise exception 'Select the other guard''s shift to swap with';
    end if;

    select gs.*
      into v_tgt_shift
    from public.guard_shifts gs
    where gs.id = p_target_shift_id
      and gs.society_id = p_society_id
      and gs.guard_user_id = p_target_guard_id
      and gs.is_active = true
      and gs.shift_start_time is not null;

    if v_tgt_shift.id is null then
      raise exception 'Selected shift for the other guard is not active or not found';
    end if;
  end if;

  insert into public.guard_shift_requests (
    society_id,
    request_type,
    requester_guard_id,
    target_guard_id,
    requester_shift_id,
    target_shift_id,
    requester_gate_name,
    requester_start_time,
    requester_end_time,
    target_gate_name,
    target_start_time,
    target_end_time,
    status,
    note
  )
  values (
    p_society_id,
    v_type,
    v_uid,
    p_target_guard_id,
    v_req_shift.id,
    case when v_type = 'swap' then v_tgt_shift.id else null end,
    v_req_shift.gate_name,
    v_req_shift.shift_start_time,
    v_req_shift.shift_end_time,
    case when v_type = 'swap' then v_tgt_shift.gate_name else null end,
    case when v_type = 'swap' then v_tgt_shift.shift_start_time else null end,
    case when v_type = 'swap' then v_tgt_shift.shift_end_time else null end,
    'pending',
    nullif(btrim(coalesce(p_note, '')), '')
  )
  returning * into v_request;

  return jsonb_build_object(
    'id', v_request.id,
    'status', v_request.status,
    'requestType', v_request.request_type,
    'createdAt', v_request.created_at
  );
end;
$$;

-- Accept, decline (target guard only), or cancel (requester guard only) a pending request.
-- guard_shifts is modified ONLY when the target guard accepts.
create or replace function public.respond_shift_request(
  p_request_id uuid,
  p_decision text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_decision text := lower(btrim(coalesce(p_decision, '')));
  v_req public.guard_shift_requests%rowtype;
  v_req_shift public.guard_shifts%rowtype;
  v_tgt_shift public.guard_shifts%rowtype;
  v_requester_name text;
  v_target_name text;
  v_clean_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if v_decision not in ('accept', 'decline', 'cancel') then
    raise exception 'Decision must be accept, decline, or cancel';
  end if;

  select r.*
    into v_req
  from public.guard_shift_requests r
  where r.id = p_request_id
  for update;

  if v_req.id is null then
    raise exception 'Shift request not found';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'This shift request has already been %', v_req.status;
  end if;

  if v_decision = 'cancel' then
    if v_req.requester_guard_id <> v_uid then
      raise exception 'Only the guard who sent this request can cancel it'
        using errcode = '42501';
    end if;

    update public.guard_shift_requests
    set status = 'cancelled',
        response_note = v_clean_note,
        responded_at = now()
    where id = v_req.id
    returning * into v_req;

    return jsonb_build_object(
      'id', v_req.id,
      'status', v_req.status,
      'respondedAt', v_req.responded_at
    );
  end if;

  -- Accept and decline are strictly restricted to the target guard.
  if v_req.target_guard_id <> v_uid then
    raise exception 'Only the requested guard can accept or decline this request'
      using errcode = '42501';
  end if;

  if not public.has_approved_role(v_req.society_id, 'guard') then
    raise exception 'Only an approved guard can respond to shift requests'
      using errcode = '42501';
  end if;

  if v_decision = 'decline' then
    update public.guard_shift_requests
    set status = 'declined',
        response_note = v_clean_note,
        responded_at = now()
    where id = v_req.id
    returning * into v_req;

    return jsonb_build_object(
      'id', v_req.id,
      'status', v_req.status,
      'respondedAt', v_req.responded_at
    );
  end if;

  -- Decision is 'accept': verify requester is still an approved guard.
  if not exists (
    select 1
    from public.memberships m
    where m.society_id = v_req.society_id
      and m.user_id = v_req.requester_guard_id
      and m.role = 'guard'
      and m.status = 'approved'
  ) then
    raise exception 'The requesting guard is no longer active in this society';
  end if;

  select coalesce(nullif(btrim(name), ''), 'Guard')
    into v_requester_name
  from public.profiles
  where id = v_req.requester_guard_id;

  select coalesce(nullif(btrim(name), ''), 'Guard')
    into v_target_name
  from public.profiles
  where id = v_req.target_guard_id;

  if v_req.request_type = 'cover' then
    select gs.*
      into v_req_shift
    from public.guard_shifts gs
    where gs.id = v_req.requester_shift_id
      and gs.society_id = v_req.society_id
      and gs.guard_user_id = v_req.requester_guard_id
      and gs.is_active = true
    for update;

    if v_req_shift.id is null then
      raise exception 'That shift was already changed or removed. Ask for a new cover request.';
    end if;

    update public.guard_shifts
    set guard_user_id = v_req.target_guard_id,
        assigned_by = v_uid,
        change_note = 'Covered for ' || coalesce(v_requester_name, 'Guard'),
        updated_at = now()
    where id = v_req_shift.id;
  else
    -- Swap both shifts atomically (lock in consistent ID order to prevent deadlocks).
    perform 1
    from public.guard_shifts gs
    where gs.id in (v_req.requester_shift_id, v_req.target_shift_id)
      and gs.society_id = v_req.society_id
    order by gs.id
    for update;

    select gs.*
      into v_req_shift
    from public.guard_shifts gs
    where gs.id = v_req.requester_shift_id
      and gs.society_id = v_req.society_id
      and gs.guard_user_id = v_req.requester_guard_id
      and gs.is_active = true;

    select gs.*
      into v_tgt_shift
    from public.guard_shifts gs
    where gs.id = v_req.target_shift_id
      and gs.society_id = v_req.society_id
      and gs.guard_user_id = v_req.target_guard_id
      and gs.is_active = true;

    if v_req_shift.id is null or v_tgt_shift.id is null then
      raise exception 'One of the shifts was changed or removed. Please send a new swap request.';
    end if;

    update public.guard_shifts
    set guard_user_id = v_req.target_guard_id,
        assigned_by = v_uid,
        change_note = 'Swapped with ' || coalesce(v_requester_name, 'Guard'),
        updated_at = now()
    where id = v_req_shift.id;

    update public.guard_shifts
    set guard_user_id = v_req.requester_guard_id,
        assigned_by = v_uid,
        change_note = 'Swapped with ' || coalesce(v_target_name, 'Guard'),
        updated_at = now()
    where id = v_tgt_shift.id;
  end if;

  update public.guard_shift_requests
  set status = 'accepted',
      response_note = v_clean_note,
      responded_at = now()
  where id = v_req.id
  returning * into v_req;

  return jsonb_build_object(
    'id', v_req.id,
    'status', v_req.status,
    'respondedAt', v_req.responded_at
  );
end;
$$;

-- ============================================================================
-- 5. REQUIREMENT 4: READ-ONLY VISITOR ACCESS FOR OFF-SHIFT GUARDS
-- ============================================================================

-- Helper for SELECT-only storage policy on visitor photos.
create or replace function public.can_guard_view_visitor_photo(p_object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_society_id uuid;
begin
  if p_object_name is null or position('..' in p_object_name) > 0 then
    return false;
  end if;

  if split_part(p_object_name, '/', 1) <> 'visitors' then
    return false;
  end if;

  begin
    v_society_id := split_part(p_object_name, '/', 2)::uuid;
  exception when invalid_text_representation then
    return false;
  end;

  return public.has_approved_role(v_society_id, 'guard');
end;
$$;

revoke all on function public.can_guard_view_visitor_photo(text) from public, anon;
grant execute on function public.can_guard_view_visitor_photo(text) to authenticated;

-- Houses (SELECT only): allows off-shift guards to read block/flat labels for visits.
drop policy if exists houses_select_approved_member on public.houses;
create policy houses_select_approved_member
  on public.houses
  for select
  to authenticated
  using (
    public.has_society_data_access(society_id)
    or public.has_approved_role(society_id, 'guard')
  );

-- Visitors (SELECT only): approved guards (on-shift OR off-shift) can view all visitors.
-- INSERT/UPDATE/DELETE remain strictly on-shift only.
drop policy if exists visitors_select_staff on public.visitors;
create policy visitors_select_staff
  on public.visitors
  for select
  to authenticated
  using (
    public.has_approved_role(society_id, 'guard')
    or public.has_approved_role(society_id, 'secretary')
  );

-- Visits (SELECT only): approved guards (on-shift OR off-shift) can view all flat & general visits.
-- INSERT/UPDATE remain strictly on-shift only.
drop policy if exists visits_select_scoped on public.visits;
create policy visits_select_scoped
  on public.visits
  for select
  to authenticated
  using (
    public.has_approved_role(society_id, 'guard')
    or public.has_approved_role(society_id, 'secretary')
    or (
      created_at >= now() - interval '7 days'
      and (
        (visit_type = 'general' and public.has_approved_role(society_id, 'resident'))
        or public.resident_can_view_visit(id, society_id)
      )
    )
  );

-- Visit houses (SELECT only): approved guards (on-shift OR off-shift) can view flat responses.
-- INSERT remains strictly on-shift only.
drop policy if exists visit_houses_select_scoped on public.visit_houses;
create policy visit_houses_select_scoped
  on public.visit_houses
  for select
  to authenticated
  using (
    public.has_approved_role(society_id, 'guard')
    or public.has_approved_role(society_id, 'secretary')
    or (
      created_at >= now() - interval '7 days'
      and public.is_approved_resident_of_house(society_id, house_id)
    )
  );

-- Visitor house verifications (SELECT only): approved guards (on-shift OR off-shift)
-- can see which flats verified a visitor. Writes remain DB-trigger/RPC only.
drop policy if exists vhv_select_scoped on public.visitor_house_verifications;
create policy vhv_select_scoped
  on public.visitor_house_verifications
  for select
  to authenticated
  using (
    public.has_approved_role(society_id, 'secretary')
    or public.has_approved_role(society_id, 'guard')
    or public.is_approved_resident_of_house(society_id, house_id)
  );

-- Storage (SELECT only): approved guards can view visitor photos read-only even off shift.
-- Upload (INSERT) remains strictly governed by photos_insert_guard_visitors (on-shift only).
drop policy if exists photos_select_guard_visitors on storage.objects;
create policy photos_select_guard_visitors
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'photos'
    and public.can_guard_view_visitor_photo(name)
  );

-- ============================================================================
-- 6. EXPLICIT RPC PERMISSIONS (zero anon access)
-- ============================================================================

revoke all on function public.join_society(text, text, text, text, text, text, integer, text) from public, anon;
revoke all on function public.set_my_guard_shift(uuid, text, text, time, time) from public, anon;
revoke all on function public.list_society_guards(uuid) from public, anon;
revoke all on function public.list_guard_shift_requests(uuid) from public, anon;
revoke all on function public.request_shift_cover_or_swap(uuid, uuid, text, uuid, uuid, text) from public, anon;
revoke all on function public.respond_shift_request(uuid, text, text) from public, anon;

grant execute on function public.join_society(text, text, text, text, text, text, integer, text) to authenticated;
grant execute on function public.set_my_guard_shift(uuid, text, text, time, time) to authenticated;
grant execute on function public.list_society_guards(uuid) to authenticated;
grant execute on function public.list_guard_shift_requests(uuid) to authenticated;
grant execute on function public.request_shift_cover_or_swap(uuid, uuid, text, uuid, uuid, text) to authenticated;
grant execute on function public.respond_shift_request(uuid, text, text) to authenticated;
