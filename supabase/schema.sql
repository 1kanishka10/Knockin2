-- KnockIn Supabase Postgres Schema
-- Matches CONTRACT.md and src/services/ (including mockData.js).
-- No dummy data. Do not grant table or RPC access to anon.

-- ============================================================================
-- 1. TABLES
-- ============================================================================

-- Societies: housing societies with a unique uppercase invite/join code.
create table public.societies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  code text not null unique check (code = upper(btrim(code)) and btrim(code) <> ''),
  address text not null check (btrim(address) <> ''),
  total_flats integer not null default 0 check (total_flats >= 0),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

-- Profiles: user identity linked 1:1 to auth.users.
-- Authorization (role, society, approval status) lives exclusively in memberships.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null default '',
  phone text unique check (phone is null or btrim(phone) <> ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Houses: individual flats/units belonging to a society.
-- Unique (id, society_id) enables composite FKs that block cross-society links.
create table public.houses (
  id uuid primary key default gen_random_uuid(),
  society_id uuid not null references public.societies (id) on delete cascade,
  block text not null check (btrim(block) <> ''),
  flat text not null check (btrim(flat) <> ''),
  created_at timestamptz not null default now(),
  constraint houses_society_block_flat_unique unique (society_id, block, flat),
  constraint houses_id_society_unique unique (id, society_id)
);

-- Memberships: links users to societies with role and secretary-managed approval status.
-- Composite FK (house_id, society_id) prevents linking a user to another society's house.
create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  society_id uuid not null references public.societies (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('secretary', 'guard', 'resident')),
  house_id uuid,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  responded_by uuid references public.profiles (id) on delete set null,
  responded_at timestamptz,
  note text,
  created_at timestamptz not null default now(),
  constraint memberships_user_society_unique unique (user_id, society_id),
  constraint memberships_house_same_society_fk
    foreign key (house_id, society_id)
    references public.houses (id, society_id)
    on delete restrict,
  constraint memberships_role_house_check check (
    (role = 'guard' and house_id is null)
    or (role = 'resident' and house_id is not null)
    or (role = 'secretary')
  ),
  constraint memberships_response_consistency_check check (
    (status = 'pending' and responded_at is null)
    or (status in ('approved', 'rejected') and responded_at is not null)
  )
);

-- Guard shifts: gate duty schedules assigned by a secretary to guards of the same society.
-- Supports either dated shifts (timestamptz, naturally handling overnight spans) or
-- recurring time-of-day shifts (time without dates, evaluated in Asia/Kolkata).
-- Composite FK ensures the assigned guard belongs to the same society.
create table public.guard_shifts (
  id uuid primary key default gen_random_uuid(),
  society_id uuid not null references public.societies (id) on delete cascade,
  guard_user_id uuid not null,
  gate_name text not null default 'Main Gate' check (btrim(gate_name) <> ''),
  shift_start timestamptz,
  shift_end timestamptz,
  shift_start_time time,
  shift_end_time time,
  is_active boolean not null default true,
  assigned_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint guard_shifts_mode_check check (
    (
      shift_start is not null
      and shift_end is not null
      and shift_end > shift_start
      and shift_start_time is null
      and shift_end_time is null
    )
    or (
      shift_start is null
      and shift_end is null
      and shift_start_time is not null
      and shift_end_time is not null
      and shift_start_time <> shift_end_time
    )
  ),
  constraint guard_shifts_guard_same_society_fk
    foreign key (guard_user_id, society_id)
    references public.memberships (user_id, society_id)
    on delete cascade
);

