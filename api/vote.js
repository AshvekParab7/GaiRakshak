import { createHash } from 'node:crypto'
import { db, isAdminAuthorized, must } from './_lib.js'

export async function POST(request) {
  try {
    const { id, action } = await request.json().catch(() => ({}))
    if (!/^[0-9a-f-]{36}$/i.test(id || '') || !['still_there', 'road_clear'].includes(action))
      return Response.json({ error: 'Invalid vote' }, { status: 400 })
    if (action === 'road_clear' && !isAdminAuthorized(request))
      return Response.json({ error: 'Forbidden' }, { status: 403 })
    const ip = request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for') || 'unknown'
    const voter = createHash('sha256').update(ip + process.env.SUPABASE_SERVICE_ROLE_KEY).digest('hex')
    const result = must(await db().rpc('vote_report', { p_id: id, p_action: action, p_voter: voter }))
    if (result === 'gone') return Response.json({ error: 'This report has already expired or been cleared.' }, { status: 410 })
    if (result === 'duplicate') return Response.json({ error: 'You have already voted on this report.' }, { status: 429 })
    return Response.json({ ok: true })
  } catch (e) {
    console.error(e)
    return Response.json({ error: 'Vote not saved. Try again.' }, { status: 500 })
  }
}
