# KnockIn Contract

Voice-first society gate entry PWA (mobile-first, Android Chrome target).

Screens must **only** call functions exported from `src/services/` (or `AuthContext`, which wraps `getCurrentUser` / `signOut`) and must **never** import or call Supabase or Gemini directly.

---

## Core Rules

1. **Service boundary**: All backend/realtime/AI/push/storage access goes through `src/services/`. `src/services/supabaseClient.js` is internal to the services layer.
2. **Gemini API key security**: `GEMINI_API_KEY` and `GEMINI_MODEL` (default `gemini-3.5-flash-lite`, fallback `gemini-3.1-flash-lite`) have no `VITE_` prefix and are read exclusively inside serverless functions under `/api/` (`api/parse-voice.js`). Under `npm run dev`, Vite middleware in `vite.config.js` loads `.env.local` server-side and routes `/api/parse-voice` to the same handler.
3. **Onboarding & roles (`supabase/002_workflow.sql`)**:
   - Everyone joins as a `resident` with `block`/`flat`, case-insensitive society name + join code, display name, live camera photo (`members/<userId>/...`), and optional `residents_count`.
   - Creators verify phone OTP on `/login`, enter their name on `/create-society`, and become the approved `secretary`.
   - Secretaries promote approved non-secretary members to `guard` via `appoint_guard` RPC with a daily repeating shift: `morning` (`06:00–14:00`), `evening` (`14:00–22:00`), or `night` (`22:00–06:00`) in `Asia/Kolkata`. Old shifts for that guard are replaced.
4. **Private storage bucket `photos`**:
   - Member photos: `members/<user_id>/<filename>` (own photo; secretary sees members/applicants in their society).
   - Visitor photos: `visitors/<society_id>/<filename>` (on-shift guard uploads with `upsert: false`, no overwrite, and sees; resident sees only photos of visitors to their own house within the last 7 days).
   - Shared `LiveCamera` component (`src/components/LiveCamera.jsx`) stops all media tracks immediately after capture, on cancel, on `pagehide`, and on unmount (including if the user leaves before `getUserMedia` resolves).
5. **Visits & verification rules (database-enforced, `002_workflow.sql` + `003_voice.sql` + `004_live_wire.sql`)**:
   - `supabase/003_voice.sql` adds nullable `visitors.occupation` and grants column-level `INSERT`/`UPDATE` on `occupation` to `authenticated` (keeping `otp_verified*` locked down).
   - `supabase/004_live_wire.sql` extends `visit_houses.status` and `respond_to_visit` to allow `'unexpected'` (`"Wasn't expecting this"`), writing `visitor_house_verifications` **only on `'approved'`** and deleting it on `'rejected'` or `'unexpected'`.
   - New visits require both `visitor_id` and `visitor_photo_path`.
   - `visitors.otp_verified` is changeable only via `mark_visitor_otp_verified` RPC (on-shift guard only) and resets automatically when `phone` changes.
   - `visitor_house_verifications` is written only by the database when a resident approves in `respond_to_visit`.
   - Return visits: a `BEFORE INSERT` trigger auto-approves `visit_houses` when the visitor is already verified for that house; clients cannot set approval fields directly.
   - Multi-house visits allow entry once at least one house approves (blocked if all decline / mark unexpected); `general` visits send no house requests and require `otp_verified` (compulsory simulated OTP `123456`).
   - Residents see only the last 7 days of `visits` and `visit_houses`, and can fetch the name and phone of the guard currently on shift via `get_on_shift_guards`.
6. **Role-based routing (no role switcher)**:
   - Signed out → `/login`
   - Signed in, no membership → `/create-or-join` (`/create-or-join`, `/create-society`, `/join-society`)
   - `pending` or `rejected` → `/pending-approval` (`rejected` can open `/join-society` to re-apply)
   - `approved`: `secretary` → `/secretary/join-requests`, `guard` → `/guard`, `resident` → `/resident`
   - Pending/rejected users and off-shift guards never query `societies`/`houses`; off-shift guards see `"You are off shift"` and their own shift times.
7. **PWA & Vercel**: `vite-plugin-pwa` (`injectManifest`, `src/sw.js`); `vercel.json` rewrites non-`/api` routes to `/index.html`.

---

## Screens & Routes