-- Visitors: society-scoped visitor directory managed by guards.
-- Unique (id, society_id) ensures visits only reference visitors from the same society.
create table public.visitors (
  id uuid primary key default gen_random_uuid(),
  society_id uuid not null references public.societies (id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  phone text not null check (btrim(phone) <> ''),
  purpose text not null default 'Guest' check (btrim(purpose) <> ''),
  company text,
  vehicle_number text,
  photo_url text,
  is_frequent boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint visitors_id_society_unique unique (id, society_id)
);

-- Visits: gate entries. Either visit_type = 'houses' (1+ rows in visit_houses)
-- or visit_type = 'general' (0 rows in visit_houses).
-- Snapshot fields preserve history even if a visitor profile is later removed.
create table public.visits (
  id uuid primary key default gen_random_uuid(),
  society_id uuid not null references public.societies (id) on delete cascade,
  visitor_id uuid,
  visitor_name text not null check (btrim(visitor_name) <> ''),
  visitor_phone text not null default '',
  purpose text not null check (btrim(purpose) <> ''),
  company text,
  vehicle_number text,
  visit_type text not null check (visit_type in ('houses', 'general')),
  gate_status text not null default 'waiting' check (gate_status in ('waiting', 'in', 'out')),
  created_by_guard_id uuid not null,
  in_at timestamptz,
  out_at timestamptz,
  raw_transcript text,
  created_at timestamptz not null default now(),
  constraint visits_id_society_unique unique (id, society_id),
  constraint visits_visitor_same_society_fk
    foreign key (visitor_id, society_id)
    references public.visitors (id, society_id)
    on delete set null (visitor_id),
  constraint visits_guard_same_society_fk
    foreign key (created_by_guard_id, society_id)
    references public.memberships (user_id, society_id)
    on delete restrict,
  constraint visits_gate_timestamps_check check (
    (gate_status = 'waiting' and in_at is null and out_at is null)
    or (gate_status = 'in' and in_at is not null and out_at is null)
    or (gate_status = 'out' and in_at is not null and out_at is not null and out_at >= in_at)
  )
);

-- Visit houses: per-house approval status for multi-house visits.
-- Composite FKs guarantee visit and house both belong to the exact same society.
create table public.visit_houses (
  id uuid primary key default gen_random_uuid(),
  society_id uuid not null references public.societies (id) on delete cascade,
  visit_id uuid not null,
  house_id uuid not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  responded_by uuid references public.profiles (id) on delete set null,
  responded_at timestamptz,
  note text,
  created_at timestamptz not null default now(),
  constraint visit_houses_visit_house_unique unique (visit_id, house_id),
  constraint visit_houses_visit_same_society_fk
    foreign key (visit_id, society_id)
    references public.visits (id, society_id)
    on delete cascade,
  constraint visit_houses_house_same_society_fk
    foreign key (house_id, society_id)
    references public.houses (id, society_id)
    on delete restrict,
  constraint visit_houses_response_consistency_check check (
    (status = 'pending' and responded_at is null)
    or (status in ('approved', 'rejected') and responded_at is not null)
  )
);

-- Push subscriptions: per-user Web Push endpoints (Android Chrome PWA).
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null check (btrim(endpoint) <> ''),
  p256dh text not null check (btrim(p256dh) <> ''),
  auth text not null check (btrim(auth) <> ''),
  device_label text not null default 'Android Chrome' check (btrim(device_label) <> ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint push_subscriptions_user_endpoint_unique unique (user_id, endpoint)
);

-- ============================================================================
-- 2. INDEXES
-- ============================================================================

create index houses_society_id_idx on public.houses (society_id);

create index memberships_user_id_idx on public.memberships (user_id);
create index memberships_society_status_idx on public.memberships (society_id, status);
create index memberships_society_role_status_idx on public.memberships (society_id, role, status);
create index memberships_house_id_idx on public.memberships (house_id) where house_id is not null;

create index guard_shifts_society_active_idx on public.guard_shifts (society_id, is_active, shift_start desc);
create index guard_shifts_guard_user_id_idx on public.guard_shifts (guard_user_id);
create index guard_shifts_guard_active_idx on public.guard_shifts (guard_user_id, society_id)
  where is_active = true;

create index visitors_society_id_idx on public.visitors (society_id);
create index visitors_society_phone_idx on public.visitors (society_id, phone);
create index visitors_society_name_idx on public.visitors (society_id, lower(name));
create index visitors_society_vehicle_idx on public.visitors (society_id, lower(vehicle_number))
  where vehicle_number is not null;

create index visits_society_created_at_idx on public.visits (society_id, created_at desc);
create index visits_society_gate_status_idx on public.visits (society_id, gate_status);
create index visits_society_type_idx on public.visits (society_id, visit_type);
create index visits_visitor_id_idx on public.visits (visitor_id) where visitor_id is not null;

create index visit_houses_society_id_idx on public.visit_houses (society_id);
create index visit_houses_visit_id_idx on public.visit_houses (visit_id);
create index visit_houses_house_status_idx on public.visit_houses (house_id, status);

create index push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

-- ============================================================================
-- 3. INTEGRITY & AUTH SYNC TRIGGERS
-- ============================================================================

-- Keeps updated_at current on editable tables.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger visitors_set_updated_at
  before update on public.visitors
  for each row execute function public.set_updated_at();

create trigger push_subscriptions_set_updated_at
  before update on public.push_subscriptions
  for each row execute function public.set_updated_at();

-- Auto-create a profile row when a new auth.users record is created.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, name, phone)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'name', ''),
    nullif(btrim(coalesce(new.phone, '')), '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep profiles.phone synced strictly from auth.users (clients cannot write phone).
create or replace function public.handle_auth_user_phone_updated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
  set phone = nullif(btrim(coalesce(new.phone, '')), '')
  where id = new.id;
  return new;
end;
$$;

revoke all on function public.handle_auth_user_phone_updated() from public, anon, authenticated;

create trigger on_auth_user_phone_updated
  after update of phone on auth.users
  for each row
  when (old.phone is distinct from new.phone)
  execute function public.handle_auth_user_phone_updated();

-- Ensures guard_shifts only reference approved guard memberships in the same society.
create or replace function public.validate_guard_shift_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.memberships m
    where m.society_id = new.society_id
      and m.user_id = new.guard_user_id
      and m.role = 'guard'
      and m.status = 'approved'
  ) then
    raise exception 'guard_user_id must be an approved guard in the same society';
  end if;
  return new;
