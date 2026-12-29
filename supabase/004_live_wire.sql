-- KnockIn Migration: 004_live_wire.sql
-- Safe to run on top of supabase/schema.sql, supabase/002_workflow.sql,
-- and supabase/003_voice.sql. Do not edit older SQL files.

-- ============================================================================
-- 1. ADD 'unexpected' STATUS FOR "Wasn't expecting this"
-- ============================================================================

-- Allow 'unexpected' in visit_houses.status alongside pending/approved/rejected.
do $$
declare
  v_constraint_name text;
begin
  -- Drop any existing check constraint on visit_houses.status that restricts values
  -- to pending/approved/rejected (handles default inline constraint name safely).
  for v_constraint_name in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.visit_houses'::regclass
      and c.contype = 'c'
      and c.conname <> 'visit_houses_response_consistency_check'
      and pg_get_constraintdef(c.oid) ilike '%status%'
      and pg_get_constraintdef(c.oid) ilike '%rejected%'
  loop
    execute format('alter table public.visit_houses drop constraint %I', v_constraint_name);
  end loop;
end $$;

alter table public.visit_houses
  add constraint visit_houses_status_check
  check (status in ('pending', 'approved', 'rejected', 'unexpected'));

alter table public.visit_houses
  drop constraint if exists visit_houses_response_consistency_check;

alter table public.visit_houses
  add constraint visit_houses_response_consistency_check
  check (
    (status = 'pending' and responded_at is null)
    or (status in ('approved', 'rejected', 'unexpected') and responded_at is not null)
  );

-- ============================================================================
-- 2. UPDATE respond_to_visit() TO SUPPORT 'unexpected'
-- ============================================================================

-- Records a resident's decision for their house:
--   - 'approved': writes visitor_house_verifications ONLY for that house
--   - 'rejected' / 'unexpected': blocks entry for that house and removes any
--     existing verification record for that visitor + house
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

  if p_status not in ('approved', 'rejected', 'unexpected') then
    raise exception 'Status must be approved, rejected, or unexpected';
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
  elsif p_status in ('rejected', 'unexpected') and v_visitor_id is not null then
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

revoke all on function public.respond_to_visit(uuid, uuid, text, text) from public, anon;
grant execute on function public.respond_to_visit(uuid, uuid, text, text) to authenticated;
