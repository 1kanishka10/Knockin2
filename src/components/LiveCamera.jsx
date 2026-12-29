import { useCallback, useEffect, useRef, useState } from 'react'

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

function getCameraErrorMessage(err) {
  const name = err?.name || ''
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Camera permission was denied. Allow camera access in browser settings and try again.'
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera was found on this device.'
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Camera is busy in another app. Close it and try again.'
  }
  return err?.message || 'Could not open the camera. Please try again.'
}

/**
 * Unstyled live camera capture component.
 * Stops every media track immediately after capture, on cancel, on pagehide,
 * and on unmount — including if the user leaves before getUserMedia resolves.
 */
export default function LiveCamera({
  label = 'Live camera photo (required)',
  facingMode = 'user',
  alt = 'Captured photo preview',
  disabled = false,
  onCapture,
  previewUrl,
}) {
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
      setCameraError('Live camera is not supported in this browser.')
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
        setCameraError(getCameraErrorMessage(err))
      }
    }
  }

  function handleCapturePhoto() {
    const video = videoRef.current
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setCameraError('Camera is not ready yet. Please try again.')
      return
    }

    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      stopCamera(true)
      setCameraError('Could not capture photo. Please try again.')
      return
    }

    // Draw frame synchronously, then stop all camera tracks immediately.
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    stopCamera(true)

    canvas.toBlob(
      (blob) => {
        if (!mountedRef.current) return
        if (!blob) {
          setCameraError('Could not capture photo. Please try again.')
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
    <section className="border p-2 flex flex-col gap-2">
      <span>{label}</span>

      {cameraOpen && (
        <div className="flex flex-col gap-2">
          <video ref={videoRef} autoPlay playsInline muted className="w-full max-w-xs" />
          <div className="flex gap-2">
            <button type="button" onClick={handleCapturePhoto} disabled={disabled}>
              Capture photo
            </button>
            <button type="button" onClick={() => stopCamera(true)} disabled={disabled}>
              Cancel camera
            </button>
          </div>
        </div>
      )}

      {!cameraOpen && previewUrl && (
        <div className="flex flex-col gap-2">
          <img src={previewUrl} alt={alt} className="w-40" />
          <button type="button" onClick={handleOpenCamera} disabled={disabled || opening}>
            {opening ? 'Opening camera...' : 'Retake photo'}
          </button>
        </div>
      )}

      {!cameraOpen && !previewUrl && (
        <button type="button" onClick={handleOpenCamera} disabled={disabled || opening}>
          {opening ? 'Opening camera...' : 'Open live camera'}
        </button>
      )}

      {cameraError && <p role="alert">{cameraError}</p>}
    </section>
  )
}