end;
$$;

revoke all on function public.validate_guard_shift_member() from public, anon, authenticated;

create trigger guard_shifts_validate_member
  before insert or update of society_id, guard_user_id on public.guard_shifts
  for each row execute function public.validate_guard_shift_member();

-- Ensures general visits can never have rows in visit_houses.
create or replace function public.prevent_houses_on_general_visit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_visit_type text;
begin
  select v.visit_type
    into v_visit_type
  from public.visits v
  where v.id = new.visit_id
    and v.society_id = new.society_id;

  if v_visit_type is null then
    raise exception 'Visit not found in society';
  end if;

  if v_visit_type = 'general' then
    raise exception 'General visits cannot be linked to any houses';
  end if;

  return new;
end;
$$;

revoke all on function public.prevent_houses_on_general_visit() from public, anon, authenticated;

create trigger visit_houses_block_general_visit
  before insert or update of visit_id, society_id on public.visit_houses
  for each row execute function public.prevent_houses_on_general_visit();

-- Prevents switching a visit with existing house links to 'general'.
create or replace function public.prevent_general_if_houses_exist()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.visit_type = 'general' and exists (
    select 1
    from public.visit_houses vh
    where vh.visit_id = new.id
  ) then
    raise exception 'Cannot change visit_type to general while visit_houses rows exist';
  end if;
  return new;
end;
$$;

revoke all on function public.prevent_general_if_houses_exist() from public, anon, authenticated;

create trigger visits_block_general_with_houses
  before update of visit_type on public.visits
  for each row execute function public.prevent_general_if_houses_exist();

-- Enforces waiting -> in -> out transitions and sets in_at/out_at from server now().
-- Multi-house visits require at least one approved visit_houses row before entering;
-- general visits need no approval. Client-supplied in_at/out_at values are ignored.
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
    if old.visit_type = 'houses' and not exists (
      select 1
      from public.visit_houses vh
      where vh.visit_id = old.id
        and vh.society_id = old.society_id
        and vh.status = 'approved'
    ) then
      raise exception 'At least one house must approve before marking visitor in';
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

create trigger visits_enforce_gate_transition
  before update of gate_status, in_at, out_at on public.visits
  for each row execute function public.enforce_visit_gate_transition();

