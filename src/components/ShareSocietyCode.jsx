import { useState } from 'react'
import { useLanguage } from '../context/languageHelpers.js'

export default function ShareSocietyCode({ societyName, societyCode }) {
  const { t } = useLanguage()
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState(null)

  if (!societyCode) return null

  const shareText = t('share.text', {
    society: societyName || t('common.society'),
    societyName: societyName || '',
    code: societyCode,
  })
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`

  async function handleCopy() {
    setCopyError(null)
    try {
      await navigator.clipboard.writeText(societyCode)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopyError(t('share.errCopy'))
    }
  }

  return (
    <div className="border p-2 flex flex-col gap-2">
      <p>
        {t('share.joinCode')} <strong>{societyCode}</strong>
      </p>
      <div className="flex gap-2">
        <button type="button" onClick={handleCopy}>
          {copied ? t('share.copied') : t('share.copy')}
        </button>
        <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
          {t('share.whatsapp')}
        </a>
      </div>
      {copyError && (
        <p
          role="alert"
          className="rounded-2xl bg-red-50 border-2 border-red-500 px-4 py-3 text-base font-bold text-red-800"
        >
          {copyError}
        </p>
      )}
    </div>
  )
}
