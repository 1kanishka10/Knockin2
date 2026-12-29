import { useState } from 'react'

export default function ShareSocietyCode({ societyName, societyCode }) {
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState(null)

  if (!societyCode) return null

  const shareText = `Join ${societyName || 'our society'} on KnockIn.\nSociety Name: ${societyName || ''}\nJoin Code: ${societyCode}`
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`

  async function handleCopy() {
    setCopyError(null)
    try {
      await navigator.clipboard.writeText(societyCode)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopyError('Could not copy automatically. Please copy the code manually.')
    }
  }

  return (
    <div className="border p-2 flex flex-col gap-2">
      <p>
        Join code: <strong>{societyCode}</strong>
      </p>
      <div className="flex gap-2">
        <button type="button" onClick={handleCopy}>
          {copied ? 'Copied!' : 'Copy code'}
        </button>
        <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
          Share on WhatsApp
        </a>
      </div>
      {copyError && <p role="alert">{copyError}</p>}
    </div>
  )
}
