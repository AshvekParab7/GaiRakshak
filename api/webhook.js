import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import nodemailer from 'nodemailer'
import { db, metres, must } from './_lib.js'

const zones = JSON.parse(readFileSync(new URL('../data/panchayats.json', import.meta.url), 'utf8'))
const graph = () => `https://graph.facebook.com/${process.env.WA_API_VERSION || 'v27.0'}`
const auth = () => ({ Authorization: `Bearer ${process.env.WA_TOKEN}` })
const HELP = 'Send a photo of stray cattle on the road -> tap Send Location -> pin goes live on Goa Cattle Watch.\nPowered by GaiRakshak.'

async function send(to, payload) {
  const res = await fetch(`${graph()}/${process.env.WA_PHONE_NUMBER_ID}/messages`, {
    method: 'POST', headers: { ...auth(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, ...payload })
  })
  if (!res.ok) console.error('WhatsApp send failed', res.status, await res.text())
}
const say = (to, body) => send(to, { type: 'text', text: { body, preview_url: true } })

async function download(id) {
  const meta = await fetch(`${graph()}/${id}`, { headers: auth() })
  if (!meta.ok) throw new Error(`Media lookup ${meta.status}`)
  const { url, mime_type } = await meta.json()
  const file = await fetch(url, { headers: auth() })
  if (!file.ok) throw new Error(`Media download ${file.status}`)
  return { buffer: Buffer.from(await file.arrayBuffer()), mime: mime_type || 'image/jpeg' }
}

const VERIFY_PROMPT = `You are a strict road-safety image verifier for Goa, India.
Analyze the image and return ONLY valid JSON: {"is_cattle": true} or {"is_cattle": false}.

Return {"is_cattle": true} ONLY if:
- This is a real, genuine camera photograph (not a drawing, cartoon, clipart, AI art, or toy), AND
- At least one live cow, bull, calf, or buffalo is clearly visible on or directly alongside a road, street, highway, or public roadside.

Return {"is_cattle": false} if:
- The image is an illustration, clipart, meme, screenshot, or a photo taken of another phone/laptop/TV screen.
- No cattle are clearly visible, or the image is too blurry/dark to confirm.`

async function verify({ buffer, mime }) {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ parts: [
        { text: VERIFY_PROMPT },
        { inline_data: { mime_type: mime, data: buffer.toString('base64') } }
      ] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: { is_cattle: { type: 'BOOLEAN' } },
          required: ['is_cattle']
        }
      }
    })
  })
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${await res.text()}`)
  const json = await res.json()
  const out = JSON.parse(json.candidates?.[0]?.content?.parts?.[0]?.text || '{}')
  return out.is_cattle === true
}

async function onImage(s, from, msg) {
  const media = await download(msg.image.id)
  const isCattle = await verify(media)
  if (!isCattle) return say(from, 'I could not spot stray cattle in that photo. Please send a clear photo of the cattle on the road.')
  const path = `${randomUUID()}.${media.mime.includes('png') ? 'png' : 'jpg'}`
  must(await s.storage.from('cattle-photos').upload(path, media.buffer, { contentType: media.mime }))
  const photo_url = s.storage.from('cattle-photos').getPublicUrl(path).data.publicUrl
  must(await s.from('pending_reports').upsert({ phone: from, photo_url, count: 1, created_at: new Date().toISOString() }))
  await send(from, { type: 'interactive', interactive: {
    type: 'location_request_message',
    body: { text: 'Stray cattle spotted. Tap below to pin the road location:' },
    action: { name: 'send_location' }
  } })
}

async function email(zone, r) {
  try {
    const mail = nodemailer.createTransport({ service: 'gmail', auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD }, connectionTimeout: 8000, socketTimeout: 10000 })
    const pin = `https://www.google.com/maps?q=${r.lat},${r.lng}`
    const when = new Date(r.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
    await mail.sendMail({
      from: `GaiRakshak <${process.env.GMAIL_USER}>`, to: zone.email,
      subject: `Stray cattle reported near ${zone.name}`,
      html: `<h2>Stray cattle near ${zone.name}</h2><p><b>Reported:</b> ${when} IST</p><p><a href="${pin}">Open the pin in Google Maps</a></p><img src="${r.photo_url}" alt="Reported cattle" style="max-width:100%">`
    })
  } catch (e) { console.error('Email failed', e.message) }
}

