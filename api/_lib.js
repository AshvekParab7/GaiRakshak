import { createClient } from '@supabase/supabase-js'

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
