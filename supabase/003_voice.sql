-- KnockIn Migration: 003_voice.sql
-- Safe to run on top of supabase/schema.sql and supabase/002_workflow.sql.
-- Do not edit schema.sql or 002_workflow.sql.

-- Store the visitor's spoken/entered occupation explicitly (nullable; never invented).
alter table public.visitors
  add column if not exists occupation text;

-- Allow authenticated clients (still restricted to on-shift guards by RLS)
-- to insert and update occupation without opening otp_verified* columns.
grant insert (occupation),
  update (occupation)
  on public.visitors to authenticated;
