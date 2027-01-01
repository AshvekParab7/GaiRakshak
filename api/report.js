import { createHash, randomUUID } from 'node:crypto'
import { db, findPanchayat, isInGoa, mapBaseUrl, metres, must, notifyPanchayat, sayWhatsApp, verifyReportToken } from './_lib.js'

const RATE_LIMIT_MS = 15 * 60_000
const RATE_LIMIT_RADIUS_M = 250
const MAX_ACCURACY_M = 150
const MAX_IMAGE_BYTES = 5 * 1024 * 1024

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

function getReporterKey(request, phone, deviceId) {
  const ip = request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  const raw = phone ? `wa:${phone}` : `web:${ip}:${typeof deviceId === 'string' ? deviceId.slice(0, 64) : ''}`
  return createHash('sha256').update(raw + (process.env.SUPABASE_SERVICE_ROLE_KEY || '')).digest('hex').slice(0, 24)
}

async function checkAndRecordRateLimit(s, userKey, lat, lng, nowMs) {
  const since = new Date(nowMs - RATE_LIMIT_MS).toISOString()
  const prefix = `rl:${userKey}:`
  const recent = must(await s.from('processed_messages').select('id').like('id', `${prefix}%`).gte('created_at', since))
  for (const row of recent) {
    const parts = row.id.slice(prefix.length).split(':')
    const rLat = Number(parts[0]), rLng = Number(parts[1])
    if (Number.isFinite(rLat) && Number.isFinite(rLng) && metres(lat, lng, rLat, rLng) <= RATE_LIMIT_RADIUS_M) {
      return false
    }
  }
  return true
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => null)
    if (!body) return Response.json({ error: 'Invalid request payload.' }, { status: 400 })

    const { imageBase64, lat, lng, accuracy, token, deviceId } = body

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

    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(accuracy)) {
      return Response.json({ error: 'Valid GPS coordinates are required.' }, { status: 400 })
    }
    if (accuracy <= 0 || accuracy > MAX_ACCURACY_M) {
      return Response.json({ error: `GPS accuracy (±${Math.round(accuracy)}m) must be ≤ ${MAX_ACCURACY_M}m.` }, { status: 400 })
    }
    if (!isInGoa(lat, lng)) {
      return Response.json({ error: 'Location is outside Goa. Live reports are restricted to Goa.' }, { status: 400 })
    }

    const buffer = decodeJpegBase64(imageBase64)
    if (!buffer) {
      return Response.json({ error: 'Captured photo is missing or too large.' }, { status: 400 })
    }

    const s = db()
    const nowMs = Date.now()
    const userKey = getReporterKey(request, phone, deviceId)
    const allowed = await checkAndRecordRateLimit(s, userKey, lat, lng, nowMs)
    if (!allowed) {
      return Response.json({ error: 'You already reported this spot recently. Please wait 15 minutes before reporting within 250m again.' }, { status: 429 })
    }

    const isCattle = await verifyCattlePhoto(buffer)
    if (!isCattle) {
      return Response.json({
        error: 'No stray cattle confirmed on the road. Please take a clear live photo of real cattle (photos of screens or illustrations are rejected).',
      }, { status: 422 })
    }

    const path = `${randomUUID()}.jpg`
    must(await s.storage.from('cattle-photos').upload(path, buffer, { contentType: 'image/jpeg' }))
    const photo_url = s.storage.from('cattle-photos').getPublicUrl(path).data.publicUrl

    const active = must(await s.from('reports').select('id, lat, lng, created_at').eq('status', 'active').gt('expires_at', new Date(nowMs).toISOString()))
    const recentDup = active.some(r => Date.parse(r.created_at) >= nowMs - 30 * 60_000 && metres(lat, lng, r.lat, r.lng) <= 150)

    const { zone, area } = findPanchayat(lat, lng)
    const row = must(await s.from('reports').insert({
      lat,
      lng,
      area,
      photo_url,
      count: 1,
      expires_at: new Date(nowMs + 3 * 3600_000).toISOString(),
    }).select().single())

    await s.from('processed_messages').insert({ id: `rl:${userKey}:${lat.toFixed(5)}:${lng.toFixed(5)}:${nowMs}` })

    if (!recentDup) await notifyPanchayat(zone, row)

    const nearbyCount = active.filter(r => metres(lat, lng, r.lat, r.lng) <= RATE_LIMIT_RADIUS_M).length + 1
    if (phone) {
      const riderText = nearbyCount === 1 ? '1 rider' : `${nearbyCount} riders`
      await sayWhatsApp(phone, `Your pin is live. ${riderText} reported this spot.\nPanchayat area: ${area}\n${mapBaseUrl()}`)
    }

    return Response.json({ ok: true, id: row.id, area, nearbyCount, photo_url })
  } catch (e) {
    console.error(e)
    return Response.json({ error: 'Could not save report. Please try again.' }, { status: 500 })
  }
}
