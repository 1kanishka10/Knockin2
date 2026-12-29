-- Knockin Migration: 010_shift_modes.sql
-- Safe to run on top of supabase/schema.sql through supabase/009_guard_self_service.sql.
-- Safe to re-run (idempotent). Does not modify or break existing guard assignments.
-- Keeps RLS enabled on every table, zero anon access, and set search_path = '' on
-- every SECURITY DEFINER function.
--
-- Adds per-society shift mode:
--   - 3 shifts/day (default): Morning (06:00-14:00), Evening (14:00-22:00), Night (22:00-06:00) IST
--   - 2 shifts/day:           Day (06:00-18:00), Night (18:00-06:00) IST

-- ============================================================================
-- 1. SCHEMA ADDITION (default 3 shifts/day; existing rows untouched)
-- ============================================================================

alter table public.societies
  add column if not exists shifts_per_day integer not null default 3;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'societies_shifts_per_day_check'
      and conrelid = 'public.societies'::regclass
  ) then
    alter table public.societies
      add constraint societies_shifts_per_day_check
      check (shifts_per_day in (2, 3));
  end if;
end $$;

-- ============================================================================
-- 2. RPC: READ / UPDATE SOCIETY SHIFT MODE (does not expose society join code)
-- ============================================================================

create or replace function public.get_society_shift_config(p_society_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shifts_per_day integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not public.is_approved_member(p_society_id) then
    raise exception 'Only approved members of this society can read shift settings'
      using errcode = '42501';
  end if;

  select s.shifts_per_day
    into v_shifts_per_day
  from public.societies s
  where s.id = p_society_id;

  if v_shifts_per_day is null then
    raise exception 'Society not found';
  end if;

  return jsonb_build_object(
    'societyId', p_society_id,
    'shiftsPerDay', v_shifts_per_day
  );
end;
$$;

create or replace function public.set_society_shift_count(
  p_society_id uuid,
  p_shifts_per_day integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not public.has_approved_role(p_society_id, 'secretary') then
    raise exception 'Only an approved secretary can change shifts per day'
      using errcode = '42501';
  end if;

  if p_shifts_per_day not in (2, 3) then
    raise exception 'Shifts per day must be 2 or 3';
  end if;

  -- Existing guard_shifts rows are intentionally preserved so active assignments never break.
  update public.societies
  set shifts_per_day = p_shifts_per_day
  where id = p_society_id;

  if not found then
    raise exception 'Society not found';
  end if;

  return jsonb_build_object(
    'societyId', p_society_id,
    'shiftsPerDay', p_shifts_per_day
  );
end;
$$;

-- ============================================================================
-- 3. UPDATE appoint_guard() TO SUPPORT 2-SHIFT & 3-SHIFT SCHEDULES
-- ============================================================================

create or replace function public.appoint_guard(
  p_society_id uuid,
  p_user_id uuid,
  p_shift text,
  p_gate_name text default 'Main Gate'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_target public.memberships%rowtype;
  v_shifts_per_day integer := 3;
  v_shift_key text := lower(btrim(coalesce(p_shift, '')));
  v_start_time time;
  v_end_time time;
  v_gate text := coalesce(nullif(btrim(coalesce(p_gate_name, '')), ''), 'Main Gate');
  v_shift public.guard_shifts%rowtype;
  v_guard_name text;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not public.has_approved_role(p_society_id, 'secretary') then
    raise exception 'Only an approved secretary can appoint guards' using errcode = '42501';
  end if;

  if p_user_id is null or p_user_id = v_uid then
    raise exception 'Secretary cannot appoint themselves as a guard';
  end if;

  select coalesce(s.shifts_per_day, 3)
    into v_shifts_per_day
  from public.societies s
  where s.id = p_society_id;

  if v_shifts_per_day = 2 then
    case v_shift_key
      when 'day' then
        v_start_time := '06:00:00'::time;
        v_end_time := '18:00:00'::time;
      when 'night' then
        v_start_time := '18:00:00'::time;
        v_end_time := '06:00:00'::time;
      else
        raise exception 'For 2 shifts per day, choose day (06:00-18:00) or night (18:00-06:00)';
    end case;
  else
    case v_shift_key
      when 'morning' then
        v_start_time := '06:00:00'::time;
        v_end_time := '14:00:00'::time;
      when 'evening' then
        v_start_time := '14:00:00'::time;
        v_end_time := '22:00:00'::time;
      when 'night' then
        v_start_time := '22:00:00'::time;
        v_end_time := '06:00:00'::time;
      else
        raise exception 'For 3 shifts per day, choose morning, evening, or night';
    end case;
  end if;

  select m.*
    into v_target
  from public.memberships m
  where m.society_id = p_society_id
    and m.user_id = p_user_id
  for update;

  if v_target.id is null or v_target.status <> 'approved' then
    raise exception 'Target user must be an approved member of this society';
  end if;

  if v_target.role = 'secretary' then
    raise exception 'Secretary cannot be appointed as a guard';
  end if;

  update public.memberships
  set role = 'guard',
      house_id = null,
      responded_by = v_uid,
      responded_at = now()
  where id = v_target.id;

  delete from public.guard_shifts
  where society_id = p_society_id
    and guard_user_id = p_user_id;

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
    p_society_id,
    p_user_id,
    v_gate,
    null,
    null,
    v_start_time,
    v_end_time,
    true,
    v_uid,
    'Assigned by secretary (' || v_shift_key || ' shift)',
    now()
  )
  returning * into v_shift;

  select p.name
    into v_guard_name
  from public.profiles p
  where p.id = p_user_id;

  return jsonb_build_object(
    'userId', p_user_id,
    'role', 'guard',
    'shift', jsonb_build_object(
      'id', v_shift.id,
      'societyId', v_shift.society_id,
      'guardUserId', v_shift.guard_user_id,
      'guardName', coalesce(v_guard_name, 'Unnamed Guard'),
      'gateName', v_shift.gate_name,
      'shiftName', v_shift_key,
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
-- 4. UPDATE set_my_guard_shift() TO SUPPORT 2-SHIFT & 3-SHIFT SCHEDULES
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
  v_shifts_per_day integer := 3;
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

  select coalesce(s.shifts_per_day, 3)
    into v_shifts_per_day
  from public.societies s
  where s.id = v_society_id;

  if v_shift_key <> '' and v_shift_key <> 'custom' then
    if v_shifts_per_day = 2 then
      case v_shift_key
        when 'day' then
          v_start_time := '06:00:00'::time;
          v_end_time := '18:00:00'::time;
          v_note := 'Set by guard (day shift)';
        when 'night' then
          v_start_time := '18:00:00'::time;
          v_end_time := '06:00:00'::time;
          v_note := 'Set by guard (night shift)';
        else
          raise exception 'For 2 shifts per day, choose day (06:00-18:00), night (18:00-06:00), or custom';
      end case;
    else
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
          raise exception 'For 3 shifts per day, choose morning, evening, night, or custom';
      end case;
    end if;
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
-- 5. EXPLICIT RPC PERMISSIONS (zero anon access)
-- ============================================================================

revoke all on function public.get_society_shift_config(uuid) from public, anon;
revoke all on function public.set_society_shift_count(uuid, integer) from public, anon;
revoke all on function public.appoint_guard(uuid, uuid, text, text) from public, anon;
revoke all on function public.set_my_guard_shift(uuid, text, text, time, time) from public, anon;

grant execute on function public.get_society_shift_config(uuid) to authenticated;
grant execute on function public.set_society_shift_count(uuid, integer) to authenticated;
grant execute on function public.appoint_guard(uuid, uuid, text, text) to authenticated;
grant execute on function public.set_my_guard_shift(uuid, text, text, time, time) to authenticated;
