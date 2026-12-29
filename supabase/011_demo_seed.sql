-- Knockin Demo Seed: 011_demo_seed.sql
-- CLEARLY FAKE DEMO DATA ONLY. No secret keys. Safe to re-run (idempotent).
--
-- PREREQUISITE (run in Supabase Dashboard BEFORE executing this SQL):
--   1. Run schema.sql through 010_shift_modes.sql in order.
--   2. In Supabase Dashboard -> Authentication -> Providers -> Phone ->
--      "Test Phone Numbers and OTPs", add these 7 fake test numbers (OTP 123456):
--        +919000000001=123456   (Secretary  - Meera Sharma Demo)
--        +919000000002=123456   (Guard 1    - Rajesh Kumar Demo, Morning 06:00-14:00)
--        +919000000003=123456   (Guard 2    - Suresh Yadav Demo, Evening 14:00-22:00)
--        +919000000004=123456   (Guard 3    - Vikram Singh Demo, Night   22:00-06:00)
--        +919000000005=123456   (Resident 1 - Ananya Verma Demo, A-101)
--        +919000000006=123456   (Resident 2 - Rohan Kulkarni Demo, A-202)
--        +919000000007=123456   (Resident 3 - Priya Nair Demo, B-301)
--   3. Sign in once with each of those 7 numbers in the app (or create them under
--      Authentication -> Users with Phone confirmed) so their auth.users rows exist.
--   4. Run this SQL file in Supabase SQL Editor.

do $$
declare
  v_sec_uid uuid;
  v_g1_uid uuid;
  v_g2_uid uuid;
  v_g3_uid uuid;
  v_r1_uid uuid;
  v_r2_uid uuid;
  v_r3_uid uuid;
  v_missing text[] := array[]::text[];

  v_society_id uuid;
  v_h_a101 uuid;
  v_h_a202 uuid;
  v_h_b301 uuid;

  v_vis_maid uuid;
  v_vis_new_maid uuid;
  v_vis_delivery uuid;
  v_vis_garbage uuid;
  v_vis_sweeper uuid;
  v_vis_veg uuid;
  v_vis_iron uuid;
  v_vis_friend1 uuid;
  v_vis_friend2 uuid;
  v_vis_plumber uuid;
  v_vis_tanker uuid;
