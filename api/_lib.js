import { createHmac, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { createClient } from '@supabase/supabase-js'
import nodemailer from 'nodemailer'
import { findVillageForCoords, haversineMetres } from '../src/utils/villageLookup.js'

const panchayats = JSON.parse(readFileSync(new URL('../data/panchayats.json', import.meta.url), 'utf8'))
const villagesGeoJson = JSON.parse(
  readFileSync(path.join(process.cwd(), 'public/data/goa-villages.geojson'), 'utf8')
)

export const db = () => createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
export const metres = haversineMetres

export function must({ data, error }) {
  if (error) throw error
  return data
}

export function isAdminAuthorized(request) {
  const secret = process.env.ADMIN_SECRET
  const provided = request.headers.get('x-admin-key') || ''
  if (!secret || !provided) return false
  const expectedBuf = Buffer.from(secret)
  const gotBuf = Buffer.from(provided)
  return gotBuf.length === expectedBuf.length && timingSafeEqual(gotBuf, expectedBuf)
}

export function isInGoa(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= 14.75 && lat <= 15.85 && lng >= 73.65 && lng <= 74.38
}

export function mapBaseUrl() {
  return (process.env.MAP_URL || '').replace(/\/+$/, '')
}

function normalizePanchayatKey(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\bsattari\b/g, 'satari')
    .replace(/[.'’]/g, '')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function findPanchayatEmail(villageName, subDist) {
  const vNorm = normalizePanchayatKey(villageName)
  const tNorm = normalizePanchayatKey(subDist)
  const match =
    (vNorm && tNorm && panchayats.byVillageTaluka?.[`${vNorm}|${tNorm}`]) ||
    (vNorm && panchayats.byVillage?.[vNorm]) ||
    null
  if (match?.email) return { email: match.email, panchayat: match.panchayat }
  return {
    email: process.env.DEFAULT_ALERT_EMAIL || process.env.GMAIL_USER || '',
    panchayat: villageName || 'Goa',
  }
}

export function findVillage(lat, lng) {
  return findVillageForCoords(lat, lng, villagesGeoJson)
}

const graph = () => `https://graph.facebook.com/${process.env.WA_API_VERSION || 'v27.0'}`
const waAuth = () => ({ Authorization: `Bearer ${process.env.WA_TOKEN}` })

export async function sendWhatsApp(to, payload) {
  const res = await fetch(`${graph()}/${process.env.WA_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: { ...waAuth(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, ...payload }),
  })
  if (!res.ok) console.error('WhatsApp send failed', res.status, await res.text())
}

export const sayWhatsApp = (to, body) => sendWhatsApp(to, { type: 'text', text: { body, preview_url: true } })

export function signReportToken(phone, ttlMs = 5 * 60_000) {
  const secret = process.env.WA_APP_SECRET
  if (!secret) throw new Error('WA_APP_SECRET is not configured')
  const payload = Buffer.from(JSON.stringify({ phone, exp: Date.now() + ttlMs })).toString('base64url')
  const sig = createHmac('sha256', secret).update(payload).digest('base64url')
  return `${payload}.${sig}`
}

export function verifyReportToken(token) {
  const secret = process.env.WA_APP_SECRET
  if (!secret || typeof token !== 'string') return { ok: false, error: 'invalid' }
  const parts = token.split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, error: 'invalid' }
  const [payloadB64, sigB64] = parts
  const expected = createHmac('sha256', secret).update(payloadB64).digest('base64url')
  const gotBuf = Buffer.from(sigB64)
  const expBuf = Buffer.from(expected)
  if (gotBuf.length !== expBuf.length || !timingSafeEqual(gotBuf, expBuf)) return { ok: false, error: 'invalid' }
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'))
    if (typeof payload.phone !== 'string' || !payload.phone || typeof payload.exp !== 'number') {
      return { ok: false, error: 'invalid' }
    }
    if (Date.now() > payload.exp) return { ok: false, error: 'expired' }
    return { ok: true, phone: payload.phone }
  } catch {
    return { ok: false, error: 'invalid' }
  }
}

export async function notifyPanchayat({
  recipientEmail,
  panchayatName,
  village,
  reports24h,
  uniqueReporters,
  isEscalation,
}) {
  const gmailUser = process.env.GMAIL_USER
  const gmailPass = process.env.GMAIL_APP_PASSWORD
  const actualTarget = recipientEmail || process.env.DEFAULT_ALERT_EMAIL || gmailUser
  const isTestMode = process.env.EMAIL_TEST_MODE === 'true'
  const to = isTestMode ? gmailUser : actualTarget

  if (!gmailUser || !gmailPass || !to) {
    console.warn('Skipping Panchayat alert email: GMAIL_USER, GMAIL_APP_PASSWORD, or recipient missing')
    return false
  }

  try {
    const mail = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: gmailUser, pass: gmailPass },
      connectionTimeout: 8000,
      socketTimeout: 10000,
    })
    const latest = reports24h[0]
    const totalReports = reports24h.length
    const place = village?.subDist ? `${village.name} (${village.subDist})` : (village?.name || latest?.area || 'Goa')
    const label = isEscalation ? 'Escalation alert' : 'Stray cattle alert'
    const baseSubject = `${label}: ${uniqueReporters} riders reported cattle in ${place}`
    const subject = isTestMode ? `[TEST - Target: ${actualTarget}] ${baseSubject}` : baseSubject

    const pinsHtml = reports24h
      .slice(0, 5)
      .map((r, idx) => {
        const when = new Date(r.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
        const mapLink = `https://www.google.com/maps?q=${r.lat},${r.lng}`
        return `<li><a href="${mapLink}">Spot #${idx + 1} (${Number(r.lat).toFixed(5)}, ${Number(r.lng).toFixed(5)})</a> — ${when} IST</li>`
      })
      .join('')

    const photosHtml = [...new Set(reports24h.map(r => r.photo_url).filter(Boolean))]
      .slice(0, 4)
      .map((url, idx) => `<img src="${url}" alt="Reported cattle ${idx + 1}" style="max-width:100%;margin-top:8px;border-radius:8px">`)
      .join('')

    await mail.sendMail({
      from: `GaiRakshak Goa <${gmailUser}>`,
      to,
      subject,
      html: `<h2>${label} — ${place}</h2>
        <p><b>Panchayat:</b> ${panchayatName || place}<br>
        <b>Village:</b> ${village?.name || place}<br>
        <b>Unique riders (last 24h):</b> ${uniqueReporters}<br>
        <b>Total reports (last 24h):</b> ${totalReports}</p>
        <h3>Reported Locations</h3>
        <ul>${pinsHtml}</ul>
        <h3>Live Camera Photos</h3>
        ${photosHtml}`,
    })
    return true
  } catch (e) {
    console.error('Email failed', e.message)
    return false
  }
}
