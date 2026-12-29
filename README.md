# Knockin

**Team:** Axioms  
**Live app:** https://knockin1.vercel.app

Knockin is a mobile-first, voice-first society gate entry Progressive Web App (PWA) built for Indian residential societies.

---

## The Problem

At most society gates, guards write visitor details by hand in paper registers. It is slow, hard to read, and prone to mistakes — and residents often have no photo or quick way to verify who is waiting at the gate.

## The Solution

Knockin lets on-shift guards speak visitor details in Hindi/Hinglish or English, take a live photo, and send an instant gate alert to the resident's phone. Residents see the photo and details and respond right from their phone.

---

## Features

- **Phone OTP login:** Uses Supabase Auth phone OTP (`+91` 10-digit Indian numbers, `type: 'sms'`). When an SMS provider is configured in Supabase it sends real SMS OTPs; for testing/demo without a paid SMS gateway, it uses Supabase's configured **Test Phone Numbers and OTPs** (for example, the 7 demo accounts `+919000000001`–`+919000000007` with OTP `123456`).
- **Role-based onboarding & access:**
  - **Secretary:** Create a society, share the join code (copy or WhatsApp), view applicant photos, approve/reject join requests, and appoint approved members as guards on daily repeating shifts (`morning`, `evening`, or `night` IST).
  - **Guard:** Off-shift guards see only their own shift times. On-shift guards manage visitor entries, live gate status, and saved profiles.
  - **Resident:** Join with society name, join code, block/flat, and a live selfie. Approved residents see the last 7 days of visits for their flat.
- **Voice-first visitor entry:** Guards tap the mic and speak in Hindi/Hinglish (`hi-IN`) or English (`en-IN`). A serverless endpoint (`/api/parse-voice`) extracts the visitor's name, phone, occupation, and flat(s) or general visit into editable Roman-script fields, then reads the details aloud for confirmation.
- **Compulsory live camera photo:** Uses the device camera to capture visitor and member photos (stored in a private Supabase Storage bucket).
- **Visitor OTP verification:** Supports simulated phone OTP (`123456`) with voice or keypad input — compulsory for general (common-area) visits and optional for flat visits.
- **Live resident approvals & alerts:** Real-time updates via Supabase Realtime and Web Push notifications (`/api/send-push`). Residents can **Accept**, **Decline**, or mark **Wasn't expecting this**.
- **Quick calling:** Residents can call the on-shift guard, and guards can call residents for waiting or verified flats using `tel:` links.
- **Saved visitor profiles & return visits:** On-shift guards can search saved visitors, view status badges (`Resident verified` / `Complete`), verify OTP, remove a profile (while keeping past visit logs), and mark returning visitors **IN** / **OUT** (flats that already accepted a visitor are auto-approved on return visits).
- **Automatic data cleanup:** A daily Vercel Cron job (`/api/cleanup-old-data`) removes visitor data and photos one year after their last visit (skipping anyone currently inside).
- **Installable PWA:** Built with `vite-plugin-pwa` and a custom service worker for push alerts.

---

## Tech Stack

- **Frontend:** React 19, Vite 8, React Router 7, Tailwind CSS 4, `vite-plugin-pwa`
- **Backend & Database:** Supabase (Auth, Postgres with Row Level Security, Realtime, private Storage)
- **Serverless APIs & Hosting:** Vercel Functions (`/api/parse-voice`, `/api/send-push`, `/api/cleanup-old-data`) and Vercel Cron
- **Voice & AI:** Browser Web Speech API (recognition & read-aloud) + Google Gemini API (called server-side only)
- **Notifications:** Web Push (`web-push`)

---

## How to Run Locally

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Set up environment variables:**  
   Copy `.env.example` to `.env.local` and fill in your own values:
   - **Frontend (public):** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_VAPID_PUBLIC_KEY`
   - **Server-side only (never add `VITE_` prefix):** `GEMINI_API_KEY`, `GEMINI_MODEL`, `SUPABASE_SERVICE_ROLE_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET`

3. **Set up Supabase:**  
   Run the SQL files in `supabase/` in order in your Supabase project, and create a private storage bucket named `photos`.

4. **Start the dev server:**
   ```bash
   npm run dev
   ```

5. **Build for production:**
   ```bash
   npm run build
   ```
