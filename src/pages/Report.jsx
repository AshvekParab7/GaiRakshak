import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowLeft, Camera, CheckCircle2, Clock, Loader2, MapPin, RefreshCw } from 'lucide-react'
import { isInGoa } from '../lib.js'
import { getReporterId } from '../utils/reporterId.js'

const MAX_ACCURACY_M = 150
const MAX_WIDTH_PX = 1280
const JPEG_QUALITY = 0.8
const LAST_VERIFIED_KEY = 'gairakshak_last_verified_at'
const COOLDOWN_MS = 5 * 60_000

function readCooldownRemainingMs() {
  try {
    const raw = Number(localStorage.getItem(LAST_VERIFIED_KEY) || 0)
    if (!Number.isFinite(raw) || raw <= 0) return 0
    return Math.max(0, raw + COOLDOWN_MS - Date.now())
  } catch {
    return 0
  }
}

function saveVerifiedTimestamp(ts = Date.now()) {
  try {
    localStorage.setItem(LAST_VERIFIED_KEY, String(ts))
  } catch {
    // Ignore storage errors.
  }
}

function formatCountdown(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return `${m}m ${String(s).padStart(2, '0')}s`
}

export default function Report({ token, onDone, onBack }) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)

  const [cooldownMs, setCooldownMs] = useState(readCooldownRemainingMs)
  const [cameraState, setCameraState] = useState('starting') // starting | ready | captured | error
  const [cameraError, setCameraError] = useState('')
  const [capturedUrl, setCapturedUrl] = useState('')

  const [gps, setGps] = useState({ status: 'acquiring', lat: null, lng: null, accuracy: null, error: '' })
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [result, setResult] = useState(null)

  const stopCamera = useCallback(() => {
    const stream = streamRef.current
    if (stream) {
      for (const track of stream.getTracks()) track.stop()
      streamRef.current = null
    }
    if (videoRef.current) videoRef.current.srcObject = null
  }, [])

  const startCamera = useCallback(async () => {
    stopCamera()
    setCapturedUrl('')
    setSubmitError('')
    setCameraError('')
    setCameraState('starting')
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraState('error')
      setCameraError('Live camera is not supported in this browser.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      })
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play().catch(() => {})
      }
      setCameraState('ready')
    } catch (e) {
      setCameraState('error')
      setCameraError(
        e?.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow camera access to capture a live road photo.'
          : 'Could not open rear camera. Close other camera apps and retry.'
      )
    }
  }, [stopCamera])

  const requestGps = useCallback(() => {
    if (!navigator.geolocation) {
      setGps({ status: 'error', lat: null, lng: null, accuracy: null, error: 'GPS is not supported on this device.' })
      return
    }
    setGps(g => ({ ...g, status: 'acquiring', error: '' }))
    navigator.geolocation.getCurrentPosition(
      pos => {
        const { latitude: lat, longitude: lng, accuracy } = pos.coords
        setGps({ status: 'ready', lat, lng, accuracy, error: '' })
      },
      err => {
        const msg =
          err.code === 1
            ? 'GPS permission denied'
            : err.code === 3
              ? 'GPS timed out — step outdoors & retry'
              : 'GPS unavailable'
        setGps({ status: 'error', lat: null, lng: null, accuracy: null, error: msg })
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    )
  }, [])

  useEffect(() => {
    if (cooldownMs <= 0) return
    stopCamera()
    const timer = setInterval(() => {
      const rem = readCooldownRemainingMs()
      setCooldownMs(rem)
      if (rem <= 0) {
        clearInterval(timer)
        startCamera()
        requestGps()
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [cooldownMs > 0, stopCamera, startCamera, requestGps])

  useEffect(() => {
    if (readCooldownRemainingMs() > 0) return () => stopCamera()
    let active = true
    ;(async () => {
      await startCamera()
      if (!active) stopCamera()
    })()
    requestGps()
    return () => {
      active = false
      stopCamera()
    }
  }, [startCamera, stopCamera, requestGps])

  const gpsInGoa = gps.status === 'ready' && isInGoa(gps.lat, gps.lng)
  const gpsAccurate = gps.status === 'ready' && gps.accuracy > 0 && gps.accuracy <= MAX_ACCURACY_M
  const gpsLocked = gpsInGoa && gpsAccurate
  const canSnap = cooldownMs <= 0 && cameraState === 'ready' && gpsLocked && !submitting && !result

  async function handleSnapAndReport() {
    const video = videoRef.current
    if (!video || !video.videoWidth || !video.videoHeight || !gpsLocked) return

    setSubmitting(true)
    setSubmitError('')

    const scale = video.videoWidth > MAX_WIDTH_PX ? MAX_WIDTH_PX / video.videoWidth : 1
    const w = Math.round(video.videoWidth * scale)
    const h = Math.round(video.videoHeight * scale)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    canvas.getContext('2d').drawImage(video, 0, 0, w, h)
    const imageBase64 = canvas.toDataURL('image/jpeg', JPEG_QUALITY)

    // Stop live camera tracks immediately after frame capture.
    stopCamera()
    setCapturedUrl(imageBase64)
    setCameraState('captured')

    try {
      const reporterId = getReporterId()
      const res = await fetch('/api/report', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-reporter-id': reporterId,
        },
        body: JSON.stringify({
          imageBase64,
          lat: gps.lat,
          lng: gps.lng,
          accuracy: gps.accuracy,
          token: token || undefined,
          reporterId,
        }),
      })
      const data = await res.json().catch(() => ({}))

      if (res.status === 429 && data.error === 'cooldown' && Number.isFinite(data.retryAfterSeconds)) {
        const syncedVerifiedAt = Date.now() - Math.max(0, COOLDOWN_MS - data.retryAfterSeconds * 1000)
        saveVerifiedTimestamp(syncedVerifiedAt)
        setCooldownMs(data.retryAfterSeconds * 1000)
        return
      }

      if (!res.ok || data.verified === false) {
        // Do NOT start cooldown on rejected/unverified attempts.
        setSubmitError(data.message || data.error || 'Could not verify photo — tap Retake Photo for a clearer shot.')
        return
      }

      if (data.verified === true) {
        saveVerifiedTimestamp(Date.now())
        setResult(data)
      }
    } catch {
      setSubmitError('Network error while submitting report. Check your connection and tap Retake Photo.')
    } finally {
      setSubmitting(false)
    }
  }

  let gpsLabel = 'Acquiring GPS…'
  let gpsTone = 'border-white/15 text-zinc-200'
  let gpsDot = 'bg-zinc-400 animate-pulse'
  if (gps.status === 'error') {
    gpsLabel = gps.error
    gpsTone = 'border-herd/60 bg-herd/15 text-red-200'
    gpsDot = 'bg-herd'
  } else if (gps.status === 'ready') {
    const acc = Math.round(gps.accuracy)
    if (!gpsInGoa) {
      gpsLabel = `Outside Goa • ±${acc}m`
      gpsTone = 'border-herd/60 bg-herd/15 text-red-200'
      gpsDot = 'bg-herd'
    } else if (!gpsAccurate) {
      gpsLabel = `GPS weak • ±${acc}m (need ≤${MAX_ACCURACY_M}m)`
      gpsTone = 'border-cow/60 bg-cow/15 text-amber-200'
      gpsDot = 'bg-cow animate-pulse'
    } else {
      gpsLabel = `GPS locked • ±${acc}m`
      gpsTone = 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
      gpsDot = 'bg-emerald-400'
    }
  }

  if (cooldownMs > 0 && !result) {
    return (
      <main className="relative flex h-full w-full items-center justify-center bg-ink p-6 text-zinc-100">
        <div className="glass w-full max-w-sm rounded-3xl border border-cow/40 p-6 text-center">
          <Clock size={38} className="mx-auto text-cow" />
          <h1 className="mt-3 text-xl font-extrabold">Thanks for keeping Goa safe</h1>
          <p className="mt-2 text-sm text-zinc-300">
            Next report unlocks in <span className="font-bold text-cow">{formatCountdown(cooldownMs)}</span>
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            Verified reports carry a 5-minute cooldown to keep map alerts accurate.
          </p>
          <button
            type="button"
            onClick={() => { stopCamera(); onBack() }}
            className="mt-5 w-full rounded-xl bg-cow py-3 text-sm font-bold text-ink transition hover:brightness-110"
          >
            View Live Goa Map
          </button>
        </div>
      </main>
    )
  }

  let alertSummary = ''
  if (result) {
    if (result.emailSent) {
      alertSummary = `Pin is live in ${result.village} & Panchayat email alert sent!`
    } else if (result.uniqueReporters === 1) {
      alertSummary = `Pin is live in ${result.village}! (1/${result.minReporters} riders reported — 1 more rider triggers the Panchayat email alert)`
    } else {
      alertSummary = `Pin is live in ${result.village}! (${result.uniqueReporters} riders reported — Panchayat already alerted)`
    }
  }

  return (
    <main className="relative flex h-full w-full flex-col overflow-hidden bg-ink text-zinc-100">
      {/* Live rear camera viewfinder or frozen captured frame */}
      <div className="relative flex-1 overflow-hidden bg-black">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`h-full w-full object-cover ${cameraState === 'captured' ? 'hidden' : 'block'}`}
        />
        {capturedUrl && cameraState === 'captured' && (
          <img src={capturedUrl} alt="Captured live road photo" className="h-full w-full object-cover" />
        )}

        {/* Top overlay: Back button + Live GPS status pill */}
        <header
          className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-2 p-3"
          style={{ paddingTop: 'max(.75rem, env(safe-area-inset-top))' }}
        >
          <button
            type="button"
            onClick={() => { stopCamera(); onBack() }}
            className="glass pointer-events-auto flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition hover:bg-white/15"
          >
            <ArrowLeft size={16} />
            <span>Map</span>
          </button>

          <div className={`glass pointer-events-auto flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold ${gpsTone}`}>
            <span className={`h-2 w-2 rounded-full ${gpsDot}`} />
            <MapPin size={13} />
            <span>{gpsLabel}</span>
            {!gpsLocked && gps.status !== 'acquiring' && (
              <button
                type="button"
                aria-label="Retry GPS"
                onClick={requestGps}
                className="ml-1 rounded-full bg-white/10 p-1 transition hover:bg-white/20"
              >
                <RefreshCw size={12} />
              </button>
            )}
          </div>
        </header>

        {/* Camera starting or permission error */}
        {(cameraState === 'starting' || cameraState === 'error') && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-ink/85 p-6 text-center">
            <div className="glass max-w-sm rounded-3xl p-6">
              {cameraState === 'starting' ? (
                <>
                  <Loader2 size={28} className="mx-auto animate-spin text-cow" />
                  <p className="mt-3 font-semibold">Starting rear camera…</p>
                  <p className="mt-1 text-xs text-zinc-400">Live camera &amp; current Goa GPS are required to prevent fake reports.</p>
                </>
              ) : (
                <>
                  <AlertTriangle size={28} className="mx-auto text-herd" />
                  <p className="mt-3 font-semibold">{cameraError}</p>
                  <button
                    type="button"
                    onClick={startCamera}
                    className="mt-4 inline-flex items-center gap-2 rounded-xl bg-cow px-4 py-2.5 text-sm font-bold text-ink transition hover:brightness-110"
                  >
                    <RefreshCw size={15} />
                    Try Camera Again
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Submitting / Verification overlay */}
        {submitting && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm">
            <div className="glass max-w-xs rounded-3xl p-6 text-center">
              <Loader2 size={32} className="mx-auto animate-spin text-cow" />
              <p className="mt-3 font-bold">Verifying live photo…</p>
              <p className="mt-1 text-xs text-zinc-400">Checking road-safety photo &amp; pinning your Goa GPS location.</p>
            </div>
          </div>
        )}

        {/* Error card after capture (no cooldown timer on failed verification) */}
        {submitError && !submitting && (
          <div className="absolute inset-x-0 bottom-28 z-30 mx-auto w-[92%] max-w-md px-2">
            <div className="glass rounded-2xl border border-herd/50 bg-ink/90 p-4 text-center">
              <p className="text-sm font-medium text-red-200">{submitError}</p>
              <div className="mt-3 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={startCamera}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-cow px-4 py-2 text-sm font-bold text-ink transition hover:brightness-110"
                >
                  <Camera size={15} />
                  Retake Photo
                </button>
                <button
                  type="button"
                  onClick={() => { stopCamera(); onBack() }}
                  className="rounded-xl border border-white/15 px-4 py-2 text-sm font-medium transition hover:bg-white/10"
                >
                  Back to Map
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Success card */}
        {result && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm">
            <div className="glass w-full max-w-sm rounded-3xl border border-cow/40 p-6 text-center">
              <CheckCircle2 size={38} className="mx-auto text-emerald-400" />
              <h2 className="mt-3 text-lg font-extrabold">{alertSummary}</h2>
              {result.subDist && (
                <p className="mt-1 text-xs text-zinc-400">
                  {result.village} • {result.subDist}
                </p>
              )}
              <button
                type="button"
                onClick={() => onDone(result)}
                className="mt-5 w-full rounded-xl bg-cow py-3 text-sm font-bold text-ink transition hover:brightness-110"
              >
                View Pin on Live Map
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bottom shutter bar */}
      {!result && (
        <footer
          className="glass z-20 flex flex-col items-center gap-2 border-t border-white/10 px-4 py-4"
          style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
        >
          {!gpsLocked && (
            <p className="text-center text-xs text-zinc-400">
              {gps.status === 'acquiring'
                ? 'Waiting for accurate current Goa GPS lock…'
                : 'Submission blocked until accurate Goa GPS is locked (≤150m).'}
            </p>
          )}
          <button
            type="button"
            disabled={!canSnap}
            onClick={handleSnapAndReport}
            className="flex w-full max-w-sm items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-cow to-herd px-6 py-3.5 text-base font-extrabold text-ink shadow-[0_0_24px_rgba(255,107,0,0.4)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
          >
            <Camera size={20} />
            <span>Snap &amp; Report</span>
          </button>
        </footer>
      )}
    </main>
  )
}
