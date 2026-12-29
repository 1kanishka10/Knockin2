-- KnockIn Migration: 008_retention_cleanup.sql
-- Safe to run on top of supabase/schema.sql through supabase/007_visitor_profiles.sql.
-- Do not edit older SQL files. Keeps RLS enabled on every table, zero anon access,
-- and set search_path = '' on every SECURITY DEFINER function.

-- ============================================================================
-- 1. PENDING PHOTO DELETIONS QUEUE (RLS ON, SERVICE_ROLE ONLY)
-- ============================================================================

-- Queues unreferenced visitors/ photo paths in the same transaction as DB row
-- deletion. The server removes a row here only after Supabase Storage API
-- deletion succeeds, retrying any leftovers on subsequent runs.
create table if not exists public.pending_photo_deletions (
  photo_path text primary key check (
    btrim(photo_path) <> ''
    and left(photo_path, 9) = 'visitors/'
    and position('..' in photo_path) = 0
  ),
  created_at timestamptz not null default now(),
  attempts integer not null default 0 check (attempts >= 0),
  last_error text,
  last_attempt_at timestamptz
);

create index if not exists pending_photo_deletions_created_at_idx
  on public.pending_photo_deletions (created_at asc);

alter table public.pending_photo_deletions enable row level security;

revoke all on public.pending_photo_deletions from public, anon, authenticated;
grant select, insert, update, delete on public.pending_photo_deletions to service_role;

-- ============================================================================
-- 2. EXPLICIT SERVICE_ROLE GRANTS FOR RETENTION CLEANUP
-- ============================================================================

grant select, delete
  on public.visits, public.visitors, public.visit_houses, public.visitor_house_verifications
  to service_role;

-- ============================================================================
-- 3. DRY-RUN PREVIEW RPC (SERVICE_ROLE ONLY; ALLOWS CUSTOM CUTOFF)
-- ============================================================================

