import { createHash, randomUUID } from 'node:crypto'
import { db, findPanchayatEmail, findVillage, isInGoa, mapBaseUrl, metres, must, notifyPanchayat, sayWhatsApp, verifyReportToken } from './_lib.js'

const MAX_ACCURACY_M = 150
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const NEARBY_RADIUS_M = 250

const USER_COOLDOWN_MINUTES = Number(process.env.USER_COOLDOWN_MINUTES || 5)
const ALERT_MIN_REPORTERS = Number(process.env.ALERT_MIN_REPORTERS || 2)
const ALERT_REPEAT_STEP = Number(process.env.ALERT_REPEAT_STEP || 3)
const ALERT_COOLDOWN_MINUTES = Number(process.env.ALERT_COOLDOWN_MINUTES || 1440)

const MAX_FAILED_RETRIES = 5
const FAILED_RETRY_WINDOW_MS = 5 * 60_000
const failedRetriesByReporter = new Map()
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const VERIFY_PROMPT = `You are a strict road-safety image verifier for Goa, India.
Analyze the image and return ONLY valid JSON: {"is_cattle": true} or {"is_cattle": false}.

Return {"is_cattle": true} ONLY if:
- This is a real, genuine live camera photograph (not a drawing, cartoon, clipart, AI art, or toy), AND
- At least one live cow, bull, calf, or buffalo is clearly visible on or directly alongside a road, street, highway, or public roadside.

Return {"is_cattle": false} if:
- The image is a photo taken of another phone, tablet, laptop, monitor, or TV screen (reject pixel grids, moire patterns, device bezels, or screen glare).
- The image is an illustration, clipart, meme, screenshot, or AI-generated art.
- No cattle are clearly visible, or the image is too blurry or dark to confirm.`

function decodeJpegBase64(input) {
  if (typeof input !== 'string' || !input) return null
  const stripped = input.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '')
  const buf = Buffer.from(stripped, 'base64')
  if (!buf.length || buf.length > MAX_IMAGE_BYTES) return null
  return buf
}