begin
  -- Look up auth.users by phone (accepts "+919000..." or "919000..." format).
  select id into v_sec_uid from auth.users where phone in ('+919000000001', '919000000001') limit 1;
  select id into v_g1_uid  from auth.users where phone in ('+919000000002', '919000000002') limit 1;
  select id into v_g2_uid  from auth.users where phone in ('+919000000003', '919000000003') limit 1;
  select id into v_g3_uid  from auth.users where phone in ('+919000000004', '919000000004') limit 1;
  select id into v_r1_uid  from auth.users where phone in ('+919000000005', '919000000005') limit 1;
  select id into v_r2_uid  from auth.users where phone in ('+919000000006', '919000000006') limit 1;
  select id into v_r3_uid  from auth.users where phone in ('+919000000007', '919000000007') limit 1;

  if v_sec_uid is null then v_missing := array_append(v_missing, '+919000000001'); end if;
  if v_g1_uid  is null then v_missing := array_append(v_missing, '+919000000002'); end if;
  if v_g2_uid  is null then v_missing := array_append(v_missing, '+919000000003'); end if;
  if v_g3_uid  is null then v_missing := array_append(v_missing, '+919000000004'); end if;
  if v_r1_uid  is null then v_missing := array_append(v_missing, '+919000000005'); end if;
  if v_r2_uid  is null then v_missing := array_append(v_missing, '+919000000006'); end if;
  if v_r3_uid  is null then v_missing := array_append(v_missing, '+919000000007'); end if;

  if array_length(v_missing, 1) > 0 then
    raise exception 'Missing auth.users for test phone number(s): %. Add them in Supabase Phone Test Numbers and sign in once with each (or create them in Authentication -> Users) before running 011_demo_seed.sql.',
      array_to_string(v_missing, ', ');
  end if;

  -- Ensure clearly fake profiles exist and have readable names.
  insert into public.profiles (id, name, phone, photo_path)
  values
    (v_sec_uid, 'Meera Sharma (Demo Secretary)', '+919000000001', 'members/' || v_sec_uid || '/demo-avatar.jpg'),
    (v_g1_uid,  'Rajesh Kumar (Demo Guard)',     '+919000000002', 'members/' || v_g1_uid  || '/demo-avatar.jpg'),
    (v_g2_uid,  'Suresh Yadav (Demo Guard)',     '+919000000003', 'members/' || v_g2_uid  || '/demo-avatar.jpg'),
    (v_g3_uid,  'Vikram Singh (Demo Guard)',     '+919000000004', 'members/' || v_g3_uid  || '/demo-avatar.jpg'),
    (v_r1_uid,  'Ananya Verma (Demo Resident)',  '+919000000005', 'members/' || v_r1_uid  || '/demo-avatar.jpg'),
    (v_r2_uid,  'Rohan Kulkarni (Demo Resident)','+919000000006', 'members/' || v_r2_uid  || '/demo-avatar.jpg'),
    (v_r3_uid,  'Priya Nair (Demo Resident)',    '+919000000007', 'members/' || v_r3_uid  || '/demo-avatar.jpg')
  on conflict (id) do update
    set name = excluded.name,
        photo_path = coalesce(public.profiles.photo_path, excluded.photo_path);

  -- Create or fetch demo society (3 shifts/day default).
  insert into public.societies (name, code, address, total_flats, shifts_per_day, created_by)
  values (
    'Demo Lotus Residency',
    'DEMO2026',
    '123 Fake Lane, Demo Nagar, Pune 411000',
    3,
    3,
    v_sec_uid
  )
  on conflict (code) do update
    set name = excluded.name,
        shifts_per_day = 3
  returning id into v_society_id;

  -- Create 3 demo flats.
  insert into public.houses (society_id, block, flat)
  values (v_society_id, 'A', '101')
  on conflict (society_id, block, flat) do update set flat = excluded.flat
  returning id into v_h_a101;

  insert into public.houses (society_id, block, flat)
  values (v_society_id, 'A', '202')
  on conflict (society_id, block, flat) do update set flat = excluded.flat
  returning id into v_h_a202;

  insert into public.houses (society_id, block, flat)
  values (v_society_id, 'B', '301')
  on conflict (society_id, block, flat) do update set flat = excluded.flat
  returning id into v_h_b301;

  -- Memberships: 1 secretary, 3 guards (no flat), 3 residents (1 per flat).
  insert into public.memberships (society_id, user_id, role, house_id, residents_count, status, responded_by, responded_at, note)
  values
    (v_society_id, v_sec_uid, 'secretary', v_h_a101, 2,    'approved', v_sec_uid, now(), 'Demo secretary'),
    (v_society_id, v_g1_uid,  'guard',     null,     null, 'approved', v_sec_uid, now(), 'Demo morning guard'),
    (v_society_id, v_g2_uid,  'guard',     null,     null, 'approved', v_sec_uid, now(), 'Demo evening guard'),
    (v_society_id, v_g3_uid,  'guard',     null,     null, 'approved', v_sec_uid, now(), 'Demo night guard'),
    (v_society_id, v_r1_uid,  'resident',  v_h_a101, 3,    'approved', v_sec_uid, now(), 'Demo resident A-101'),
    (v_society_id, v_r2_uid,  'resident',  v_h_a202, 2,    'approved', v_sec_uid, now(), 'Demo resident A-202'),
    (v_society_id, v_r3_uid,  'resident',  v_h_b301, 4,    'approved', v_sec_uid, now(), 'Demo resident B-301')
  on conflict (user_id, society_id) do update
    set role = excluded.role,
        house_id = excluded.house_id,
        residents_count = excluded.residents_count,
        status = 'approved',
        responded_by = v_sec_uid,
        responded_at = coalesce(public.memberships.responded_at, now());

  -- Replace demo shifts for the 3 guards (Morning, Evening, Night IST).
  delete from public.guard_shifts
  where society_id = v_society_id
    and guard_user_id in (v_g1_uid, v_g2_uid, v_g3_uid);

  insert into public.guard_shifts (
    society_id, guard_user_id, gate_name, shift_start_time, shift_end_time, is_active, assigned_by, change_note
  )
  values
    (v_society_id, v_g1_uid, 'Main Gate', '06:00:00'::time, '14:00:00'::time, true, v_sec_uid, 'Demo morning shift'),
    (v_society_id, v_g2_uid, 'Main Gate', '14:00:00'::time, '22:00:00'::time, true, v_sec_uid, 'Demo evening shift'),
    (v_society_id, v_g3_uid, 'Main Gate', '22:00:00'::time, '06:00:00'::time, true, v_sec_uid, 'Demo night shift');

  -- Helper: insert demo visitors once per society + fake phone.
  -- 1. Maid (repeat, verified, OTP verified)
  select id into v_vis_maid from public.visitors where society_id = v_society_id and phone = '9800000101' limit 1;
  if v_vis_maid is null then
    insert into public.visitors (society_id, name, phone, occupation, purpose, photo_url, is_frequent, otp_verified, otp_verified_at, otp_verified_by, created_by)
    values (v_society_id, 'Sunita Devi (Demo)', '9800000101', 'Maid', 'Maid', 'visitors/' || v_society_id || '/demo-maid-sunita.jpg', true, true, now() - interval '10 days', v_g1_uid, v_g1_uid)
    returning id into v_vis_maid;
  end if;

  -- 2. New maid (not yet verified)
  select id into v_vis_new_maid from public.visitors where society_id = v_society_id and phone = '9800000102' limit 1;
  if v_vis_new_maid is null then
    insert into public.visitors (society_id, name, phone, occupation, purpose, photo_url, is_frequent, otp_verified, created_by)
    values (v_society_id, 'Kavita Bai (Demo)', '9800000102', 'New Maid', 'New Maid', 'visitors/' || v_society_id || '/demo-new-maid-kavita.jpg', false, false, v_g1_uid)
    returning id into v_vis_new_maid;
  end if;

  -- 3. Delivery (repeat, verified, OTP verified)
  select id into v_vis_delivery from public.visitors where society_id = v_society_id and phone = '9800000103' limit 1;
  if v_vis_delivery is null then
    insert into public.visitors (society_id, name, phone, occupation, purpose, company, photo_url, is_frequent, otp_verified, otp_verified_at, otp_verified_by, created_by)
    values (v_society_id, 'Arjun Patel (Demo)', '9800000103', 'Delivery', 'Delivery', 'DemoExpress', 'visitors/' || v_society_id || '/demo-delivery-arjun.jpg', true, true, now() - interval '5 days', v_g2_uid, v_g2_uid)
    returning id into v_vis_delivery;
  end if;

  -- 4. Garbage collector (general, OTP verified)
  select id into v_vis_garbage from public.visitors where society_id = v_society_id and phone = '9800000104' limit 1;
  if v_vis_garbage is null then
    insert into public.visitors (society_id, name, phone, occupation, purpose, photo_url, is_frequent, otp_verified, otp_verified_at, otp_verified_by, created_by)
    values (v_society_id, 'Ramesh Lal (Demo)', '9800000104', 'Garbage collector', 'Garbage collector', 'visitors/' || v_society_id || '/demo-garbage-ramesh.jpg', true, true, now() - interval '15 days', v_g1_uid, v_g1_uid)
    returning id into v_vis_garbage;
  end if;

  -- 5. Sweeper (general, OTP verified)
  select id into v_vis_sweeper from public.visitors where society_id = v_society_id and phone = '9800000105' limit 1;
  if v_vis_sweeper is null then
    insert into public.visitors (society_id, name, phone, occupation, purpose, photo_url, is_frequent, otp_verified, otp_verified_at, otp_verified_by, created_by)
    values (v_society_id, 'Geeta Devi (Demo)', '9800000105', 'Sweeper', 'Sweeper', 'visitors/' || v_society_id || '/demo-sweeper-geeta.jpg', true, true, now() - interval '12 days', v_g1_uid, v_g1_uid)
    returning id into v_vis_sweeper;
  end if;

  -- 6. Vegetable seller (general, OTP verified)
  select id into v_vis_veg from public.visitors where society_id = v_society_id and phone = '9800000106' limit 1;
  if v_vis_veg is null then
    insert into public.visitors (society_id, name, phone, occupation, purpose, photo_url, is_frequent, otp_verified, otp_verified_at, otp_verified_by, created_by)
    values (v_society_id, 'Mohan Gupta (Demo)', '9800000106', 'Vegetable seller', 'Vegetable seller', 'visitors/' || v_society_id || '/demo-veg-mohan.jpg', true, true, now() - interval '6 days', v_g1_uid, v_g1_uid)
    returning id into v_vis_veg;
  end if;

  -- 7. Ironing person (repeat verified by residents, OTP pending -> "Resident verified")
  select id into v_vis_iron from public.visitors where society_id = v_society_id and phone = '9800000107' limit 1;
  if v_vis_iron is null then
    insert into public.visitors (society_id, name, phone, occupation, purpose, photo_url, is_frequent, otp_verified, created_by)
    values (v_society_id, 'Harish Tailor (Demo)', '9800000107', 'Ironing person', 'Ironing person', 'visitors/' || v_society_id || '/demo-iron-harish.jpg', true, false, v_g2_uid)
    returning id into v_vis_iron;
  end if;

  -- 8. Friend 1 (repeat verified for A-101)
  select id into v_vis_friend1 from public.visitors where society_id = v_society_id and phone = '9800000108' limit 1;
  if v_vis_friend1 is null then
    insert into public.visitors (society_id, name, phone, occupation, purpose, photo_url, is_frequent, otp_verified, created_by)
    values (v_society_id, 'Neha Joshi (Demo)', '9800000108', 'Friend', 'Friend', 'visitors/' || v_society_id || '/demo-friend-neha.jpg', true, false, v_g2_uid)
    returning id into v_vis_friend1;
  end if;

  -- 9. Friend 2 (new / waiting for A-202)
  select id into v_vis_friend2 from public.visitors where society_id = v_society_id and phone = '9800000109' limit 1;
  if v_vis_friend2 is null then
    insert into public.visitors (society_id, name, phone, occupation, purpose, photo_url, is_frequent, otp_verified, created_by)
    values (v_society_id, 'Karan Malhotra (Demo)', '9800000109', 'Friend', 'Friend', 'visitors/' || v_society_id || '/demo-friend-karan.jpg', false, false, v_g2_uid)
    returning id into v_vis_friend2;
  end if;

  -- 10. Repeat visitor: Plumber (verified for B-301, OTP verified)
  select id into v_vis_plumber from public.visitors where society_id = v_society_id and phone = '9800000110' limit 1;
  if v_vis_plumber is null then
    insert into public.visitors (society_id, name, phone, occupation, purpose, photo_url, is_frequent, otp_verified, otp_verified_at, otp_verified_by, created_by)
    values (v_society_id, 'Deepak Sharma (Demo)', '9800000110', 'Plumber', 'Plumber', 'visitors/' || v_society_id || '/demo-plumber-deepak.jpg', true, true, now() - interval '8 days', v_g1_uid, v_g1_uid)
    returning id into v_vis_plumber;
  end if;

  -- 11. Repeat general visitor: Water tanker (OTP verified)
  select id into v_vis_tanker from public.visitors where society_id = v_society_id and phone = '9800000111' limit 1;
  if v_vis_tanker is null then
    insert into public.visitors (society_id, name, phone, occupation, purpose, vehicle_number, photo_url, is_frequent, otp_verified, otp_verified_at, otp_verified_by, created_by)
    values (v_society_id, 'Santosh Kumar (Demo)', '9800000111', 'Water tanker', 'Water tanker', 'MH-12-DEMO-01', 'visitors/' || v_society_id || '/demo-tanker-santosh.jpg', true, true, now() - interval '4 days', v_g3_uid, v_g3_uid)
    returning id into v_vis_tanker;
  end if;

  -- Seed verifications for repeat visitors so return visits auto-approve.
  insert into public.visitor_house_verifications (society_id, visitor_id, house_id, verified_by, verified_at)
  values
    (v_society_id, v_vis_maid,     v_h_a101, v_r1_uid, now() - interval '10 days'),
    (v_society_id, v_vis_maid,     v_h_a202, v_r2_uid, now() - interval '9 days'),
    (v_society_id, v_vis_delivery, v_h_a101, v_r1_uid, now() - interval '5 days'),
    (v_society_id, v_vis_iron,     v_h_a202, v_r2_uid, now() - interval '7 days'),
    (v_society_id, v_vis_iron,     v_h_b301, v_r3_uid, now() - interval '7 days'),
    (v_society_id, v_vis_friend1,  v_h_a101, v_r1_uid, now() - interval '3 days'),
    (v_society_id, v_vis_plumber,  v_h_b301, v_r3_uid, now() - interval '8 days')
  on conflict (visitor_id, house_id) do nothing;

  -- Seed sample visits only if this demo society has no visits yet (keeps re-runs clean).
  if not exists (select 1 from public.visits where society_id = v_society_id) then
    declare
      v_id uuid;
    begin
      -- Repeat maid currently IN (auto-approved for A-101 & A-202)
      insert into public.visits (society_id, visitor_id, visitor_name, visitor_phone, purpose, visit_type, gate_status, created_by_guard_id, in_at, created_at)
      values (v_society_id, v_vis_maid, 'Sunita Devi (Demo)', '9800000101', 'Maid', 'houses', 'in', v_g1_uid, now() - interval '45 minutes', now() - interval '45 minutes')
      returning id into v_id;
      insert into public.visit_houses (society_id, visit_id, house_id) values (v_society_id, v_id, v_h_a101), (v_society_id, v_id, v_h_a202);

      -- New maid waiting for B-301
      insert into public.visits (society_id, visitor_id, visitor_name, visitor_phone, purpose, visit_type, gate_status, created_by_guard_id, created_at)
      values (v_society_id, v_vis_new_maid, 'Kavita Bai (Demo)', '9800000102', 'New Maid', 'houses', 'waiting', v_g1_uid, now() - interval '15 minutes')
      returning id into v_id;
      insert into public.visit_houses (society_id, visit_id, house_id) values (v_society_id, v_id, v_h_b301);

      -- Friend waiting for A-202
      insert into public.visits (society_id, visitor_id, visitor_name, visitor_phone, purpose, visit_type, gate_status, created_by_guard_id, created_at)
      values (v_society_id, v_vis_friend2, 'Karan Malhotra (Demo)', '9800000109', 'Friend', 'houses', 'waiting', v_g2_uid, now() - interval '10 minutes')
      returning id into v_id;
      insert into public.visit_houses (society_id, visit_id, house_id) values (v_society_id, v_id, v_h_a202);

      -- Sweeper currently IN (general visit)
      insert into public.visits (society_id, visitor_id, visitor_name, visitor_phone, purpose, visit_type, gate_status, created_by_guard_id, in_at, created_at)
      values (v_society_id, v_vis_sweeper, 'Geeta Devi (Demo)', '9800000105', 'Sweeper', 'general', 'in', v_g1_uid, now() - interval '30 minutes', now() - interval '30 minutes');

      -- Garbage collector completed (general visit)
      insert into public.visits (society_id, visitor_id, visitor_name, visitor_phone, purpose, visit_type, gate_status, created_by_guard_id, in_at, out_at, created_at)
      values (v_society_id, v_vis_garbage, 'Ramesh Lal (Demo)', '9800000104', 'Garbage collector', 'general', 'out', v_g1_uid, now() - interval '3 hours', now() - interval '2 hours 40 minutes', now() - interval '3 hours');

      -- Vegetable seller completed (general visit)
      insert into public.visits (society_id, visitor_id, visitor_name, visitor_phone, purpose, visit_type, gate_status, created_by_guard_id, in_at, out_at, created_at)
      values (v_society_id, v_vis_veg, 'Mohan Gupta (Demo)', '9800000106', 'Vegetable seller', 'general', 'out', v_g1_uid, now() - interval '1 day', now() - interval '23 hours', now() - interval '1 day');

      -- Delivery repeat completed (A-101)
      insert into public.visits (society_id, visitor_id, visitor_name, visitor_phone, purpose, company, visit_type, gate_status, created_by_guard_id, in_at, out_at, created_at)
      values (v_society_id, v_vis_delivery, 'Arjun Patel (Demo)', '9800000103', 'Delivery', 'DemoExpress', 'houses', 'out', v_g2_uid, now() - interval '6 hours', now() - interval '5 hours 50 minutes', now() - interval '6 hours')
      returning id into v_id;
      insert into public.visit_houses (society_id, visit_id, house_id) values (v_society_id, v_id, v_h_a101);

      -- Ironing person completed (A-202 & B-301)
      insert into public.visits (society_id, visitor_id, visitor_name, visitor_phone, purpose, visit_type, gate_status, created_by_guard_id, in_at, out_at, created_at)
      values (v_society_id, v_vis_iron, 'Harish Tailor (Demo)', '9800000107', 'Ironing person', 'houses', 'out', v_g2_uid, now() - interval '2 days', now() - interval '1 day 23 hours', now() - interval '2 days')
      returning id into v_id;
      insert into public.visit_houses (society_id, visit_id, house_id) values (v_society_id, v_id, v_h_a202), (v_society_id, v_id, v_h_b301);

      -- Friend repeat completed (A-101)
      insert into public.visits (society_id, visitor_id, visitor_name, visitor_phone, purpose, visit_type, gate_status, created_by_guard_id, in_at, out_at, created_at)
      values (v_society_id, v_vis_friend1, 'Neha Joshi (Demo)', '9800000108', 'Friend', 'houses', 'out', v_g2_uid, now() - interval '2 days', now() - interval '1 day 22 hours', now() - interval '2 days')
      returning id into v_id;
      insert into public.visit_houses (society_id, visit_id, house_id) values (v_society_id, v_id, v_h_a101);

      -- Plumber repeat completed (B-301)
      insert into public.visits (society_id, visitor_id, visitor_name, visitor_phone, purpose, visit_type, gate_status, created_by_guard_id, in_at, out_at, created_at)
      values (v_society_id, v_vis_plumber, 'Deepak Sharma (Demo)', '9800000110', 'Plumber', 'houses', 'out', v_g1_uid, now() - interval '3 days', now() - interval '2 days 22 hours', now() - interval '3 days')
      returning id into v_id;
      insert into public.visit_houses (society_id, visit_id, house_id) values (v_society_id, v_id, v_h_b301);

      -- Water tanker repeat completed (general visit)
      insert into public.visits (society_id, visitor_id, visitor_name, visitor_phone, purpose, vehicle_number, visit_type, gate_status, created_by_guard_id, in_at, out_at, created_at)
      values (v_society_id, v_vis_tanker, 'Santosh Kumar (Demo)', '9800000111', 'Water tanker', 'MH-12-DEMO-01', 'general', 'out', v_g3_uid, now() - interval '2 days', now() - interval '1 day 23 hours 30 minutes', now() - interval '2 days');
    end;
  end if;

  raise notice 'Demo Lotus Residency (DEMO2026) ready: 1 secretary, 3 guards (morning/evening/night), 3 flats (A-101, A-202, B-301), 3 residents, 11 demo visitors.';
end $$;