| Screen Component | File | Route(s) | Access / Status |
| --- | --- | --- | --- |
| `Splash` | `src/screens/Splash.jsx` | `/` | Resolves auth/membership and redirects. |
| `Login` | `src/screens/Login.jsx` | `/login` | Signed-out only. Phone OTP (`+91` 10-digit Indian numbers). |
| `CreateOrJoin` | `src/screens/CreateOrJoin.jsx` | `/create-or-join` | Signed-in, no membership. |
| `CreateSociety` | `src/screens/CreateSociety.jsx` | `/create-society` | Signed-in, no membership. Shows verified phone, saves `profiles.name`, calls `create_society`. |
| `JoinSociety` | `src/screens/JoinSociety.jsx` | `/join-society` | Signed-in, no membership or `rejected`. Society name + code, name, live camera photo, block/flat, optional residents count. |
| `PendingApproval` | `src/screens/PendingApproval.jsx` | `/pending-approval` | `pending` or `rejected`. Does not read `societies`. |
| `secretary/JoinRequests` | `src/screens/secretary/JoinRequests.jsx` | `/secretary/join-requests` | Approved `secretary`. Copy/WhatsApp share code, member photos, approve/reject requests. |
| `secretary/GuardShifts` | `src/screens/secretary/GuardShifts.jsx` | `/secretary/guard-shifts` | Approved `secretary`. Copy/WhatsApp share code, appoint approved member as guard (`morning`/`evening`/`night`), list/remove shifts. |
| `guard/GuardHome` | `src/screens/guard/GuardHome.jsx` | `/guard` | Approved `guard`. Off shift: `"You are off shift"` + own shift times. On shift: Part 4 voice entry + Part 5 live wire (compulsory OTP for `general` visits, real `createVisit`, live visits list with per-flat statuses, `"Wasn't expecting this"` alert, `Mark IN` / `Mark OUT`). |
| `guard/VisitorProfile` | `src/screens/guard/VisitorProfile.jsx` | `/guard/visitor`, `/guard/visitor/:visitorId` | Approved `guard`. Placeholder. |
| `resident/ResidentHome` | `src/screens/resident/ResidentHome.jsx` | `/resident` | Approved `resident`. Live list of the resident's flat visits (last 7 days via RLS) linking to `/resident/visit/:visitId`, plus **Enable notifications** Web Push toggle. |
| `resident/VisitRequest` | `src/screens/resident/VisitRequest.jsx` | `/resident/visit`, `/resident/visit/:visitId` | Approved `resident`. Visitor photo (`getSignedPhotoUrl`), details, live status, **Accept** / **Decline** / **Wasn't expecting this**, and **Call guard** (`tel:` link via `getOnShiftGuards`). |

---

## Serverless Endpoints

