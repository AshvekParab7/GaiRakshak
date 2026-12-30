import { createClient } from '@supabase/supabase-js'
const url = import.meta.env.VITE_SUPABASE_URL, key = import.meta.env.VITE_SUPABASE_ANON_KEY
export const supabase = url && key ? createClient(url, key) : null
export const isLive = (r, now) => r.status === 'active' && Date.parse(r.expires_at) > now
export function ago(t, now) {
  const m = Math.max(0, Math.floor((now - Date.parse(t)) / 60000))
  const [n, u] = m < 60 ? [m, 'min'] : m < 1440 ? [Math.floor(m / 60), 'hour'] : [Math.floor(m / 1440), 'day']
  return m < 1 ? 'Just now' : `${n} ${u}${n === 1 ? '' : 's'} ago`
}
