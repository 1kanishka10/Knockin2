-- KnockIn Migration: 002_workflow.sql
-- Safe to run on the database created by supabase/schema.sql.
-- Do not edit schema.sql. Keeps RLS on every table, zero anon access,
-- and set search_path = '' on every SECURITY DEFINER function.

-- ============================================================================
-- 1. SCHEMA ADDITIONS
-- ============================================================================

-- Member profile photo path inside the private 'photos' storage bucket.
alter table public.profiles
  add column if not exists photo_path text;

-- Optional count of residents living in the requested flat.
alter table public.memberships
  add column if not exists residents_count integer;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'memberships_residents_count_check'
      and conrelid = 'public.memberships'::regclass
  ) then
    alter table public.memberships
      add constraint memberships_residents_count_check
      check (residents_count is null or residents_count >= 1);
  end if;
end $$;

-- Visitor OTP verification state (simulated OTP; changeable only via on-shift guard RPC).
alter table public.visitors
  add column if not exists otp_verified boolean not null default false,
  add column if not exists otp_verified_at timestamptz,
  add column if not exists otp_verified_by uuid references public.profiles (id) on delete set null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'visitors_otp_verified_consistency_check'
      and conrelid = 'public.visitors'::regclass
  ) then
    alter table public.visitors
      add constraint visitors_otp_verified_consistency_check
      check (
        (otp_verified = false and otp_verified_at is null)
        or (otp_verified = true and otp_verified_at is not null)
      );
  end if;
end $$;

-- Clients must never write otp_verified columns directly.
revoke insert, update on public.visitors from authenticated;
grant insert (society_id, name, phone, purpose, company, vehicle_number, photo_url, is_frequent, created_by),
  update (name, phone, purpose, company, vehicle_number, photo_url, is_frequent, updated_at)
  on public.visitors to authenticated;

-- Reset otp_verified automatically if a visitor's phone number changes.
create or replace function public.reset_visitor_otp_on_phone_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.phone is distinct from old.phone then
    new.otp_verified := false;
    new.otp_verified_at := null;
    new.otp_verified_by := null;
  end if;
  return new;
end;
$$;

revoke all on function public.reset_visitor_otp_on_phone_change() from public, anon, authenticated;

drop trigger if exists visitors_reset_otp_on_phone_change on public.visitors;
create trigger visitors_reset_otp_on_phone_change
  before update of phone on public.visitors
  for each row execute function public.reset_visitor_otp_on_phone_change();

-- Visitor photo path on visits (populated automatically from visitors.photo_url on INSERT).
-- No CHECK constraint here so deleting a visitor (ON DELETE SET NULL) still succeeds.
alter table public.visits
  add column if not exists visitor_photo_path text;

grant insert (visitor_photo_path) on public.visits to authenticated;

-- ============================================================================
-- 2. VISITOR HOUSE VERIFICATIONS (DB-written only on resident approval)
-- ============================================================================

-- Records that a visitor has been approved at least once by a resident of a house.
-- Written strictly by the database inside respond_to_visit().
create table if not exists public.visitor_house_verifications (
  id uuid primary key default gen_random_uuid(),
  society_id uuid not null references public.societies (id) on delete cascade,
  visitor_id uuid not null,
  house_id uuid not null,
  verified_by uuid references public.profiles (id) on delete set null,
  verified_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint vhv_visitor_house_unique unique (visitor_id, house_id),
  constraint vhv_visitor_same_society_fk
    foreign key (visitor_id, society_id)
    references public.visitors (id, society_id)
    on delete cascade,
  constraint vhv_house_same_society_fk
    foreign key (house_id, society_id)
    references public.houses (id, society_id)
    on delete cascade
);

create index if not exists vhv_society_id_idx on public.visitor_house_verifications (society_id);
create index if not exists vhv_house_id_idx on public.visitor_house_verifications (house_id);
create index if not exists vhv_visitor_id_idx on public.visitor_house_verifications (visitor_id);

alter table public.visitor_house_verifications enable row level security;

revoke all on public.visitor_house_verifications from public, anon, authenticated;
grant select on public.visitor_house_verifications to authenticated;

-- Only secretaries, on-shift guards, and approved residents of the house can read verifications.
drop policy if exists vhv_select_scoped on public.visitor_house_verifications;
create policy vhv_select_scoped
  on public.visitor_house_verifications
  for select
  to authenticated
  using (
    public.has_approved_role(society_id, 'secretary')
    or public.is_guard_on_shift(society_id)
    or public.is_approved_resident_of_house(society_id, house_id)
  );

