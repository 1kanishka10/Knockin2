import { isPushSupported } from '../services/index.js'

export function formatHouseStatus(status, t) {
  switch (status) {
    case 'approved':
      return t('status.accepted')
    case 'rejected':
      return t('status.declined')
    case 'unexpected':
      return t('status.unexpected')
    default:
      return t('status.waitingForResponse')
  }
}

export function getHouseStatusBadgeClass(status) {
  switch (status) {
    case 'approved':
      return 'bg-emerald-100 text-emerald-800 border border-emerald-300'
    case 'rejected':
      return 'bg-red-100 text-red-800 border border-red-300'
    case 'unexpected':
      return 'bg-amber-100 text-amber-900 border border-amber-400'
    default:
      return 'bg-amber-50 text-amber-900 border border-amber-300'
  }
}

export function getGateStatusBadgeClass(gateStatus) {
  switch (gateStatus) {
    case 'in':
      return 'bg-emerald-600 text-white border border-emerald-700'
    case 'out':
      return 'bg-slate-100 text-slate-700 border border-slate-300'
    default:
      return 'bg-[#E0F2FE] text-[#0B1F3A] border border-[#7DD3FC]'
  }
}

export function formatDateTime(value, lang = 'en') {
  if (!value) return ''
  try {
    const locale = lang === 'hi' ? 'hi-IN' : 'en-IN'
    return new Date(value).toLocaleString(locale, {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: 'short',
    })
  } catch {
    return String(value)
  }
}

export function formatRelativeTime(value, lang = 'en') {
  if (!value) return ''
  const date = new Date(value)
  const diffMs = Date.now() - date.getTime()
  if (Number.isNaN(diffMs)) return String(value)

  const diffMin = Math.floor(diffMs / 60000)
  if (diffMin < 1) return lang === 'hi' ? 'अभी' : 'Just now'
  if (diffMin < 60) return lang === 'hi' ? `${diffMin} मि. पहले` : `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return lang === 'hi' ? `${diffHr} घं. पहले` : `${diffHr}h ago`
  return formatDateTime(value, lang)
}

/**
 * Check actual browser Notification permission AND active PushManager subscription.
 */
export async function checkPushState() {
  if (!isPushSupported()) {
    return { supported: false, permission: 'unsupported', hasSubscription: false }
  }
  const permission = Notification.permission
  if (permission !== 'granted') {
    return { supported: true, permission, hasSubscription: false }
  }
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    return { supported: true, permission, hasSubscription: Boolean(sub) }
  } catch {
    return { supported: true, permission, hasSubscription: false }
  }
}
