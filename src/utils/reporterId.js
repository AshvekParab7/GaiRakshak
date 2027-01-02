const STORAGE_KEY = 'gairakshak_reporter_id'
const COOKIE_MAX_AGE_SEC = 365 * 24 * 60 * 60
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function readCookie(name) {
  try {
    const match = document.cookie.split('; ').find(row => row.startsWith(`${name}=`))
    return match ? decodeURIComponent(match.split('=')[1] || '') : ''
  } catch {
    return ''
  }
}

function writeCookie(name, value) {
  try {
    document.cookie = `${name}=${encodeURIComponent(value)}; Max-Age=${COOKIE_MAX_AGE_SEC}; Path=/; SameSite=Lax`
  } catch {
    // Ignore cookie errors in restricted contexts.
  }
}

function generateUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

export function getReporterId() {
  let id = ''
  try {
    id = localStorage.getItem(STORAGE_KEY) || ''
  } catch {
    id = ''
  }
  if (!UUID_RE.test(id)) {
    id = readCookie(STORAGE_KEY)
  }
  if (!UUID_RE.test(id)) {
    id = generateUuid()
  }
  try {
    localStorage.setItem(STORAGE_KEY, id)
  } catch {
    // Ignore storage errors.
  }
  writeCookie(STORAGE_KEY, id)
  return id
}