-- ============================================================================
-- 3. HELPER FUNCTIONS (SECURITY DEFINER, set search_path = '')
-- ============================================================================

-- True when the visit's visitor already has a verification record for the target house.
create or replace function public.is_visit_house_verified(
  p_visit_id uuid,
  p_society_id uuid,
  p_house_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.visits v
    join public.visitor_house_verifications vhv
      on vhv.society_id = v.society_id
     and vhv.visitor_id = v.visitor_id
     and vhv.house_id = p_house_id
    where v.id = p_visit_id
      and v.society_id = p_society_id
  );
$$;

-- True when caller is an approved secretary in a society containing the member photo owner.
create or replace function public.can_secretary_view_member_photo(p_object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_target_uid uuid;
begin
  if p_object_name is null or position('..' in p_object_name) > 0 then
    return false;
  end if;

  if split_part(p_object_name, '/', 1) <> 'members' then
    return false;
  end if;

  begin
    v_target_uid := split_part(p_object_name, '/', 2)::uuid;
  exception when invalid_text_representation then
    return false;
  end;

  return exists (
    select 1
    from public.memberships sec
    join public.memberships target
      on target.society_id = sec.society_id
    where sec.user_id = (select auth.uid())
      and sec.role = 'secretary'
      and sec.status = 'approved'
      and target.user_id = v_target_uid
  );
end;
$$;

-- True when caller is an on-shift guard in the society encoded in visitors/<society_id>/...
create or replace function public.can_guard_access_visitor_photo(p_object_name text)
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

  return public.is_guard_on_shift(v_society_id);
end;
$$;

-- True when caller is an approved resident of a house linked to a recent (7-day) visit
-- whose visitor_photo_path matches this storage object.
create or replace function public.can_resident_view_visitor_photo(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (
    p_object_name is not null
    and position('..' in p_object_name) = 0
    and split_part(p_object_name, '/', 1) = 'visitors'
    and exists (
      select 1
      from public.visits v
      join public.visit_houses vh
        on vh.visit_id = v.id
       and vh.society_id = v.society_id
      join public.memberships m
        on m.society_id = vh.society_id
       and m.house_id = vh.house_id
      where v.visitor_photo_path = p_object_name
        and split_part(p_object_name, '/', 2) = v.society_id::text
        and v.created_at >= now() - interval '7 days'
        and m.user_id = (select auth.uid())
        and m.role = 'resident'
        and m.status = 'approved'
    )
  );
$$;

revoke all on function public.is_visit_house_verified(uuid, uuid, uuid) from public, anon;
revoke all on function public.can_secretary_view_member_photo(text) from public, anon;
revoke all on function public.can_guard_access_visitor_photo(text) from public, anon;
revoke all on function public.can_resident_view_visitor_photo(text) from public, anon;

grant execute on function public.is_visit_house_verified(uuid, uuid, uuid) to authenticated;
grant execute on function public.can_secretary_view_member_photo(text) to authenticated;
grant execute on function public.can_guard_access_visitor_photo(text) to authenticated;
grant execute on function public.can_resident_view_visitor_photo(text) to authenticated;

-- ============================================================================
-- 4. TRIGGERS (gate transitions & return-visit auto-approval)
-- ============================================================================

-- Require a valid visitor_id from the same society whose photo_url starts with
-- visitors/<society_id>/, and overwrite visitor snapshot fields from that row.
-- Runs BEFORE INSERT only so deleting a visitor later (ON DELETE SET NULL) is never blocked.
create or replace function public.populate_and_validate_visit_visitor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_visitor public.visitors%rowtype;
  v_expected_prefix text;
begin
  if new.visitor_id is null then
    raise exception 'visitor_id is required for every new visit';
  end if;

  select vis.*
    into v_visitor
  from public.visitors vis
  where vis.id = new.visitor_id
    and vis.society_id = new.society_id;

  if v_visitor.id is null then
    raise exception 'Visitor must exist in the same society';
  end if;

  v_expected_prefix := 'visitors/' || new.society_id::text || '/';

  if v_visitor.photo_url is null
     or position('..' in v_visitor.photo_url) > 0
     or left(v_visitor.photo_url, length(v_expected_prefix)) <> v_expected_prefix
     or length(btrim(v_visitor.photo_url)) <= length(v_expected_prefix) then
    raise exception 'Visitor must have a photo stored under %', v_expected_prefix;
  end if;

  new.visitor_name := v_visitor.name;
  new.visitor_phone := v_visitor.phone;
  new.visitor_photo_path := v_visitor.photo_url;

  return new;
end;
$$;

revoke all on function public.populate_and_validate_visit_visitor() from public, anon, authenticated;

drop trigger if exists visits_populate_visitor_snapshot on public.visits;
create trigger visits_populate_visitor_snapshot
  before insert on public.visits
  for each row execute function public.populate_and_validate_visit_visitor();

-- Invalidate all house verifications for a visitor whenever their name, phone,
-- or photo_url changes. (Phone OTP reset stays handled by visitors_reset_otp_on_phone_change.)
create or replace function public.invalidate_visitor_verifications_on_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.visitor_house_verifications vhv
  where vhv.visitor_id = new.id
    and vhv.society_id = new.society_id;
  return new;
end;
$$;

revoke all on function public.invalidate_visitor_verifications_on_change() from public, anon, authenticated;

drop trigger if exists visitors_invalidate_verifications_on_change on public.visitors;
create trigger visitors_invalidate_verifications_on_change
  after update of name, phone, photo_url on public.visitors
  for each row
  when (
    old.name is distinct from new.name
    or old.phone is distinct from new.phone
    or old.photo_url is distinct from new.photo_url
  )
  execute function public.invalidate_visitor_verifications_on_change();

-- Update gate transition trigger:
--   - waiting -> in -> out only; timestamps from server now()
--   - visit_type = 'houses': requires at least one approved visit_houses row
--   - visit_type = 'general': requires visitor.otp_verified = true
create or replace function public.enforce_visit_gate_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.gate_status is not distinct from old.gate_status then
    new.in_at := old.in_at;
    new.out_at := old.out_at;
    return new;
  end if;

  if old.gate_status = 'waiting' and new.gate_status = 'in' then
    if old.visit_type = 'houses' then
      if not exists (
        select 1
        from public.visit_houses vh
        where vh.visit_id = old.id
          and vh.society_id = old.society_id
          and vh.status = 'approved'
      ) then
        raise exception 'At least one house must approve before marking visitor in';
      end if;
    elsif old.visit_type = 'general' then
      if not exists (
        select 1
        from public.visitors vis
        where vis.id = old.visitor_id
          and vis.society_id = old.society_id
          and vis.otp_verified = true
      ) then
        raise exception 'Visitor must be OTP-verified before marking a general visit in';
      end if;
    end if;

    new.in_at := now();
    new.out_at := null;
  elsif old.gate_status = 'in' and new.gate_status = 'out' then
    new.in_at := old.in_at;
    new.out_at := now();
  else
    raise exception 'Invalid gate_status transition: % -> % (allowed: waiting -> in -> out)',
      old.gate_status, new.gate_status;
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_visit_gate_transition() from public, anon, authenticated;

-- Auto-approve a visit_houses row on return visits when the visitor is already
-- verified for that house. Clients cannot set status/responded_by/responded_at.
create or replace function public.auto_approve_verified_visit_house()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_visit_type text;
  v_visitor_id uuid;
begin
  select v.visit_type, v.visitor_id
    into v_visit_type, v_visitor_id
  from public.visits v
  where v.id = new.visit_id
    and v.society_id = new.society_id;

  if v_visit_type = 'houses'
     and v_visitor_id is not null
     and exists (
       select 1
       from public.visitor_house_verifications vhv
       where vhv.society_id = new.society_id
         and vhv.visitor_id = v_visitor_id
         and vhv.house_id = new.house_id
     ) then
    new.status := 'approved';
    new.responded_by := null;
    new.responded_at := now();
    new.note := coalesce(nullif(btrim(coalesce(new.note, '')), ''), 'Auto-approved (verified visitor)');
  else
    new.status := 'pending';
    new.responded_by := null;
    new.responded_at := null;
  end if;

  return new;
end;
$$;

revoke all on function public.auto_approve_verified_visit_house() from public, anon, authenticated;

drop trigger if exists visit_houses_auto_approve_verified on public.visit_houses;
create trigger visit_houses_auto_approve_verified
  before insert on public.visit_houses
  for each row execute function public.auto_approve_verified_visit_house();

-- ============================================================================
-- 5. RPC FUNCTIONS (SECURITY DEFINER, set search_path = '')
-- ============================================================================

-- Replace old join_society(code, role, block, flat, name).
drop function if exists public.join_society(text, text, text, text, text);

-- join_society: everyone joins as a resident with block/flat.
-- Requires society name (case-insensitive) AND code, applicant name, own photo path
-- (members/<uid>/...), and optional residents_count. Rejected users can re-apply.
create or replace function public.join_society(
  p_society_name text,
  p_society_code text,
  p_name text,
  p_photo_path text,
  p_block text,
  p_flat text,
  p_residents_count integer default null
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
  v_house_id uuid;
  v_membership public.memberships%rowtype;
  v_clean_name text := btrim(coalesce(p_name, ''));
  v_clean_photo text := btrim(coalesce(p_photo_path, ''));
  v_block text := upper(btrim(coalesce(p_block, '')));
  v_flat text := btrim(coalesce(p_flat, ''));
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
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

  if v_block = '' or v_flat = '' then
    raise exception 'Block and flat are required';
  end if;

  if p_residents_count is not null and p_residents_count < 1 then
    raise exception 'Residents count must be at least 1';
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

  insert into public.houses (society_id, block, flat)
  values (v_society.id, v_block, v_flat)
  on conflict (society_id, block, flat)
  do update set flat = excluded.flat
  returning id into v_house_id;

  if v_existing.id is not null then
    update public.memberships
    set role = 'resident',
        house_id = v_house_id,
        residents_count = p_residents_count,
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
      'resident',
      v_house_id,
      p_residents_count,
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

-- appoint_guard (secretary only): promotes an approved non-secretary member to guard,
-- clears house_id, replaces any old shifts, and assigns morning (06-14), evening (14-22),
-- or night (22-06) daily shift in Asia/Kolkata.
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
      raise exception 'Shift must be morning, evening, or night';
  end case;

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
    assigned_by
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
    v_uid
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
      'assignedAt', v_shift.created_at
    )
  );
end;
$$;

-- mark_visitor_otp_verified: on-shift guard only (simulated OTP verification).
create or replace function public.mark_visitor_otp_verified(p_visitor_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_visitor public.visitors%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select vis.*
    into v_visitor
  from public.visitors vis
  where vis.id = p_visitor_id
  for update;

  if v_visitor.id is null then
    raise exception 'Visitor not found';
  end if;

  if not public.is_guard_on_shift(v_visitor.society_id) then
    raise exception 'Only the guard currently on shift can verify visitor OTP' using errcode = '42501';
  end if;

  update public.visitors
  set otp_verified = true,
      otp_verified_at = now(),
      otp_verified_by = v_uid
  where id = v_visitor.id
  returning * into v_visitor;

  return jsonb_build_object(
    'visitorId', v_visitor.id,
    'otpVerified', v_visitor.otp_verified,
    'otpVerifiedAt', v_visitor.otp_verified_at
  );
end;
$$;

-- respond_to_visit: records a house decision and, when approved, writes a
-- visitor_house_verifications row inside the database for return-visit auto-approval.
create or replace function public.respond_to_visit(
  p_visit_id uuid,
  p_house_id uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_vh public.visit_houses%rowtype;
  v_gate_status text;
  v_visitor_id uuid;
  v_visit_name text;
  v_visit_phone text;
  v_visit_photo_path text;
  v_house public.houses%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_status not in ('approved', 'rejected') then
    raise exception 'Status must be approved or rejected';
  end if;

  select v.gate_status, v.visitor_id, v.visitor_name, v.visitor_phone, v.visitor_photo_path
    into v_gate_status, v_visitor_id, v_visit_name, v_visit_phone, v_visit_photo_path
  from public.visits v
  where v.id = p_visit_id
  for update;

  select vh.*
    into v_vh
  from public.visit_houses vh
  where vh.visit_id = p_visit_id
    and vh.house_id = p_house_id
  for update;

  if v_vh.id is null then
    raise exception 'Visit house record not found';
  end if;

  if not exists (
    select 1
    from public.memberships m
    where m.society_id = v_vh.society_id
      and m.house_id = p_house_id
      and m.user_id = v_uid
      and m.role = 'resident'
      and m.status = 'approved'
  ) then
    raise exception 'Only approved residents of this house can respond' using errcode = '42501';
  end if;

  if not (v_vh.status = 'pending' or v_gate_status = 'waiting') then
    raise exception 'Cannot update response after this house has responded and the visitor is no longer waiting';
  end if;

  update public.visit_houses
  set status = p_status,
      responded_by = v_uid,
      responded_at = now(),
      note = p_note
  where id = v_vh.id
  returning * into v_vh;

  if p_status = 'approved' and v_visitor_id is not null then
    if exists (
      select 1
      from public.visitors vis
      where vis.id = v_visitor_id
        and vis.society_id = v_vh.society_id
        and vis.name is not distinct from v_visit_name
        and vis.phone is not distinct from v_visit_phone
        and vis.photo_url is not distinct from v_visit_photo_path
    ) then
      insert into public.visitor_house_verifications (
        society_id,
        visitor_id,
        house_id,
        verified_by,
        verified_at
      )
      values (
        v_vh.society_id,
        v_visitor_id,
        p_house_id,
        v_uid,
        now()
      )
      on conflict (visitor_id, house_id)
      do update set
        verified_by = excluded.verified_by,
        verified_at = excluded.verified_at;
    end if;
  elsif p_status = 'rejected' and v_visitor_id is not null then
    delete from public.visitor_house_verifications vhv
    where vhv.society_id = v_vh.society_id
      and vhv.visitor_id = v_visitor_id
      and vhv.house_id = p_house_id;
  end if;

  select h.*
    into v_house
  from public.houses h
  where h.id = v_vh.house_id
    and h.society_id = v_vh.society_id;

  return jsonb_build_object(
    'visitId', v_vh.visit_id,
    'house', jsonb_build_object(
      'houseId', v_vh.house_id,
      'block', v_house.block,
      'flat', v_house.flat,
      'status', v_vh.status,
      'respondedBy', v_vh.responded_by,
      'respondedAt', v_vh.responded_at,
      'note', v_vh.note
    )
  );
end;
$$;

-- get_on_shift_guards: allows residents (and society staff) to see name and phone
-- of the guard(s) currently on shift using server now() and Asia/Kolkata for daily shifts.
create or replace function public.get_on_shift_guards(p_society_id uuid)
returns table (
  guard_user_id uuid,
  name text,
  phone text,
  gate_name text,
  shift_start_time time,
  shift_end_time time,
  shift_start timestamptz,
  shift_end timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    gs.guard_user_id,
    p.name,
    p.phone,
    gs.gate_name,
    gs.shift_start_time,
    gs.shift_end_time,
    gs.shift_start,
    gs.shift_end
  from public.guard_shifts gs
  join public.memberships m
    on m.society_id = gs.society_id
   and m.user_id = gs.guard_user_id
   and m.role = 'guard'
   and m.status = 'approved'
  join public.profiles p
    on p.id = gs.guard_user_id
  cross join (
    select
      now() as now_ts,
      (now() at time zone 'Asia/Kolkata')::time as now_ist
  ) t
  where gs.society_id = p_society_id
    and public.has_society_data_access(p_society_id)
    and gs.is_active = true
    and (
      (
        gs.shift_start is not null
        and t.now_ts >= gs.shift_start
        and t.now_ts < gs.shift_end
      )
      or (
        gs.shift_start_time is not null
        and (
          (
            gs.shift_start_time < gs.shift_end_time
            and t.now_ist >= gs.shift_start_time
            and t.now_ist < gs.shift_end_time
          )
          or (
            gs.shift_start_time > gs.shift_end_time
            and (
              t.now_ist >= gs.shift_start_time
              or t.now_ist < gs.shift_end_time
            )
          )
        )
      )
    );
$$;

revoke all on function public.join_society(text, text, text, text, text, text, integer) from public, anon;
revoke all on function public.appoint_guard(uuid, uuid, text, text) from public, anon;
revoke all on function public.mark_visitor_otp_verified(uuid) from public, anon;
revoke all on function public.respond_to_visit(uuid, uuid, text, text) from public, anon;
revoke all on function public.get_on_shift_guards(uuid) from public, anon;

grant execute on function public.join_society(text, text, text, text, text, text, integer) to authenticated;
grant execute on function public.appoint_guard(uuid, uuid, text, text) to authenticated;
grant execute on function public.mark_visitor_otp_verified(uuid) to authenticated;
grant execute on function public.respond_to_visit(uuid, uuid, text, text) to authenticated;
grant execute on function public.get_on_shift_guards(uuid) to authenticated;

-- ============================================================================
-- 6. UPDATED RLS POLICIES (7-day resident window & trigger-compatible insert)
-- ============================================================================

-- Residents see only the last 7 days of visits to their house and general visits.
drop policy if exists visits_select_scoped on public.visits;
create policy visits_select_scoped
  on public.visits
  for select
  to authenticated
  using (
    public.is_guard_on_shift(society_id)
    or public.has_approved_role(society_id, 'secretary')
    or (
      created_at >= now() - interval '7 days'
      and (
        (visit_type = 'general' and public.has_approved_role(society_id, 'resident'))
        or public.resident_can_view_visit(id, society_id)
      )
    )
  );

-- Residents see only the last 7 days of visit_houses rows for their house.
drop policy if exists visit_houses_select_scoped on public.visit_houses;
create policy visit_houses_select_scoped
  on public.visit_houses
  for select
  to authenticated
  using (
    public.is_guard_on_shift(society_id)
    or public.has_approved_role(society_id, 'secretary')
    or (
      created_at >= now() - interval '7 days'
      and public.is_approved_resident_of_house(society_id, house_id)
    )
  );

-- Allow either pending (default) OR auto-approved by the BEFORE INSERT trigger when
-- visitor_house_verifications confirms the visitor is verified for that house.
-- Clients still cannot set status/responded_by/responded_at due to column-level GRANTs.
drop policy if exists visit_houses_insert_guard_pending on public.visit_houses;
create policy visit_houses_insert_guard_pending
  on public.visit_houses
  for insert
  to authenticated
  with check (
    public.is_guard_on_shift(society_id)
    and (
      (status = 'pending' and responded_by is null and responded_at is null)
      or (
        status = 'approved'
        and responded_by is null
        and responded_at is not null
        and public.is_visit_house_verified(visit_id, society_id, house_id)
      )
    )
  );

-- ============================================================================
-- 7. PRIVATE STORAGE BUCKET 'photos' & POLICIES
-- ============================================================================

-- Path conventions:
--   Member profile photo: members/<user_id>/<filename>
--   Visitor photo:        visitors/<society_id>/<filename>
insert into storage.buckets (id, name, public)
values ('photos', 'photos', false)
on conflict (id) do update set public = false;

drop policy if exists photos_select_own_member on storage.objects;
drop policy if exists photos_insert_own_member on storage.objects;
drop policy if exists photos_update_own_member on storage.objects;
drop policy if exists photos_delete_own_member on storage.objects;
drop policy if exists photos_select_secretary_members on storage.objects;
drop policy if exists photos_select_guard_visitors on storage.objects;
drop policy if exists photos_insert_guard_visitors on storage.objects;
drop policy if exists photos_update_guard_visitors on storage.objects;
drop policy if exists photos_delete_guard_visitors on storage.objects;
drop policy if exists photos_select_resident_house_visitors on storage.objects;

-- Own member photo (works before society approval so applicants can upload during join).
create policy photos_select_own_member
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'photos'
    and position('..' in name) = 0
    and split_part(name, '/', 1) = 'members'
    and split_part(name, '/', 2) = (select auth.uid())::text
  );

create policy photos_insert_own_member
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'photos'
    and position('..' in name) = 0
    and split_part(name, '/', 1) = 'members'
    and split_part(name, '/', 2) = (select auth.uid())::text
  );

create policy photos_update_own_member
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'photos'
    and position('..' in name) = 0
    and split_part(name, '/', 1) = 'members'
    and split_part(name, '/', 2) = (select auth.uid())::text
  )
  with check (
    bucket_id = 'photos'
    and position('..' in name) = 0
    and split_part(name, '/', 1) = 'members'
    and split_part(name, '/', 2) = (select auth.uid())::text
  );

create policy photos_delete_own_member
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'photos'
    and position('..' in name) = 0
    and split_part(name, '/', 1) = 'members'
    and split_part(name, '/', 2) = (select auth.uid())::text
  );

-- Secretary can view photos of members/applicants in their society.
create policy photos_select_secretary_members
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'photos'
    and public.can_secretary_view_member_photo(name)
  );

-- On-shift guard can view and upload new visitor photos for their society (no overwrite/delete).
create policy photos_select_guard_visitors
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'photos'
    and public.can_guard_access_visitor_photo(name)
  );

create policy photos_insert_guard_visitors
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'photos'
    and public.can_guard_access_visitor_photo(name)
  );

-- Resident can view photos of visitors to their own house (within last 7 days).
create policy photos_select_resident_house_visitors
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'photos'
    and public.can_resident_view_visitor_photo(name)
  );
