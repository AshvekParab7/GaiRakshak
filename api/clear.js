import { db, isAdminAuthorized, must } from './_lib.js'

async function handleClear(request) {
  if (!isAdminAuthorized(request)) {
    return Response.json({ error: 'Forbidden' }, { status: 403 })
  }
  try {
    const urlId = new URL(request.url).searchParams.get('id')
    const body = await request.json().catch(() => ({}))
    const id = body?.id || urlId || ''
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      return Response.json({ error: 'Invalid report id' }, { status: 400 })
    }
    const row = must(
      await db()
        .from('reports')
        .update({ status: 'cleared' })
        .eq('id', id)
        .select('id, status')
        .maybeSingle()
    )
    if (!row) return Response.json({ error: 'Report not found' }, { status: 404 })
    return Response.json({ ok: true, id: row.id, status: row.status })
  } catch (e) {
    console.error(e)
    return Response.json({ error: 'Could not clear report.' }, { status: 500 })
  }
}

export const POST = handleClear
export const PATCH = handleClear
export const DELETE = handleClear