-- ============================================================================
-- 4. RLS HELPER FUNCTIONS (SECURITY DEFINER to avoid recursive policies)
-- ============================================================================

-- True when the caller has an approved membership of any role in the society.
create or replace function public.is_approved_member(p_society_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.society_id = p_society_id
      and m.user_id = (select auth.uid())
      and m.status = 'approved'
  );
$$;

-- True when the caller has the specified role with approved status in the society.
create or replace function public.has_approved_role(p_society_id uuid, p_role text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.society_id = p_society_id
      and m.user_id = (select auth.uid())
      and m.role = p_role
      and m.status = 'approved'
  );
$$;

-- True when the caller is an approved guard currently inside an active assigned shift
-- in this society, checked strictly against server now() (never client/phone time).
-- Dated shifts (timestamptz) handle overnight spans naturally via [shift_start, shift_end).
-- Time-only shifts (without dates) are compared in Asia/Kolkata, including overnight
-- ranges where shift_start_time > shift_end_time (e.g. 22:00 to 06:00).
create or replace function public.is_guard_on_shift(p_society_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    join public.guard_shifts gs
      on gs.society_id = m.society_id
     and gs.guard_user_id = m.user_id
    cross join (
      select
        now() as now_ts,
        (now() at time zone 'Asia/Kolkata')::time as now_ist
    ) t
    where m.society_id = p_society_id
      and m.user_id = (select auth.uid())
      and m.role = 'guard'
      and m.status = 'approved'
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
      )
  );
$$;