create or replace function public.preview_retention_cleanup(
  p_cutoff timestamptz default (now() - interval '1 year')
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cutoff timestamptz := coalesce(p_cutoff, now() - interval '1 year');
  v_visitor_ids uuid[];
  v_orphan_visit_ids uuid[];
  v_visitor_visit_count integer := 0;
  v_orphan_visit_count integer := 0;
  v_visit_houses_count integer := 0;
  v_verifications_count integer := 0;
  v_eligible_photos_count integer := 0;
  v_pending_photos_count integer := 0;
  v_skipped_inside_visitors integer := 0;
  v_skipped_inside_orphans integer := 0;
begin
  select coalesce(array_agg(vis.id), '{}'::uuid[])
    into v_visitor_ids
  from public.visitors vis
  where not exists (
    select 1
    from public.visits v
    where v.visitor_id = vis.id
      and v.gate_status = 'in'
  )
  and coalesce(
    (
      select max(greatest(v.created_at, coalesce(v.in_at, v.created_at), coalesce(v.out_at, v.created_at)))
      from public.visits v
      where v.visitor_id = vis.id
    ),
    greatest(vis.created_at, vis.updated_at)
  ) < v_cutoff;

  select coalesce(array_agg(v.id), '{}'::uuid[])
    into v_orphan_visit_ids
  from public.visits v
  where v.visitor_id is null
    and v.gate_status <> 'in'
    and greatest(v.created_at, coalesce(v.in_at, v.created_at), coalesce(v.out_at, v.created_at)) < v_cutoff;

  select count(*)::integer
    into v_visitor_visit_count
  from public.visits v
  where v.visitor_id = any(v_visitor_ids);

  v_orphan_visit_count := coalesce(array_length(v_orphan_visit_ids, 1), 0);

  select count(*)::integer
    into v_visit_houses_count
  from public.visit_houses vh
  where vh.visit_id in (
    select v.id
    from public.visits v
    where v.visitor_id = any(v_visitor_ids)
       or v.id = any(v_orphan_visit_ids)
  );

  select count(*)::integer
    into v_verifications_count
  from public.visitor_house_verifications vhv
  where vhv.visitor_id = any(v_visitor_ids);

  -- Count distinct visitors/ paths that would become unreferenced after deleting
  -- the eligible rows above (never counts members/ paths).
  select count(*)::integer
    into v_eligible_photos_count
  from (
    select distinct c.photo_path
    from (
      select vis.photo_url as photo_path
      from public.visitors vis
      where vis.id = any(v_visitor_ids)
      union
      select v.visitor_photo_path as photo_path
      from public.visits v
      where v.visitor_id = any(v_visitor_ids)
         or v.id = any(v_orphan_visit_ids)
    ) c
    where c.photo_path is not null
      and btrim(c.photo_path) <> ''
      and left(c.photo_path, 9) = 'visitors/'
      and position('..' in c.photo_path) = 0
      and not exists (
        select 1
        from public.visits v_keep
        where v_keep.visitor_photo_path = c.photo_path
          and coalesce(v_keep.visitor_id, '00000000-0000-0000-0000-000000000000'::uuid) <> all(v_visitor_ids)
          and v_keep.id <> all(v_orphan_visit_ids)
      )
      and not exists (
        select 1
        from public.visitors vis_keep
        where vis_keep.photo_url = c.photo_path
          and vis_keep.id <> all(v_visitor_ids)
      )
  ) unref;

  select count(*)::integer
    into v_pending_photos_count
  from public.pending_photo_deletions;

  select count(*)::integer
    into v_skipped_inside_visitors
  from public.visitors vis
  where exists (
    select 1
    from public.visits v
    where v.visitor_id = vis.id
      and v.gate_status = 'in'
  );

  select count(*)::integer
    into v_skipped_inside_orphans
  from public.visits v
  where v.visitor_id is null
    and v.gate_status = 'in';

  return jsonb_build_object(
    'dryRun', true,
    'cutoff', v_cutoff,
    'eligibleVisitors', coalesce(array_length(v_visitor_ids, 1), 0),
    'eligibleVisitorVisits', v_visitor_visit_count,
    'eligibleOrphanVisits', v_orphan_visit_count,
    'eligibleVisitHouses', v_visit_houses_count,
    'eligibleVerifications', v_verifications_count,
    'eligiblePhotos', v_eligible_photos_count,
    'pendingPhotos', v_pending_photos_count,
    'skippedInsideVisitors', v_skipped_inside_visitors,
    'skippedInsideOrphans', v_skipped_inside_orphans
  );
end;
$$;

-- ============================================================================
-- 4. LIVE DELETE RPC (SERVICE_ROLE ONLY; REJECTS CUTOFF NEWER THAN 1 YEAR)
-- ============================================================================

create or replace function public.delete_expired_visitor_data(
  p_cutoff timestamptz default (now() - interval '1 year')
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cutoff timestamptz := coalesce(p_cutoff, now() - interval '1 year');
  v_min_cutoff timestamptz := now() - interval '1 year';
  v_visitor_ids uuid[] := '{}'::uuid[];
  v_orphan_visit_ids uuid[] := '{}'::uuid[];
  v_candidate_photos text[] := '{}'::text[];
  v_deleted_visitor_visits integer := 0;
  v_deleted_orphan_visits integer := 0;
  v_deleted_visitors integer := 0;
  v_deleted_visit_houses integer := 0;
  v_deleted_verifications integer := 0;
  v_queued_photos integer := 0;
  v_skipped_inside_visitors integer := 0;
  v_skipped_inside_orphans integer := 0;
begin
  if v_cutoff > v_min_cutoff then
    raise exception 'Live retention cleanup cutoff must be at least one year ago (received %, latest allowed %)',
      v_cutoff, v_min_cutoff
      using errcode = '22023';
  end if;

  -- Lock candidate visitors first.
  select coalesce(array_agg(sub.id), '{}'::uuid[])
    into v_visitor_ids
  from (
    select vis.id
    from public.visitors vis
    where not exists (
      select 1
      from public.visits v
      where v.visitor_id = vis.id
        and v.gate_status = 'in'
    )
    and coalesce(
      (
        select max(greatest(v.created_at, coalesce(v.in_at, v.created_at), coalesce(v.out_at, v.created_at)))
        from public.visits v
        where v.visitor_id = vis.id
      ),
      greatest(vis.created_at, vis.updated_at)
    ) < v_cutoff
    for update
  ) sub;

  -- Lock all visits belonging to those visitors and re-verify none became active/recent.
  if coalesce(array_length(v_visitor_ids, 1), 0) > 0 then
    perform 1
    from public.visits v
    where v.visitor_id = any(v_visitor_ids)
    for update;

    select coalesce(array_agg(vis.id), '{}'::uuid[])
      into v_visitor_ids
    from public.visitors vis
    where vis.id = any(v_visitor_ids)
      and not exists (
        select 1
        from public.visits v
        where v.visitor_id = vis.id
          and v.gate_status = 'in'
      )
      and coalesce(
        (
          select max(greatest(v.created_at, coalesce(v.in_at, v.created_at), coalesce(v.out_at, v.created_at)))
          from public.visits v
          where v.visitor_id = vis.id
        ),
        greatest(vis.created_at, vis.updated_at)
      ) < v_cutoff;
  end if;

  -- Lock eligible orphaned visits (visitor_id is null because profile was removed).
  select coalesce(array_agg(sub.id), '{}'::uuid[])
    into v_orphan_visit_ids
  from (
    select v.id
    from public.visits v
    where v.visitor_id is null
      and v.gate_status <> 'in'
      and greatest(v.created_at, coalesce(v.in_at, v.created_at), coalesce(v.out_at, v.created_at)) < v_cutoff
    for update
  ) sub;

  -- Collect candidate photo paths before deleting DB rows.
  select coalesce(array_agg(distinct c.photo_path), '{}'::text[])
    into v_candidate_photos
  from (
    select vis.photo_url as photo_path
    from public.visitors vis
    where vis.id = any(v_visitor_ids)
    union
    select v.visitor_photo_path as photo_path
    from public.visits v
    where v.visitor_id = any(v_visitor_ids)
       or v.id = any(v_orphan_visit_ids)
  ) c
  where c.photo_path is not null
    and btrim(c.photo_path) <> ''
    and left(c.photo_path, 9) = 'visitors/'
    and position('..' in c.photo_path) = 0;

  -- Count linked rows that will cascade.
  select count(*)::integer
    into v_deleted_visit_houses
  from public.visit_houses vh
  where vh.visit_id in (
    select v.id
    from public.visits v
    where v.visitor_id = any(v_visitor_ids)
       or v.id = any(v_orphan_visit_ids)
  );

  select count(*)::integer
    into v_deleted_verifications
  from public.visitor_house_verifications vhv
  where vhv.visitor_id = any(v_visitor_ids);

  -- Delete visits BEFORE visitors (so visits.visitor_id ON DELETE SET NULL never strands them).
  if coalesce(array_length(v_visitor_ids, 1), 0) > 0 then
    delete from public.visits v
    where v.visitor_id = any(v_visitor_ids);
    get diagnostics v_deleted_visitor_visits = row_count;
  end if;

  if coalesce(array_length(v_orphan_visit_ids, 1), 0) > 0 then
    delete from public.visits v
    where v.id = any(v_orphan_visit_ids);
    get diagnostics v_deleted_orphan_visits = row_count;
  end if;

  if coalesce(array_length(v_visitor_ids, 1), 0) > 0 then
    delete from public.visitors vis
    where vis.id = any(v_visitor_ids);
    get diagnostics v_deleted_visitors = row_count;
  end if;

  -- Queue unreferenced visitors/ photo paths in the SAME transaction for Storage API deletion.
  if coalesce(array_length(v_candidate_photos, 1), 0) > 0 then
    insert into public.pending_photo_deletions (photo_path)
    select distinct p.photo_path
    from unnest(v_candidate_photos) as p(photo_path)
    where not exists (
      select 1
      from public.visits v
      where v.visitor_photo_path = p.photo_path
    )
    and not exists (
      select 1
      from public.visitors vis
      where vis.photo_url = p.photo_path
    )
    on conflict (photo_path) do nothing;
    get diagnostics v_queued_photos = row_count;
  end if;

  select count(*)::integer
    into v_skipped_inside_visitors
  from public.visitors vis
  where exists (
    select 1
    from public.visits v
    where v.visitor_id = vis.id
      and v.gate_status = 'in'
  );

  select count(*)::integer
    into v_skipped_inside_orphans
  from public.visits v
  where v.visitor_id is null
    and v.gate_status = 'in';

  return jsonb_build_object(
    'dryRun', false,
    'cutoff', v_cutoff,
    'deletedVisitors', v_deleted_visitors,
    'deletedVisitorVisits', v_deleted_visitor_visits,
    'deletedOrphanVisits', v_deleted_orphan_visits,
    'deletedVisitHouses', v_deleted_visit_houses,
    'deletedVerifications', v_deleted_verifications,
    'queuedPhotos', v_queued_photos,
    'skippedInsideVisitors', v_skipped_inside_visitors,
    'skippedInsideOrphans', v_skipped_inside_orphans
  );
end;
$$;

revoke all on function public.preview_retention_cleanup(timestamptz) from public, anon, authenticated;
revoke all on function public.delete_expired_visitor_data(timestamptz) from public, anon, authenticated;

grant execute on function public.preview_retention_cleanup(timestamptz) to service_role;
grant execute on function public.delete_expired_visitor_data(timestamptz) to service_role;
