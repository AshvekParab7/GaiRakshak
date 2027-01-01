import { createHmac, timingSafeEqual } from 'node:crypto'
import { db, mapBaseUrl, sayWhatsApp, sendWhatsApp, signReportToken } from './_lib.js'

async function sendCameraLink(from, isGalleryAttempt = false) {
  const token = signReportToken(from)
  const reportUrl = `${mapBaseUrl()}/report?token=${encodeURIComponent(token)}`
  const bodyText = isGalleryAttempt
    ? 'Gallery photos are not accepted. To prevent fake reports, live camera capture and current GPS are required. Open the camera below (link valid for 5 min):'
    : 'To prevent fake reports, cattle sightings require a live camera photo and your current GPS location. Tap below to report (link valid for 5 min):'

  await sendWhatsApp(from, {
    type: 'interactive',
    interactive: {
      type: 'cta_url',
      body: { text: bodyText },
      action: {
        name: 'cta_url',
        parameters: {
          display_text: 'Open Live Camera',
          url: reportUrl,
        },
      },
    },
  })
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

      await sendCameraLink(msg.from, msg.type === 'image')
    } catch (e) {
      console.error(e)
      await sayWhatsApp(msg.from, 'Something went wrong on our side. Please try again in a minute.').catch(console.error)
    }
  }
  return new Response('OK')
}
