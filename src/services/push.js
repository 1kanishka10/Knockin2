import { supabase } from './supabaseClient.js'

function requireSupabase() {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local.',
    )
  }
  return supabase
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}

function arraysEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false
  }
  return true
}

export function isPushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

/**
 * Persist a browser Web Push subscription for the current user's device in Supabase.
 * Upserts on (user_id, endpoint) so re-subscribing refreshes keys without duplicating rows.
 *
 * @param {Object} input
 * @param {string} input.userId - Authenticated user ID.
 * @param {PushSubscriptionJSON | {
 *   endpoint: string,
 *   keys: { p256dh: string, auth: string }
 * }} input.subscription - Serialized PushSubscription payload from PushManager.
 * @param {string} [input.deviceLabel='Android Chrome'] - Optional device label.
 * @returns {Promise<{
 *   saved: boolean,
 *   subscriptionId: string,
 *   endpoint: string,
 *   deviceLabel: string,
 *   savedAt: string
 * }>}
 */
export async function savePushSubscription({
  userId,
  subscription,
  deviceLabel = 'Android Chrome',
}) {
  const client = requireSupabase()

  if (!userId) throw new Error('User ID is required to save push subscription.')
  const endpoint = String(subscription?.endpoint || '').trim()
  const p256dh = String(subscription?.keys?.p256dh || '').trim()
  const auth = String(subscription?.keys?.auth || '').trim()

  if (!endpoint || !p256dh || !auth) {
    throw new Error('Push subscription is incomplete.')
  }

  const cleanLabel = String(deviceLabel || '').trim() || 'Android Chrome'

  const { data, error } = await client
    .from('push_subscriptions')
    .upsert(
      {
        user_id: userId,
        endpoint,
        p256dh,
        auth,
        device_label: cleanLabel,
      },
      { onConflict: 'user_id,endpoint' },
    )
    .select('id, endpoint, device_label, updated_at')
    .single()

  if (error) {
    throw new Error(error.message || 'Could not save notification subscription.')
  }

  return {
    saved: true,
    subscriptionId: data.id,
    endpoint: data.endpoint,
    deviceLabel: data.device_label,
    savedAt: data.updated_at,
  }
}

/**
 * Ask the user for notification permission, register/reuse the browser PushManager
 * subscription using VITE_VAPID_PUBLIC_KEY, and save it to Supabase.
 * Must be called from a user gesture (button click) on Android Chrome.
 */
export async function subscribeDeviceToPush({ userId, deviceLabel = 'Android Chrome' }) {
  if (!isPushSupported()) {
    throw new Error('Web Push notifications are not supported in this browser.')
  }

  const vapidPublicKey = String(import.meta.env.VITE_VAPID_PUBLIC_KEY || '').trim()
  if (!vapidPublicKey) {
    throw new Error(
      'Notifications are not configured yet. Set VITE_VAPID_PUBLIC_KEY in .env.local.',
    )
  }

  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    throw new Error(
      'Notification permission was blocked. Enable notifications in browser settings to receive gate alerts.',
    )
  }

  const applicationServerKey = urlBase64ToUint8Array(vapidPublicKey)
  const registration = await navigator.serviceWorker.ready
  let subscription = await registration.pushManager.getSubscription()
  if (subscription?.options?.applicationServerKey) {
    const existingKey = new Uint8Array(subscription.options.applicationServerKey)
    if (!arraysEqual(existingKey, applicationServerKey)) {
      await subscription.unsubscribe()
      subscription = null
    }
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    })
  }

  return savePushSubscription({
    userId,
    subscription: subscription.toJSON(),
    deviceLabel,
  })
}

/**
 * Trigger Web Push notifications for a visit via the authenticated serverless
 * endpoint POST /api/send-push.
 *
 * @param {Object} input
 * @param {string} input.visitId - Visit ID.
 * @param {'request' | 'return_in' | 'return_out'} [input.event='request'] - Push event type.
 */
export async function sendVisitPush({ visitId, event = 'request' }) {
  const client = requireSupabase()
  if (!visitId) {
    throw new Error('Visit ID is required to send notifications.')
  }

  const { data: sessionData, error: sessionError } = await client.auth.getSession()
  const accessToken = sessionData?.session?.access_token
  if (sessionError || !accessToken) {
    throw new Error('Please sign in again to send visit notifications.')
  }

  const response = await fetch('/api/send-push', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ visitId, event }),
  })

  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(payload?.error || 'Could not send push notifications.')
  }

  return payload
}