-- True when the caller may read shared society data: approved secretary/resident,
-- or an approved guard who is currently on shift. Off-shift guards are excluded.
create or replace function public.has_society_data_access(p_society_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    public.has_approved_role(p_society_id, 'secretary')
    or public.has_approved_role(p_society_id, 'resident')
    or public.is_guard_on_shift(p_society_id);
$$;

-- True when the caller is an approved resident of the exact house in that society.
create or replace function public.is_approved_resident_of_house(p_society_id uuid, p_house_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.society_id = p_society_id
      and m.house_id = p_house_id
      and m.user_id = (select auth.uid())
      and m.role = 'resident'
      and m.status = 'approved'
  );
$$;

-- True when the caller is allowed to read target user's profile:
--   - self (always, including pending/rejected users and off-shift guards)
--   - secretary sees everyone (pending/approved/rejected) in their society
--   - on-shift guard sees approved members in their society
--   - resident sees approved members of their own house and the approved secretary
create or replace function public.can_view_profile(p_target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_target_user_id = (select auth.uid())
    or exists (
      select 1
      from public.memberships sec
      join public.memberships target
        on target.society_id = sec.society_id
      where sec.user_id = (select auth.uid())
        and sec.role = 'secretary'
        and sec.status = 'approved'
        and target.user_id = p_target_user_id
    )
    or exists (
      select 1
      from public.memberships target
      where target.user_id = p_target_user_id
        and target.status = 'approved'
        and public.is_guard_on_shift(target.society_id)
    )
    or exists (
      select 1
      from public.memberships me
      join public.memberships target
        on target.society_id = me.society_id
      where me.user_id = (select auth.uid())
        and me.role = 'resident'
        and me.status = 'approved'
        and target.user_id = p_target_user_id
        and target.status = 'approved'
        and (
          (me.house_id is not null and target.house_id = me.house_id)
          or target.role = 'secretary'
        )
    );
$$;

-- True when a visit targets a house where the caller is an approved resident.
create or replace function public.resident_can_view_visit(p_visit_id uuid, p_society_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.visit_houses vh
    join public.memberships m
      on m.society_id = vh.society_id
     and m.house_id = vh.house_id
    where vh.visit_id = p_visit_id
      and vh.society_id = p_society_id
      and m.user_id = (select auth.uid())
      and m.role = 'resident'
      and m.status = 'approved'
  );
$$;

revoke all on function public.is_approved_member(uuid) from public, anon;
revoke all on function public.has_approved_role(uuid, text) from public, anon;
revoke all on function public.is_guard_on_shift(uuid) from public, anon;
revoke all on function public.has_society_data_access(uuid) from public, anon;
revoke all on function public.is_approved_resident_of_house(uuid, uuid) from public, anon;
revoke all on function public.can_view_profile(uuid) from public, anon;
revoke all on function public.resident_can_view_visit(uuid, uuid) from public, anon;

grant execute on function public.is_approved_member(uuid) to authenticated;
grant execute on function public.has_approved_role(uuid, text) to authenticated;
grant execute on function public.is_guard_on_shift(uuid) to authenticated;
grant execute on function public.has_society_data_access(uuid) to authenticated;
grant execute on function public.is_approved_resident_of_house(uuid, uuid) to authenticated;
grant execute on function public.can_view_profile(uuid) to authenticated;
grant execute on function public.resident_can_view_visit(uuid, uuid) to authenticated;

-- ============================================================================
-- 5. RPC FUNCTIONS (SECURITY DEFINER, set search_path = '')
-- ============================================================================

-- createSociety: creates a society with a unique join code and assigns caller as approved secretary.
create or replace function public.create_society(
  p_name text,
  p_address text,
  p_total_flats integer default 0,
  p_secretary_flat text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_code text;
  v_society public.societies%rowtype;
  v_house_id uuid := null;
  v_block text;
  v_flat text;
  v_clean_label text;
  v_attempt integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if btrim(coalesce(p_name, '')) = '' then
    raise exception 'Society name is required';
  end if;

  if btrim(coalesce(p_address, '')) = '' then
    raise exception 'Society address is required';
  end if;

  if coalesce(p_total_flats, 0) < 0 then
    raise exception 'total_flats must be zero or greater';
  end if;

  insert into public.profiles (id)
  values (v_uid)
  on conflict (id) do nothing;

  loop
    v_attempt := v_attempt + 1;
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    begin
      insert into public.societies (name, code, address, total_flats, created_by)
      values (btrim(p_name), v_code, btrim(p_address), coalesce(p_total_flats, 0), v_uid)
      returning * into v_society;
      exit;
    exception when unique_violation then
      if v_attempt >= 10 then
        raise exception 'Could not generate unique society code';
      end if;
    end;
  end loop;

  v_clean_label := btrim(coalesce(p_secretary_flat, ''));
  if v_clean_label <> '' then
    if position('-' in v_clean_label) > 0 then
      v_block := upper(btrim(split_part(v_clean_label, '-', 1)));
      v_flat := btrim(split_part(v_clean_label, '-', 2));
    else
      v_block := 'MAIN';
      v_flat := v_clean_label;
    end if;

    if v_block <> '' and v_flat <> '' then
      insert into public.houses (society_id, block, flat)
      values (v_society.id, v_block, v_flat)
      on conflict (society_id, block, flat)
      do update set flat = excluded.flat
      returning id into v_house_id;
    end if;
  end if;

  insert into public.memberships (
    society_id,
    user_id,
    role,
    house_id,
    status,
    responded_by,
    responded_at
  )
  values (
    v_society.id,
    v_uid,
    'secretary',
    v_house_id,
    'approved',
    v_uid,
    now()
  );

  return jsonb_build_object(
    'society', jsonb_build_object(
      'id', v_society.id,
      'name', v_society.name,
      'code', v_society.code,
      'address', v_society.address,
      'totalFlats', v_society.total_flats,
      'createdAt', v_society.created_at
    ),
    'membershipRole', 'secretary',
    'membershipStatus', 'approved'
  );
end;
$$;

-- joinSociety: submits a pending resident or guard membership request using the society's join code.
-- If a previously rejected user applies again, resets the same row to pending with the new role
-- and house, clearing responded_by, responded_at, and note.
-- Upserts the house record for resident requests so onboarding works before pre-seeding houses.
create or replace function public.join_society(
  p_society_code text,
  p_role text,
  p_block text default null,
  p_flat text default null,
  p_name text default null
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
  v_applicant_name text;
  v_block text;
  v_flat text;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_role not in ('resident', 'guard') then
    raise exception 'Only resident or guard roles can be requested';
  end if;

  select s.*
    into v_society
  from public.societies s
  where s.code = upper(btrim(coalesce(p_society_code, '')));

  if v_society.id is null then
    raise exception 'Society not found for the provided code';
  end if;

  insert into public.profiles (id, name)
  values (v_uid, btrim(coalesce(p_name, '')))
  on conflict (id) do update
    set name = case
      when btrim(coalesce(p_name, '')) <> '' then btrim(p_name)
      else public.profiles.name
    end
  returning name into v_applicant_name;

  select m.*
    into v_existing
  from public.memberships m
  where m.society_id = v_society.id
    and m.user_id = v_uid
  for update;

  if v_existing.id is not null and v_existing.status <> 'rejected' then
    raise exception 'You already have a membership or pending request for this society';
  end if;

  if p_role = 'resident' then
    v_block := upper(btrim(coalesce(p_block, '')));
    v_flat := btrim(coalesce(p_flat, ''));
    if v_block = '' or v_flat = '' then
      raise exception 'Block and flat are required for resident requests';
    end if;

    insert into public.houses (society_id, block, flat)
    values (v_society.id, v_block, v_flat)
    on conflict (society_id, block, flat)
    do update set flat = excluded.flat
    returning id into v_house_id;
  end if;

  if v_existing.id is not null then
    update public.memberships
    set role = p_role,
        house_id = v_house_id,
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
      status
    )
    values (
      v_society.id,
      v_uid,
      p_role,
      v_house_id,
      'pending'
    )
    returning * into v_membership;
  end if;

  return jsonb_build_object(
    'requestId', v_membership.id,
    'societyId', v_society.id,
    'societyName', v_society.name,
    'role', v_membership.role,
    'applicantName', coalesce(v_applicant_name, ''),
    'status', v_membership.status,
    'requestedAt', v_membership.created_at
  );
end;
$$;

-- respondToVisit: approves or rejects a visit for one house.
-- Only an approved resident of that exact house can respond, and only while that house
-- is still pending OR the visit is still waiting at the gate.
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
  v_house public.houses%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_status not in ('approved', 'rejected') then
    raise exception 'Status must be approved or rejected';
  end if;

  select v.gate_status
    into v_gate_status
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

revoke all on function public.create_society(text, text, integer, text) from public, anon;
revoke all on function public.join_society(text, text, text, text, text) from public, anon;
revoke all on function public.respond_to_visit(uuid, uuid, text, text) from public, anon;

grant execute on function public.create_society(text, text, integer, text) to authenticated;
grant execute on function public.join_society(text, text, text, text, text) to authenticated;
grant execute on function public.respond_to_visit(uuid, uuid, text, text) to authenticated;

-- ============================================================================
-- 6. ROW LEVEL SECURITY (enabled on EVERY table; no anon policies)
-- ============================================================================

alter table public.societies enable row level security;
alter table public.profiles enable row level security;
alter table public.houses enable row level security;
alter table public.memberships enable row level security;
alter table public.guard_shifts enable row level security;
alter table public.visitors enable row level security;
alter table public.visits enable row level security;
alter table public.visit_houses enable row level security;
alter table public.push_subscriptions enable row level security;

-- societies: secretaries, residents, and on-shift guards can view; only approved secretary
-- can update details. Off-shift guards cannot view societies. Inserts are RPC-only.
create policy societies_select_approved_member
  on public.societies
  for select
  to authenticated
  using (public.has_society_data_access(id));

create policy societies_update_secretary
  on public.societies
  for update
  to authenticated
  using (public.has_approved_role(id, 'secretary'))
  with check (public.has_approved_role(id, 'secretary'));

-- profiles: users see/edit their own profile (phone comes only from auth.users);
-- secretaries see everyone in their society; on-shift guards see approved members;
-- residents see only themselves, approved members of their own house, and the secretary.
create policy profiles_select_self_or_society
  on public.profiles
  for select
  to authenticated
  using (public.can_view_profile(id));

create policy profiles_insert_self
  on public.profiles
  for insert
  to authenticated
  with check (id = (select auth.uid()));

create policy profiles_update_self
  on public.profiles
  for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- houses: secretaries, residents, and on-shift guards can view houses in their society;
-- off-shift guards cannot. Only secretary manages houses.
create policy houses_select_approved_member
  on public.houses
  for select
  to authenticated
  using (public.has_society_data_access(society_id));

create policy houses_insert_secretary
  on public.houses
  for insert
  to authenticated
  with check (public.has_approved_role(society_id, 'secretary'));

create policy houses_update_secretary
  on public.houses
  for update
  to authenticated
  using (public.has_approved_role(society_id, 'secretary'))
  with check (public.has_approved_role(society_id, 'secretary'));

create policy houses_delete_secretary
  on public.houses
  for delete
  to authenticated
  using (public.has_approved_role(society_id, 'secretary'));

-- memberships: users see their own row (including pending/rejected and off-shift guards);
-- secretaries see everyone in their society and can approve/reject other users' requests
-- (never their own); on-shift guards see approved members; residents see only themselves,
-- approved members of their own house, and the approved secretary. Inserts are RPC-only.
create policy memberships_select_scoped
  on public.memberships
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or public.has_approved_role(society_id, 'secretary')
    or (status = 'approved' and public.is_guard_on_shift(society_id))
    or (
      status = 'approved'
      and house_id is not null
      and public.is_approved_resident_of_house(society_id, house_id)
    )
    or (
      status = 'approved'
      and role = 'secretary'
      and public.has_approved_role(society_id, 'resident')
    )
  );

create policy memberships_update_secretary_decisions
  on public.memberships
  for update
  to authenticated
  using (
    public.has_approved_role(society_id, 'secretary')
    and user_id <> (select auth.uid())
  )
  with check (
    public.has_approved_role(society_id, 'secretary')
    and user_id <> (select auth.uid())
    and status in ('approved', 'rejected')
    and responded_by = (select auth.uid())
    and responded_at is not null
  );

-- guard_shifts: secretaries see all shifts in their society; approved guards always see
-- their own shifts (even off shift) and see colleague shifts while on shift;
-- only approved secretaries can create, update, or delete shifts.
create policy guard_shifts_select_staff
  on public.guard_shifts
  for select
  to authenticated
  using (
    public.has_approved_role(society_id, 'secretary')
    or (guard_user_id = (select auth.uid()) and public.has_approved_role(society_id, 'guard'))
    or public.is_guard_on_shift(society_id)
  );

create policy guard_shifts_insert_secretary
  on public.guard_shifts
  for insert
  to authenticated
  with check (
    public.has_approved_role(society_id, 'secretary')
    and (assigned_by is null or assigned_by = (select auth.uid()))
  );

create policy guard_shifts_update_secretary
  on public.guard_shifts
  for update
  to authenticated
  using (public.has_approved_role(society_id, 'secretary'))
  with check (
    public.has_approved_role(society_id, 'secretary')
    and (assigned_by is null or assigned_by = (select auth.uid()))
  );

create policy guard_shifts_delete_secretary
  on public.guard_shifts
  for delete
  to authenticated
  using (public.has_approved_role(society_id, 'secretary'));

-- visitors: secretaries and on-shift guards can read visitor profiles;
-- only on-shift guards can add, update, or remove visitors.
create policy visitors_select_staff
  on public.visitors
  for select
  to authenticated
  using (
    public.is_guard_on_shift(society_id)
    or public.has_approved_role(society_id, 'secretary')
  );

create policy visitors_insert_guard
  on public.visitors
  for insert
  to authenticated
  with check (
    public.is_guard_on_shift(society_id)
    and (created_by is null or created_by = (select auth.uid()))
  );

create policy visitors_update_guard
  on public.visitors
  for update
  to authenticated
  using (public.is_guard_on_shift(society_id))
  with check (public.is_guard_on_shift(society_id));

create policy visitors_delete_guard
  on public.visitors
  for delete
  to authenticated
  using (public.is_guard_on_shift(society_id));

-- visits: on-shift guards and secretaries see all visits in their society; off-shift guards
-- see none; residents see only visits targeting their own house and general visits.
-- Only on-shift guards create visits and mark in/out (including marking out visitors left
-- inside from a previous shift).
create policy visits_select_scoped
  on public.visits
  for select
  to authenticated
  using (
    public.is_guard_on_shift(society_id)
    or public.has_approved_role(society_id, 'secretary')
    or (visit_type = 'general' and public.has_approved_role(society_id, 'resident'))
    or public.resident_can_view_visit(id, society_id)
  );

create policy visits_insert_guard
  on public.visits
  for insert
  to authenticated
  with check (
    public.is_guard_on_shift(society_id)
    and created_by_guard_id = (select auth.uid())
  );

create policy visits_update_guard_gate_status
  on public.visits
  for update
  to authenticated
  using (public.is_guard_on_shift(society_id))
  with check (public.is_guard_on_shift(society_id));

-- visit_houses: on-shift guards and secretaries see all house approval rows in their society;
-- residents see only their own house's row. Only on-shift guards insert pending rows.
-- Approval/rejection updates happen strictly via respond_to_visit() RPC, which continues
-- to work for residents even after the creating guard's shift has ended.
create policy visit_houses_select_scoped
  on public.visit_houses
  for select
  to authenticated
  using (
    public.is_guard_on_shift(society_id)
    or public.has_approved_role(society_id, 'secretary')
    or public.is_approved_resident_of_house(society_id, house_id)
  );

create policy visit_houses_insert_guard_pending
  on public.visit_houses
  for insert
  to authenticated
  with check (
    public.is_guard_on_shift(society_id)
    and status = 'pending'
    and responded_by is null
    and responded_at is null
  );

-- push_subscriptions: each authenticated user can access only their own rows.
create policy push_subscriptions_select_own
  on public.push_subscriptions
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy push_subscriptions_insert_own
  on public.push_subscriptions
  for insert
  to authenticated
  with check (user_id = (select auth.uid()));

create policy push_subscriptions_update_own
  on public.push_subscriptions
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy push_subscriptions_delete_own
  on public.push_subscriptions
  for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- ============================================================================
-- 7. EXPLICIT GRANTS (zero access for anon/public; least-privilege for authenticated)
-- ============================================================================

revoke all on all tables in schema public from public, anon, authenticated;

grant select, update (name, address, total_flats)
  on public.societies to authenticated;

grant select,
  insert (id, name),
  update (name, updated_at)
  on public.profiles to authenticated;

grant select,
  insert (society_id, block, flat),
  update (block, flat),
  delete
  on public.houses to authenticated;

grant select,
  update (status, responded_by, responded_at, note)
  on public.memberships to authenticated;

grant select,
  insert (society_id, guard_user_id, gate_name, shift_start, shift_end, shift_start_time, shift_end_time, is_active, assigned_by),
  update (gate_name, shift_start, shift_end, shift_start_time, shift_end_time, is_active, assigned_by),
  delete
  on public.guard_shifts to authenticated;

grant select,
  insert (society_id, name, phone, purpose, company, vehicle_number, photo_url, is_frequent, created_by),
  update (name, phone, purpose, company, vehicle_number, photo_url, is_frequent, updated_at),
  delete
  on public.visitors to authenticated;

grant select,
  insert (society_id, visitor_id, visitor_name, visitor_phone, purpose, company, vehicle_number, visit_type, created_by_guard_id, raw_transcript),
  update (gate_status, in_at, out_at)
  on public.visits to authenticated;

grant select,
  insert (society_id, visit_id, house_id, note)
  on public.visit_houses to authenticated;

grant select,
  insert (user_id, endpoint, p256dh, auth, device_label),
  update (endpoint, p256dh, auth, device_label, updated_at),
  delete
  on public.push_subscriptions to authenticated;

-- ============================================================================
-- 8. REALTIME
-- ============================================================================

-- Enable Supabase Realtime replication for visits and visit_houses.
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'visits'
  ) then
    alter publication supabase_realtime add table public.visits;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'visit_houses'
  ) then
    alter publication supabase_realtime add table public.visit_houses;
  end if;
end $$;
