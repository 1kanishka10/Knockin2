import { useCallback, useEffect, useRef, useState } from 'react'
import { useLanguage } from '../../context/languageHelpers.js'
import { CameraGlyph, PersonGlyph } from './GuardIcons.jsx'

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

function formatCameraError(err, t, trErr) {
  const name = err?.name || ''
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return t('gui.camErrDenied')
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return t('gui.camErrNotFound')
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return t('gui.camErrBusy')
  }
  return trErr(err?.message, 'gui.camErrOpen')
}

/**
 * Guard live camera capture step matching docs/guard-prototype.html.
 * Requests camera permission immediately on mount, stops all media tracks on
 * capture/back/pagehide/unmount, and fits inside 100dvh without page scroll.
 */
export default function GuardCameraStep({
  previewUrl,
  hasExistingPhoto = false,
  onCapture,
  onBack,
  onContinue,
  facingMode = 'environment',
}) {
  const { t, trErr } = useLanguage()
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

  const openCamera = useCallback(async () => {
    setCameraError(null)
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(t('gui.camErrUnsupported'))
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
        setCameraError(formatCameraError(err, t, trErr))
      }
    }
  }, [facingMode, stopCamera, t, trErr])

  // Auto-request camera permission on entering this step if no photo is taken yet.
  useEffect(() => {
    mountedRef.current = true
    const handlePageHide = () => stopCamera(false)
    window.addEventListener('pagehide', handlePageHide)

    const timer = !previewUrl ? setTimeout(() => openCamera(), 0) : null

    return () => {
      if (timer) clearTimeout(timer)
      mountedRef.current = false
      window.removeEventListener('pagehide', handlePageHide)
      stopCamera(false)
    }
    // Intentionally run auto-open only on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Attach live stream once <video> mounts.
  useEffect(() => {
    if (cameraOpen && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current
      const playPromise = videoRef.current.play?.()
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {})
      }
    }
  }, [cameraOpen])

  function handleCapture() {
    const video = videoRef.current
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setCameraError(t('gui.camErrNotReady'))
      return
    }

    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      stopCamera(true)
      setCameraError(t('gui.camErrCapture'))
      return
    }

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    stopCamera(true)

    canvas.toBlob(
      (blob) => {
        if (!mountedRef.current) return
        if (!blob) {
          setCameraError(t('gui.camErrSave'))
          return
        }
        setCameraError(null)
        onCapture?.(blob)
      },
      'image/jpeg',
      0.85,
    )
  }

  function handleBackClick() {
    stopCamera(false)
    onBack?.()
  }

  const canContinue = Boolean(previewUrl || hasExistingPhoto)

  return (
    <main className="flex-1 min-h-0 flex flex-col gap-3.5 p-4 overflow-hidden">
      <div className="shrink-0 flex items-center justify-between gap-2">
        <h2 className="text-[19px] font-bold text-[#0B1F3A]">{t('gui.livePhotoTitle')}</h2>
        <span className="rounded-full bg-[#DCEEFF] border border-[#93C5FD] px-2.5 py-0.5 text-[11px] font-bold text-[#0B1F3A]">
          {t('gui.stepOf', { step: 2 })}
        </span>
      </div>

      {/* Camera / Preview frame */}
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center">
        <div className="relative w-full h-full max-h-[340px] rounded-[16px] bg-black overflow-hidden flex items-center justify-center border-2 border-[#93C5FD]">
          {cameraOpen ? (
            <>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center p-6"
              >
                <div className="w-[62%] max-w-[200px] aspect-[3/4] rounded-full border-2 border-dashed border-[#DCEEFF]/85" />
              </div>
            </>
          ) : previewUrl ? (
            <img
              src={previewUrl}
              alt={t('gui.capturedVisitorAlt')}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-3 px-6 text-center text-white">
              <PersonGlyph className="w-16 h-16 text-white/75" />
              <p className="text-sm font-medium text-white/90">
                {opening
                  ? t('gui.camRequesting')
                  : cameraError
                    ? t('gui.camPermissionNeeded')
                    : t('gui.camOpenHint')}
              </p>
            </div>
          )}
        </div>
      </div>

      {cameraError && (
        <p
          role="alert"
          className="shrink-0 rounded-[12px] bg-red-50 border border-red-400 px-3 py-2 text-xs font-semibold text-[#c62828]"
        >
          {cameraError}
        </p>
      )}

      {/* Pinned action bar */}
      <div className="shrink-0 flex flex-col gap-2">
        {cameraOpen ? (
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={handleBackClick}
              className="rounded-[12px] border-2 border-[#93C5FD] bg-white text-[#0B1F3A] py-3 px-4 text-[15px] font-semibold"
            >
              {t('common.back')}
            </button>
            <button
              type="button"
              onClick={handleCapture}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-[12px] border-2 border-[#38BDF8] bg-[#38BDF8] text-[#0B1F3A] py-3 px-4 text-[15px] font-bold hover:brightness-95 active:scale-[0.99] transition"
            >
              <CameraGlyph />
              <span>{t('gui.camClickPhoto')}</span>
            </button>
          </div>
        ) : previewUrl ? (
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={openCamera}
              disabled={opening}
              className="flex-1 rounded-[12px] border-2 border-[#93C5FD] bg-white text-[#0B1F3A] py-3 px-3 text-[15px] font-semibold"
            >
              {t('gui.camRetakePhoto')}
            </button>
            <button
              type="button"
              onClick={onContinue}
              disabled={!canContinue}
              className="flex-1 rounded-[12px] border-2 border-[#38BDF8] bg-[#38BDF8] text-[#0B1F3A] py-3 px-3 text-[15px] font-bold hover:brightness-95 active:scale-[0.99] transition disabled:opacity-45"
            >
              {t('gui.camContinueProfile')}
            </button>
          </div>
        ) : (
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={handleBackClick}
              className="rounded-[12px] border-2 border-[#93C5FD] bg-white text-[#0B1F3A] py-3 px-4 text-[15px] font-semibold"
            >
              {t('common.back')}
            </button>
            <button
              type="button"
              onClick={openCamera}
              disabled={opening}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-[12px] border-2 border-[#38BDF8] bg-[#38BDF8] text-[#0B1F3A] py-3 px-4 text-[15px] font-bold disabled:opacity-50"
            >
              <CameraGlyph />
              <span>
                {opening
                  ? t('gui.camOpening')
                  : cameraError
                    ? t('gui.camRetry')
                    : t('gui.camOpen')}
              </span>
            </button>
          </div>
        )}
      </div>
    </main>
  )
}
