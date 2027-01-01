import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL, key = import.meta.env.VITE_SUPABASE_ANON_KEY
export const supabase = url && key ? createClient(url, key) : null
export const isLive = (r, now) => r.status === 'active' && Date.parse(r.expires_at) > now

export function isInGoa(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= 14.75 && lat <= 15.85 && lng >= 73.65 && lng <= 74.38
}

export function getDeviceId() {
  try {
    let id = localStorage.getItem('gairakshak_device_id')
    if (!id) {
      id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`
      localStorage.setItem('gairakshak_device_id', id)
    }
    return id
  } catch {
    return ''
  }
}

export function ago(t, now) {
  const m = Math.max(0, Math.floor((now - Date.parse(t)) / 60000))
  const [n, u] = m < 60 ? [m, 'min'] : m < 1440 ? [Math.floor(m / 60), 'hour'] : [Math.floor(m / 1440), 'day']
  return m < 1 ? 'Just now' : `${n} ${u}${n === 1 ? '' : 's'} ago`
}

export function haversineMetres(aLat, aLng, bLat, bLng) {
  const r = Math.PI / 180
  const h = Math.sin((bLat - aLat) * r / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin((bLng - aLng) * r / 2) ** 2
  return 12742000 * Math.asin(Math.sqrt(h))
}

/**
 * Group reports within `radiusMetres` (default 250 m) using Haversine distance.
 * Each group keeps its reports sorted newest-first so `items[0]` has the latest photo and timestamp.
 */
export function groupReportsByRadius(reports, radiusMetres = 250) {
  const sorted = [...reports].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
  const groups = []
  for (const r of sorted) {
    const match = groups.find(g => haversineMetres(g.lat, g.lng, r.lat, r.lng) <= radiusMetres)
    if (match) {
      match.items.push(r)
      const n = match.items.length
      match.lat = (match.lat * (n - 1) + r.lat) / n
      match.lng = (match.lng * (n - 1) + r.lng) / n
      match.riderCount = n
    } else {
      groups.push({
        id: r.id,
        lat: r.lat,
        lng: r.lng,
        area: r.area,
        created_at: r.created_at,
        riderCount: 1,
        items: [r],
      })
    }
  }
  return groups
}
