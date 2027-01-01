import { createHmac, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import nodemailer from 'nodemailer'

const zones = JSON.parse(readFileSync(new URL('../data/panchayats.json', import.meta.url), 'utf8'))

export const db = () => createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

export function metres(aLat, aLng, bLat, bLng) {
  const r = Math.PI / 180
  const h = Math.sin((bLat - aLat) * r / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin((bLng - aLng) * r / 2) ** 2
  return 12742000 * Math.asin(Math.sqrt(h))
}

export function must({ data, error }) {
  if (error) throw error
  return data
}

export function isInGoa(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= 14.75 && lat <= 15.85 && lng >= 73.65 && lng <= 74.38
}

export function mapBaseUrl() {
  return (process.env.MAP_URL || '').replace(/\/+$/, '')
}

export function findPanchayat(lat, lng) {
  const zone = zones.reduce((a, b) => metres(lat, lng, a.lat, a.lng) <= metres(lat, lng, b.lat, b.lng) ? a : b)
  const area = metres(lat, lng, zone.lat, zone.lng) <= zone.radius_km * 1000 ? zone.name : `Near ${zone.name}`
  return { zone, area }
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

export async function notifyPanchayat(zone, r) {
  try {
    const mail = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
      connectionTimeout: 8000,
      socketTimeout: 10000,
    })
    const pin = `https://www.google.com/maps?q=${r.lat},${r.lng}`
    const when = new Date(r.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
    await mail.sendMail({
      from: `GaiRakshak <${process.env.GMAIL_USER}>`,
      to: zone.email,
      subject: `Stray cattle reported near ${zone.name}`,
      html: `<h2>Stray cattle near ${zone.name}</h2><p><b>Reported:</b> ${when} IST</p><p><a href="${pin}">Open the pin in Google Maps</a></p><img src="${r.photo_url}" alt="Reported cattle" style="max-width:100%">`,
    })
  } catch (e) { console.error('Email failed', e.message) }
}
