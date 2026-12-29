import { clientsClaim } from 'workbox-core'
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching'

// Activate updated service worker immediately for mobile PWA freshness.
self.skipWaiting()
clientsClaim()

// Workbox injectManifest placeholder — replaced at build time with precache manifest.
cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)

// Display incoming Web Push gate-entry alerts even when the app is closed.
self.addEventListener('push', (event) => {
  let payload = {
    title: 'Knockin',
    body: 'New gate entry request.',
    data: { url: '/resident' },
  }

  if (event.data) {
    try {
      const parsed = event.data.json()
      payload = {
        ...payload,
        ...parsed,
        title: parsed?.title || payload.title,
        body: parsed?.body || payload.body,
        data: { ...payload.data, ...(parsed?.data || {}) },
      }
    } catch {
      const text = event.data.text()
      if (text) payload.body = text
    }
  }

  const eventType = payload.data?.event || 'request'
  const options = {
    body: payload.body,
    tag: payload.data?.visitId ? `visit-${payload.data.visitId}-${eventType}` : undefined,
    renotify: Boolean(payload.data?.visitId),
    requireInteraction: eventType === 'request',
    data: payload.data,
  }
  if (payload.image) {
    options.image = payload.image
  }

  event.waitUntil(self.registration.showNotification(payload.title, options))
})

// Focus an open KnockIn tab and navigate to the visit request, or open a new window.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const rawUrl = event.notification.data?.url || '/resident'
  const targetUrl = new URL(rawUrl, self.location.origin).href

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        let sameOrigin
        try {
          sameOrigin = new URL(client.url).origin === self.location.origin
        } catch {
          sameOrigin = false
        }
        if (sameOrigin && 'focus' in client) {
          if ('navigate' in client) {
            return client.navigate(targetUrl).then(
              () => client.focus(),
              () => client.focus(),
            )
          }
          return client.focus()
        }
      }
      return self.clients.openWindow(targetUrl)
    }),
  )
})