async function onLocation(s, from, { latitude: lat, longitude: lng }) {
  // Deleting first claims the row, so two quick location messages cannot create two pins.
  const pending = must(await s.from('pending_reports').delete().eq('phone', from)
    .gte('created_at', new Date(Date.now() - 30 * 60000).toISOString()).select().maybeSingle())
  if (!pending) return say(from, 'Please send a photo of the cattle first, then share the location.')
  try {
    if (lat < 14.85 || lat > 15.85 || lng < 73.65 || lng > 74.35) return await say(from, 'That location is outside Goa. Send the photo again and pin a spot in Goa.')
    const nowMs = Date.now()
    const active = must(await s.from('reports').select('*').eq('status', 'active').gt('expires_at', new Date(nowMs).toISOString()))
    const recentDup = active.some(r => Date.parse(r.created_at) >= nowMs - 30 * 60000 && metres(lat, lng, r.lat, r.lng) <= 150)
    const zone = zones.reduce((a, b) => metres(lat, lng, a.lat, a.lng) <= metres(lat, lng, b.lat, b.lng) ? a : b)
    const area = metres(lat, lng, zone.lat, zone.lng) <= zone.radius_km * 1000 ? zone.name : `Near ${zone.name}`
    const row = must(await s.from('reports').insert({
      lat, lng, area, photo_url: pending.photo_url, count: pending.count ?? 1,
      expires_at: new Date(nowMs + 3 * 3600000).toISOString()
    }).select().single())
    if (!recentDup) await email(zone, row)
    const nearbyCount = active.filter(r => metres(lat, lng, r.lat, r.lng) <= 250).length + 1
    const riderText = nearbyCount === 1 ? '1 rider' : `${nearbyCount} riders`
    await say(from, `Your pin is live. ${riderText} reported this spot.\nPanchayat area: ${area}\n${process.env.MAP_URL}`)
  } catch (e) {
    await s.from('pending_reports').upsert(pending)
    throw e
  }
}

export function GET(request) {
  const q = new URL(request.url).searchParams
  const ok = q.get('hub.mode') === 'subscribe' && process.env.WA_VERIFY_TOKEN && q.get('hub.verify_token') === process.env.WA_VERIFY_TOKEN
  return new Response(ok ? q.get('hub.challenge') : 'Forbidden', { status: ok ? 200 : 403 })
}

export async function POST(request) {
  const raw = await request.text()
  const expected = Buffer.from('sha256=' + createHmac('sha256', process.env.WA_APP_SECRET || '').update(raw).digest('hex'))
  const got = Buffer.from(request.headers.get('x-hub-signature-256') || '')
  if (!process.env.WA_APP_SECRET || got.length !== expected.length || !timingSafeEqual(got, expected))
    return new Response('Bad signature', { status: 401 })

  const messages = JSON.parse(raw).entry?.flatMap(e => e.changes?.flatMap(c => c.value?.messages || []) || []) || []
  for (const msg of messages) {
    try {
      const s = db()
      const { error } = await s.from('processed_messages').insert({ id: msg.id })
      if (error?.code === '23505') continue // Meta retry
      if (error) throw error
      if (msg.type === 'image') await onImage(s, msg.from, msg)
      else if (msg.type === 'location') await onLocation(s, msg.from, msg.location)
      else if (msg.type === 'text') await say(msg.from, HELP)
    } catch (e) {
      console.error(e)
      await say(msg.from, 'Something went wrong on our side. Please try again in a minute.').catch(console.error)
    }
  }
  return new Response('OK')
}
