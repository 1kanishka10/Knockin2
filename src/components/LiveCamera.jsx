import { useCallback, useEffect, useRef, useState } from 'react'
import { useLanguage } from '../context/languageHelpers.js'

function stopStreamTracks(stream) {
  if (!stream) return
  for (const track of stream.getTracks()) {
    try {
      track.stop()
    } catch {
      // Ignore already-stopped track errors.
    }
  }
}

function getCameraErrorMessage(err, t, trErr) {
  const name = err?.name || ''
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return t('cam.errDenied')
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return t('cam.errNotFound')
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return t('cam.errBusy')
  }
  return trErr(err?.message, 'cam.errOpen')
}

/**
 * Unstyled live camera capture component.
 * Stops every media track immediately after capture, on cancel, on pagehide,
 * and on unmount — including if the user leaves before getUserMedia resolves.
 */
export default function LiveCamera({
  label,
  facingMode = 'user',
  alt,
  disabled = false,
  onCapture,
  previewUrl,
  showFaceGuide = false,
}) {
  const { t, trErr } = useLanguage()
  const resolvedLabel = label || t('cam.defaultLabel')
  const resolvedAlt = alt || t('cam.defaultAlt')
  const [cameraOpen, setCameraOpen] = useState(false)
  const [opening, setOpening] = useState(false)
  const [cameraError, setCameraError] = useState(null)

  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const mountedRef = useRef(true)
  const requestIdRef = useRef(0)

  const stopCamera = useCallback((updateState = true) => {
    requestIdRef.current += 1

    const videoEl = videoRef.current
    if (videoEl) {
      const videoStream = videoEl.srcObject
      if (videoStream && videoStream !== streamRef.current) {
        stopStreamTracks(videoStream)
      }
      try {
        videoEl.pause()
      } catch {
        // Ignore pause errors during teardown.
      }
      videoEl.srcObject = null
    }

    if (streamRef.current) {
      stopStreamTracks(streamRef.current)
      streamRef.current = null
    }

    if (updateState && mountedRef.current) {
      setOpening(false)
      setCameraOpen(false)
    }
  }, [])

  // Unmount and pagehide cleanup only (never tied to previewUrl).
  useEffect(() => {
    mountedRef.current = true
    const handlePageHide = () => stopCamera(false)
    window.addEventListener('pagehide', handlePageHide)
    return () => {
      mountedRef.current = false
      window.removeEventListener('pagehide', handlePageHide)
      stopCamera(false)
    }
  }, [stopCamera])

  // Attach stream once the <video> element mounts.
  useEffect(() => {
    if (cameraOpen && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current
      const playPromise = videoRef.current.play?.()
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {})
      }
    }
  }, [cameraOpen])

  async function handleOpenCamera() {
    setCameraError(null)
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(t('cam.errUnsupported'))
      return
    }

    stopCamera(false)
    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId
    setOpening(true)

    let stream = null
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode } },
          audio: false,
        })
      } catch (primaryErr) {
        if (
          primaryErr?.name === 'OverconstrainedError' ||
          primaryErr?.name === 'NotFoundError'
        ) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          })
        } else {
          throw primaryErr
        }
      }

      // If unmounted or cancelled while permission prompt was open, stop immediately.
      if (!mountedRef.current || requestIdRef.current !== requestId) {
        stopStreamTracks(stream)
        return
      }

      streamRef.current = stream
      setOpening(false)
      setCameraOpen(true)
    } catch (err) {
      stopStreamTracks(stream)
      if (mountedRef.current && requestIdRef.current === requestId) {
        setOpening(false)
        setCameraOpen(false)
        setCameraError(getCameraErrorMessage(err, t, trErr))
      }
    }
  }

  function handleCapturePhoto() {
    const video = videoRef.current
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setCameraError(t('cam.errNotReady'))
      return
    }

    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      stopCamera(true)
      setCameraError(t('cam.errCapture'))
      return
    }

    // Draw frame synchronously, then stop all camera tracks immediately.
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    stopCamera(true)

    canvas.toBlob(
      (blob) => {
        if (!mountedRef.current) return
        if (!blob) {
          setCameraError(t('cam.errCapture'))
          return
        }
        setCameraError(null)
        onCapture?.(blob)
      },
      'image/jpeg',
      0.85,
    )
  }

  return (
    <section className="rounded-2xl border-2 border-[#7DD3FC] bg-[#F0F7FF] p-4 sm:p-5 flex flex-col gap-3.5">
      <span className="text-lg font-bold text-[#0B1F3A]">{resolvedLabel}</span>

      {cameraOpen && (
        <div className="flex flex-col gap-3.5">
          {showFaceGuide ? (
            <div className="relative mx-auto w-full max-w-sm aspect-[3/4] overflow-hidden rounded-3xl border-4 border-[#0B1F3A] bg-[#0B1F3A] shadow-lg">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6"
              >
                <div className="h-[68%] w-[68%] rounded-full border-4 border-dashed border-[#BAE6FD] shadow-[0_0_0_9999px_rgba(11,31,58,0.35)]" />
                <p className="relative mt-4 rounded-full bg-[#0B1F3A]/80 px-4 py-1 text-center text-sm font-bold text-white backdrop-blur-xs">
                  {t('cam.faceGuideHint')}
                </p>
              </div>
            </div>
          ) : (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full max-w-sm rounded-2xl border-2 border-[#0B1F3A] mx-auto bg-[#0B1F3A]"
            />
          )}

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={handleCapturePhoto}
              disabled={disabled}
              className={
                showFaceGuide
                  ? 'flex min-h-16 flex-1 items-center justify-center gap-2.5 rounded-2xl bg-[#0B1F3A] px-6 py-4 text-xl font-extrabold text-white shadow-lg shadow-[#0B1F3A]/25 hover:bg-[#132F55] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7DD3FC] transition disabled:opacity-50 disabled:cursor-not-allowed'
                  : 'min-h-14 flex-1 rounded-2xl bg-[#0B1F3A] px-5 py-3 text-lg font-bold text-white shadow-md hover:bg-[#132F55] active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed'
              }
            >
              {showFaceGuide && (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-6 w-6 shrink-0"
                >
                  <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" />
                  <circle cx="12" cy="13" r="3" />
                </svg>
              )}
              <span>{t('cam.capture')}</span>
            </button>
            <button
              type="button"
              onClick={() => stopCamera(true)}
              disabled={disabled}
              className="min-h-14 sm:w-auto rounded-2xl bg-white border-2 border-[#0B1F3A]/30 px-5 py-3 text-lg font-bold text-[#0B1F3A] hover:border-[#0B1F3A] hover:bg-[#E0F2FE] active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {t('cam.cancel')}
            </button>
          </div>
        </div>
      )}

      {!cameraOpen && previewUrl && (
        <div className="flex flex-col gap-3.5 items-center">
          <img
            src={previewUrl}
            alt={resolvedAlt}
            className={
              showFaceGuide
                ? 'w-full max-w-xs aspect-[3/4] object-cover rounded-3xl border-4 border-[#0B1F3A] shadow-lg mx-auto'
                : 'w-44 h-44 object-cover rounded-2xl border-2 border-[#0B1F3A] mx-auto shadow-sm'
            }
          />
          <button
            type="button"
            onClick={handleOpenCamera}
            disabled={disabled || opening}
            className="min-h-14 w-full rounded-2xl bg-[#E0F2FE] border-2 border-[#0B1F3A] px-5 py-3 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {opening ? t('cam.opening') : t('cam.retake')}
          </button>
        </div>
      )}

      {!cameraOpen && !previewUrl && (
        <button
          type="button"
          onClick={handleOpenCamera}
          disabled={disabled || opening}
          className="min-h-14 w-full rounded-2xl bg-[#E0F2FE] border-2 border-[#0B1F3A] px-5 py-3 text-lg font-bold text-[#0B1F3A] hover:bg-[#BAE6FD] active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {opening ? t('cam.opening') : t('cam.open')}
        </button>
      )}

      {cameraError && (
        <p
          role="alert"
          className="rounded-2xl bg-red-50 border-2 border-red-500 px-4 py-3 text-base font-bold text-red-800"
        >
          {cameraError}
        </p>
      )}
    </section>
  )
}
