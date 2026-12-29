/**
 * Badge rule for saved visitor profiles:
 * - No badge until at least one flat has accepted (verifiedHouses.length > 0).
 * - "Resident verified" when at least one flat has accepted and OTP is pending.
 * - "Complete" (green) when at least one flat has accepted and OTP is verified.
 */
export function getVisitorBadge(visitor) {
  const verifiedCount = visitor?.verifiedHouses?.length || 0
  if (verifiedCount === 0) return null

  if (visitor?.otpVerified) {
    return {
      label: 'Complete',
      labelKey: 'badge.complete',
      className:
        'inline-block bg-green-100 text-green-800 border border-green-300 px-2 py-0.5 text-xs font-medium rounded',
    }
  }

  return {
    label: 'Resident verified',
    labelKey: 'badge.residentVerified',
    className:
      'inline-block bg-slate-100 text-slate-800 border border-slate-300 px-2 py-0.5 text-xs font-medium rounded',
  }
}

/**
 * True when a houses visit contains at least one DB auto-approved flat
 * (status = 'approved' with respondedBy = null).
 */
export function isReturnVisit(visit) {
  return Boolean(
    visit &&
      visit.visitType === 'houses' &&
      (visit.houses || []).some((h) => h.status === 'approved' && !h.respondedBy),
  )
}
