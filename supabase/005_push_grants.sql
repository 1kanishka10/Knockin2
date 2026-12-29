-- KnockIn Migration: 005_push_grants.sql
-- Safe to run on top of supabase/schema.sql through supabase/004_live_wire.sql.
-- Do not edit older SQL files.

grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant select, delete on public.push_subscriptions to service_role;
