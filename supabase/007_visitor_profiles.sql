-- KnockIn Migration: 007_visitor_profiles.sql
-- Safe to run on top of supabase/schema.sql through supabase/006_service_role_grants.sql.
-- Do not edit older SQL files. Keeps RLS enabled on every table, zero anon access,
-- and set search_path = '' on every SECURITY DEFINER function.

-- ============================================================================
-- 1. EXPLICIT SERVICE_ROLE GRANTS FOR /api/send-push
-- ============================================================================

grant select on public.visitor_house_verifications, public.visitors to service_role;

-- ============================================================================
-- 2. RPC: GET APPROVED RESIDENTS FOR A VISITOR'S VERIFIED FLATS (ON-SHIFT GUARD)
-- ============================================================================

create or replace function public.get_visitor_verified_residents(p_visitor_id uuid)
returns table (
  user_id uuid,
  name text,
  phone text,
  house_id uuid,
  block text,
  flat text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_society_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select vis.society_id
    into v_society_id
  from public.visitors vis
  where vis.id = p_visitor_id;

  if v_society_id is null then
    return;
  end if;

  if not public.is_guard_on_shift(v_society_id) then
    raise exception 'Only the guard currently on shift can view resident contact details'
      using errcode = '42501';
  end if;

  return query
  select
    m.user_id,
    p.name,
    p.phone,
    h.id as house_id,
    h.block,
    h.flat
  from public.visitor_house_verifications vhv
  join public.houses h
    on h.id = vhv.house_id
   and h.society_id = vhv.society_id
  join public.memberships m
    on m.society_id = vhv.society_id
   and m.house_id = vhv.house_id
   and m.role = 'resident'
   and m.status = 'approved'
  join public.profiles p
    on p.id = m.user_id
  where vhv.visitor_id = p_visitor_id
    and vhv.society_id = v_society_id
  order by h.block asc, h.flat asc, p.name asc;
end;
$$;

-- ============================================================================
-- 3. RPC: GET APPROVED RESIDENTS FOR A VISIT'S REQUESTED FLATS (ON-SHIFT GUARD)
-- ============================================================================

create or replace function public.get_visit_target_residents(p_visit_id uuid)
returns table (
  user_id uuid,
  name text,
  phone text,
  house_id uuid,
  block text,
  flat text,
  house_status text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_society_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select v.society_id
    into v_society_id
  from public.visits v
  where v.id = p_visit_id;

  if v_society_id is null then
    return;
  end if;

  if not public.is_guard_on_shift(v_society_id) then
    raise exception 'Only the guard currently on shift can view resident contact details'
      using errcode = '42501';
  end if;

  return query
  select
    m.user_id,
    p.name,
    p.phone,
    h.id as house_id,
    h.block,
    h.flat,
    vh.status as house_status
  from public.visit_houses vh
  join public.houses h
    on h.id = vh.house_id
   and h.society_id = vh.society_id
  join public.memberships m
    on m.society_id = vh.society_id
   and m.house_id = vh.house_id
   and m.role = 'resident'
   and m.status = 'approved'
  join public.profiles p
    on p.id = m.user_id
  where vh.visit_id = p_visit_id
    and vh.society_id = v_society_id
  order by h.block asc, h.flat asc, p.name asc;
end;
$$;

revoke all on function public.get_visitor_verified_residents(uuid) from public, anon;
revoke all on function public.get_visit_target_residents(uuid) from public, anon;

grant execute on function public.get_visitor_verified_residents(uuid) to authenticated;
grant execute on function public.get_visit_target_residents(uuid) to authenticated;