async function verifyCattlePhoto(buffer) {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{
        parts: [
          { text: VERIFY_PROMPT },
          { inline_data: { mime_type: 'image/jpeg', data: buffer.toString('base64') } },
        ],
      }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: { is_cattle: { type: 'BOOLEAN' } },
          required: ['is_cattle'],
        },
      },
    }),
  })
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${await res.text()}`)
  const json = await res.json()
  const out = JSON.parse(json.candidates?.[0]?.content?.parts?.[0]?.text || '{}')
  return out.is_cattle === true
}

function resolveReporterId(request, bodyReporterId) {
  const candidate = (request.headers.get('x-reporter-id') || bodyReporterId || '').trim()
  if (UUID_RE.test(candidate)) return candidate.toLowerCase()
  const clientIp = request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  const userAgent = request.headers.get('user-agent') || 'unknown'
  return createHash('sha256').update(`${clientIp}|${userAgent}`).digest('hex')
}

function pruneAndCheckRetries(reporterId, nowMs) {
  const cutoff = nowMs - FAILED_RETRY_WINDOW_MS
  const list = (failedRetriesByReporter.get(reporterId) || []).filter(ts => ts > cutoff)
  if (list.length) failedRetriesByReporter.set(reporterId, list)
  else failedRetriesByReporter.delete(reporterId)
  if (list.length >= MAX_FAILED_RETRIES) {
    const retryAfterSeconds = Math.max(1, Math.ceil((list[0] + FAILED_RETRY_WINDOW_MS - nowMs) / 1000))
    return { blocked: true, retryAfterSeconds }
  }
  return { blocked: false, list }
}

function recordFailedRetry(reporterId, nowMs) {
  const cutoff = nowMs - FAILED_RETRY_WINDOW_MS
  const list = (failedRetriesByReporter.get(reporterId) || []).filter(ts => ts > cutoff)
  list.push(nowMs)
  failedRetriesByReporter.set(reporterId, list)
}

async function maybeSendVillageAlert(s, village, nowMs) {
  const since24h = new Date(nowMs - 24 * 3600_000).toISOString()
  const reports24h = must(
    await s
      .from('reports')
      .select('id, lat, lng, area, photo_url, reporter_id, created_at')
      .eq('area', village.name)
      .gte('created_at', since24h)
      .order('created_at', { ascending: false })
  )

  const uniqueReporters = new Set(reports24h.map(r => r.reporter_id || r.id)).size

  const lastAlert = must(
    await s
      .from('village_alert_logs')
      .select('id, unique_reporters_at_alert, sent_at')
      .eq('village_name', village.name)
      .order('sent_at', { ascending: false })
      .limit(1)
      .maybeSingle()
  )

  const lastSentMs = lastAlert ? Date.parse(lastAlert.sent_at) : 0
  const lastAlertIn24h = Boolean(lastAlert) && (nowMs - lastSentMs) < 24 * 3600_000
  const cooldownPassed = !lastAlert || (nowMs - lastSentMs) >= ALERT_COOLDOWN_MINUTES * 60_000
  const isFirstAlert = !lastAlertIn24h && cooldownPassed && uniqueReporters >= ALERT_MIN_REPORTERS
  const isEscalation = lastAlertIn24h && cooldownPassed && uniqueReporters >= lastAlert.unique_reporters_at_alert + ALERT_REPEAT_STEP

  let emailSent = false
  if (isFirstAlert || isEscalation) {
    const { email } = findPanchayatEmail(village.name, village.subDist)
    emailSent = await notifyPanchayat({
      recipientEmail: email,
      village,
      reports24h,
      uniqueReporters,
    })
    if (emailSent) {
      must(await s.from('village_alert_logs').insert({
        village_name: village.name,
        recipient_email: email,
        unique_reporters_at_alert: uniqueReporters,
      }))
    }
  }

  return { emailSent, uniqueReporters }
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => null)
    if (!body) return Response.json({ verified: false, canRetry: true, message: 'Invalid request payload.' }, { status: 400 })

    const { imageBase64, lat, lng, accuracy, token, reporterId: bodyReporterId, deviceId } = body

    let phone = null
    if (token) {
      const check = verifyReportToken(token)
      if (!check.ok) {
        const msg = check.error === 'expired'
          ? 'Your WhatsApp report link expired (5 min limit). Message the WhatsApp bot for a fresh link.'
          : 'Invalid WhatsApp report link. Please request a fresh link from the WhatsApp bot.'
        return Response.json({ error: msg }, { status: 401 })
      }
      phone = check.phone
    }

    const reporterId = resolveReporterId(request, bodyReporterId || deviceId)
    const s = db()
    const nowMs = Date.now()

    // Check 5-minute cooldown ONLY against verified/saved reports before calling Gemini Vision.
    const cooldownMs = USER_COOLDOWN_MINUTES * 60_000
    const cooldownSince = new Date(nowMs - cooldownMs).toISOString()
    const lastVerified = must(
      await s
        .from('reports')
        .select('created_at')
        .eq('reporter_id', reporterId)
        .gte('created_at', cooldownSince)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
    )
    if (lastVerified) {
      const elapsedMs = nowMs - Date.parse(lastVerified.created_at)
      const retryAfterSeconds = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 1000))
      return Response.json({
        error: 'cooldown',
        retryAfterSeconds,
        message: 'You already reported recently. Please wait before submitting again.',
      }, { status: 429 })
    }

    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(accuracy)) {
      return Response.json({ verified: false, canRetry: true, message: 'Valid GPS coordinates are required — tap Retake Photo once GPS locks.' }, { status: 400 })
    }
    if (accuracy <= 0 || accuracy > MAX_ACCURACY_M) {
      return Response.json({ verified: false, canRetry: true, message: `GPS accuracy (±${Math.round(accuracy)}m) must be ≤ ${MAX_ACCURACY_M}m — step outdoors and retry.` }, { status: 400 })
    }
    if (!isInGoa(lat, lng)) {
      return Response.json({ verified: false, canRetry: true, message: 'Location is outside Goa. Live reports are restricted to Goa.' }, { status: 400 })
    }

    const buffer = decodeJpegBase64(imageBase64)
    if (!buffer) {
      return Response.json({ verified: false, canRetry: true, message: 'Captured photo is missing or too large — tap Retake Photo.' }, { status: 400 })
    }

    const retryGuard = pruneAndCheckRetries(reporterId, nowMs)
    if (retryGuard.blocked) {
      return Response.json({
        error: 'retry_limit',
        retryAfterSeconds: retryGuard.retryAfterSeconds,
        message: 'Too many unverified attempts. Please wait a few minutes before trying again.',
      }, { status: 429 })
    }

    const isCattle = await verifyCattlePhoto(buffer)
    if (!isCattle) {
      recordFailedRetry(reporterId, nowMs)
      return Response.json({
        verified: false,
        canRetry: true,
        message: 'No stray cattle detected on the road (blurry shots or photos of screens are rejected) — tap Retake Photo for a clearer photo.',
      }, { status: 422 })
    }

    const path = `${randomUUID()}.jpg`
    must(await s.storage.from('cattle-photos').upload(path, buffer, { contentType: 'image/jpeg' }))
    const photo_url = s.storage.from('cattle-photos').getPublicUrl(path).data.publicUrl

    const active = must(await s.from('reports').select('id, lat, lng, created_at').eq('status', 'active').gt('expires_at', new Date(nowMs).toISOString()))

    const village = findVillage(lat, lng)
    const row = must(await s.from('reports').insert({
      lat,
      lng,
      area: village.name,
      photo_url,
      reporter_id: reporterId,
      count: 1,
      expires_at: new Date(nowMs + 3 * 3600_000).toISOString(),
    }).select().single())

    const { emailSent, uniqueReporters } = await maybeSendVillageAlert(s, village, nowMs)

    const nearbyCount = active.filter(r => metres(lat, lng, r.lat, r.lng) <= NEARBY_RADIUS_M).length + 1
    if (phone) {
      const riderText = nearbyCount === 1 ? '1 rider' : `${nearbyCount} riders`
      const villageText = village.subDist ? `${village.name} (${village.subDist})` : village.name
      await sayWhatsApp(phone, `Your pin is live. ${riderText} reported this spot.\nVillage: ${villageText}\n${mapBaseUrl()}`)
    }

    return Response.json({
      verified: true,
      ok: true,
      id: row.id,
      lat: row.lat,
      lng: row.lng,
      village: village.name,
      area: village.name,
      subDist: village.subDist,
      nearbyCount,
      uniqueReporters,
      minReporters: ALERT_MIN_REPORTERS,
      emailSent,
      photo_url,
    })
  } catch (e) {
    console.error(e)
    return Response.json({ error: 'Could not save report. Please try again.' }, { status: 500 })
  }
}