| Method | Path | File | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/parse-voice` | `api/parse-voice.js` | Authenticated (on-shift guard Bearer token verified via Supabase Auth + `is_guard_on_shift` RPC). Calls Gemini (`GEMINI_API_KEY` + `GEMINI_MODEL`, default `gemini-3.5-flash-lite`, fallback `gemini-3.1-flash-lite`) and returns Roman-script `{ name, phone, occupation, visitType, houses }` without inventing missing values. Works in `npm run dev` via Vite middleware (`vite.config.js`). |
| `POST` | `/api/send-push` | `api/send-push.js` | Authenticated (on-shift guard Bearer token for the visit's society). Uses server-only `SUPABASE_SERVICE_ROLE_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` (`web-push`) to notify approved residents of pending flats linked to the visit; deletes stale `404`/`410` subscriptions. Works in `npm run dev` via Vite middleware. |

---

## Service Functions (`src/services/index.js`)

### Auth (`src/services/auth.js`) — **Live Supabase**

| Function | Input | Output | Notes |
| --- | --- | --- | --- |
| `sendOtp` | `{ phone: string }` | `{ sent: boolean, phone: string }` | Normalizes 10-digit Indian numbers to `+91XXXXXXXXXX`. |
| `verifyOtp` | `{ phone: string, code: string }` | `{ verified: boolean, token: string \| null, user: UserProfile \| null, error: string \| null }` | `supabase.auth.verifyOtp` (`type: 'sms'`). |
| `getCurrentUser` | `()` | `{ user: UserProfile \| null }` | Reads `profiles` + latest `memberships`; calls `is_guard_on_shift` for guards; reads `societies`/`houses` only when permitted. |
| `signOut` | `()` | `{ signedOut: boolean }` | `supabase.auth.signOut()`. |

### Society, Guards & Photos (`src/services/society.js`) — **Live Supabase**

| Function | Input | Output | Notes |
| --- | --- | --- | --- |
| `uploadMemberPhoto` | `{ file: Blob \| File }` | `{ path: string }` | Uploads to private `photos` bucket at `members/<userId>/selfie-<ts>.<ext>`. |
| `getSignedPhotoUrl` | `{ path: string, expiresInSeconds?: number }` | `{ url: string \| null }` | Creates signed URL from private `photos` bucket. |
| `createSociety` | `{ userName, name, address, totalFlats?, secretaryFlat? }` | `{ society, membershipRole, membershipStatus }` | Calls `create_society` RPC, then updates `profiles.name`. |
| `joinSociety` | `{ societyName, societyCode, name, photoPath, block, flat, residentsCount? }` | `{ requestId, societyId, societyName, role: 'resident', applicantName, photoPath, block, flat, residentsCount, status: 'pending', requestedAt }` | Calls updated `join_society` RPC (case-insensitive society name + code; rejected users can re-apply). |
| `listJoinRequests` | `{ societyId, status? }` | `{ requests: JoinRequest[] }` | Includes `photoPath` and `residentsCount`. |
| `respondToJoin` | `{ requestId, decision, note? }` | `{ requestId, status, respondedBy, respondedAt, note }` | Sets `status`, `responded_by`, `responded_at`, `note`. |
| `listApprovedMembers` | `{ societyId }` | `{ members: ApprovedMember[] }` | Approved non-secretary members for the appoint-as-guard dropdown. |
| `appointGuard` | `{ societyId, userId, shift: 'morning' \| 'evening' \| 'night', gateName? }` | `{ userId, role: 'guard', shift }` | Calls `appoint_guard` RPC; replaces old shifts. |
| `listApprovedGuards` | `{ societyId }` | `{ guards: Array<{ userId, name, phone }> }` | Lists approved guards in the society. |
| `assignGuard` | `{ societyId, guardUserId, gateName?, shiftStartTime, shiftEndTime, isActive? }` | `{ shift }` | Inserts custom daily repeating shift (`HH:mm` IST). |
| `listGuardShifts` | `{ societyId }` | `{ shifts: GuardShift[] }` | Lists all shifts in the secretary's society. |
| `removeGuardShift` | `{ shiftId }` | `{ removed: boolean, shiftId: string }` | Deletes a shift row (secretary only). |
| `getMyGuardShifts` | `()` | `{ shifts: GuardShift[] }` | Signed-in guard's own shifts (works off shift). |
| `getOnShiftGuards` | `{ societyId }` | `{ guards: Array<{ guardUserId, name, phone, gateName, shiftStartTime, shiftEndTime }> }` | Calls `get_on_shift_guards` RPC (resident/staff access). |

### Voice (`src/services/voice.js`) — **Live Serverless (`/api/parse-voice`)**

| Function | Input | Output | Notes |
| --- | --- | --- | --- |
| `parseVoice` | `{ transcript, language?, societyId? }` | `{ rawTranscript, language, model, name, phone, occupation, visitType, houses }` | Sends caller's Supabase Bearer token to `POST /api/parse-voice`. Returns Roman-script values; missing fields are `null` / `[]` (never invented). Maps 429 to readable Gemini limit error. |

### Visitors (`src/services/visitors.js`) — **Mixed (`uploadVisitorPhoto`, `saveVisitor`, `markVisitorOtpVerified` Live Supabase)**

| Function | Input | Output | Notes |
| --- | --- | --- | --- |
| `uploadVisitorPhoto` | `{ societyId, file: Blob \| File }` | `{ path: string }` | Uploads to private `photos` bucket at `visitors/<societyId>/visitor-<ts>-<uuid>.<ext>` with `upsert: false` (no overwrite). |
| `saveVisitor` | `{ id?, societyId, name, phone, occupation?, purpose?, company?, vehicleNumber?, photoUrl?, isFrequent? }` | `{ visitor }` | Live insert/update on `public.visitors` (requires `supabase/003_voice.sql` for `occupation`). Never writes `otp_verified*`. |
| `markVisitorOtpVerified` | `{ visitorId }` | `{ visitorId, otpVerified, otpVerifiedAt }` | Calls `mark_visitor_otp_verified` RPC (on-shift guard only). |
| `findVisitor` | `{ query? }` | `{ visitors }` | **Dummy** |
| `removeVisitor` | `{ visitorId }` | `{ removed, visitorId }` | **Dummy** |

### Visits (`src/services/visits.js`) — **Live Supabase + Realtime**

| Function | Input | Output | Notes |
| --- | --- | --- | --- |
| `createVisit` | `{ societyId, visitorId, visitorName, visitorPhone?, purpose, company?, vehicleNumber?, visitType?, houses?, rawTranscript?, visitorPhotoPath? }` | `{ visit }` | Resolves `houses` in `public.houses` first (throws readable error if any flat isn't registered). Inserts `visits` + `visit_houses` (none for `general`). |
| `getVisit` | `{ visitId }` | `{ visit \| null }` | Fetches a single visit with joined `visit_houses` + `houses` (`block`/`flat`). |
| `respondToVisit` | `{ visitId, houseId, status, note? }` | `{ visitId, house }` | Calls `respond_to_visit` RPC (`'approved' \| 'rejected' \| 'unexpected'`). Requires `supabase/004_live_wire.sql`. |
| `markIn` | `{ visitId }` | `{ visitId, gateStatus: 'in', inAt }` | Updates `visits.gate_status = 'in'` (DB trigger enforces approval / OTP). |
| `markOut` | `{ visitId }` | `{ visitId, gateStatus: 'out', outAt }` | Updates `visits.gate_status = 'out'`. |
| `listVisits` | `{ societyId?, houseId?, visitType?, gateStatus? }` | `{ visits }` | RLS-scoped visits list (7-day window for residents; optional `visitorOtpVerified` hydrated for guards on `general` visits). |
| `subscribeToVisit` | `{ visitId, onUpdate }` | `{ visitId, channel, unsubscribe }` | Supabase Realtime listener on `visits` and `visit_houses` for one visit. |
| `subscribeToVisits` | `{ societyId?, onChange }` | `{ channel, unsubscribe }` | Supabase Realtime listener on `visits` and `visit_houses` for lists. |

### Push (`src/services/push.js`) — **Live Supabase + Serverless (`/api/send-push`)**

| Function | Input | Output | Notes |
| --- | --- | --- | --- |
| `isPushSupported` | `()` | `boolean` | Checks `serviceWorker`, `PushManager`, and `Notification`. |
| `savePushSubscription` | `{ userId, subscription, deviceLabel? }` | `{ saved, subscriptionId, endpoint, deviceLabel, savedAt }` | Upserts into `public.push_subscriptions` on `(user_id, endpoint)`. |
| `subscribeDeviceToPush` | `{ userId, deviceLabel? }` | `{ saved, subscriptionId, endpoint, deviceLabel, savedAt }` | Requests notification permission, subscribes via `VITE_VAPID_PUBLIC_KEY`, and saves to Supabase. |
| `sendVisitPush` | `{ visitId }` | `{ sent, failed, removed, totalSubscriptions, skipped? }` | Sends caller's Supabase Bearer token to `POST /api/send-push`. |

---

## Environment Variables (`.env.example`)

- `VITE_SUPABASE_URL` — Supabase project URL (public, client-side).
- `VITE_SUPABASE_ANON_KEY` — Supabase anon key (public, client-side).
- `VITE_VAPID_PUBLIC_KEY` — Web Push VAPID public key (public, client-side).
- `VITE_SHOW_ROLE_SWITCHER` — Legacy flag (role switcher removed).
- `GEMINI_API_KEY` — **Server-side only**. Never prefix with `VITE_` and never reference in `src/`.
- `GEMINI_MODEL` — **Server-side only**. Gemini Flash model identifier (defaults to `gemini-3.5-flash-lite`; falls back once to `gemini-3.1-flash-lite`).
- `SUPABASE_SERVICE_ROLE_KEY` — **Server-side only** (used inside `/api/send-push.js` to look up target residents' push subscriptions). Never prefix with `VITE_` or commit.
- `VAPID_PRIVATE_KEY` — **Server-side only** (used inside `/api/send-push.js` with `web-push`). Never prefix with `VITE_` or commit.
- `VAPID_SUBJECT` — **Server-side only** (e.g. `mailto:you@example.com`). Never prefix with `VITE_` or commit.
