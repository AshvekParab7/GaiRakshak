import { useState } from 'react'
import { ChevronLeft, ChevronRight, Navigation, X } from 'lucide-react'
import { ago, isLive } from '../lib.js'

export default function DetailSheet({ group, now, onClose, reload }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [photoIndex, setPhotoIndex] = useState(0)

  const items = group.items
  const safeIndex = Math.min(photoIndex, items.length - 1)
  const activePhoto = items[safeIndex]
  const liveItems = items.filter(r => isLive(r, now))

  async function vote(action) {
    if (!liveItems.length) return
    setBusy(true); setNote('')
    try {
      const results = await Promise.all(liveItems.map(async r => {
        const res = await fetch('/api/vote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.id, action }) })
        return { ok: res.ok, body: await res.json().catch(() => ({})) }
      }))
      const succeeded = results.some(r => r.ok)
      setNote(
        succeeded
          ? (action === 'still_there' ? 'Confirmed. The pin stays for 3 more hours.' : 'Marked as clear. Two votes remove the pin.')
          : (results[0]?.body?.error || 'Vote not saved.')
      )
      await reload()
    } catch { setNote('Vote not saved. Check your connection and try again.') }
    setBusy(false)
  }

  return (
    <aside className="glass absolute inset-x-0 bottom-0 z-[1100] max-h-[75%] overflow-y-auto rounded-t-3xl p-4 md:inset-x-auto md:right-4 md:bottom-6 md:w-96 md:rounded-3xl" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
      <div className="relative">
        <img src={activePhoto.photo_url} alt={`Stray cattle reported near ${group.area}`} className="h-44 w-full rounded-2xl object-cover" />
        <button aria-label="Close" onClick={onClose} className="glass absolute right-2 top-2 rounded-full p-2"><X size={18} /></button>
        {items.length > 1 && (
          <>
            <button
              aria-label="Previous photo"
              onClick={() => setPhotoIndex(i => (i - 1 + items.length) % items.length)}
              className="glass absolute left-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 transition hover:bg-white/20"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              aria-label="Next photo"
              onClick={() => setPhotoIndex(i => (i + 1) % items.length)}
              className="glass absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 transition hover:bg-white/20"
            >
              <ChevronRight size={16} />
            </button>
            <span className="glass absolute bottom-2 left-2 rounded-full px-2.5 py-0.5 text-xs font-medium text-zinc-100">
              {safeIndex + 1} / {items.length}{safeIndex === 0 ? ' · Latest' : ` · ${ago(activePhoto.created_at, now)}`}
            </span>
          </>
        )}
      </div>
      <h2 className="mt-3 text-2xl font-extrabold">{group.area}</h2>
      <p className={`font-bold ${group.riderCount >= 3 ? 'text-herd' : 'text-cow'}`}>
        {group.riderCount} {group.riderCount === 1 ? 'rider' : 'riders'} reported in this area
      </p>
      <p className="text-sm text-zinc-400">Latest report {ago(group.created_at, now)}</p>
      <a href={`https://www.google.com/maps/dir/?api=1&destination=${group.lat},${group.lng}`} target="_blank" rel="noreferrer" className="mt-3 flex items-center gap-2 underline underline-offset-4"><Navigation size={16} />Directions in Google Maps</a>
      {liveItems.length > 0 ? (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button disabled={busy} onClick={() => vote('still_there')} className="rounded-xl bg-cow py-3 font-bold text-ink transition disabled:opacity-50">Still There</button>
          <button disabled={busy} onClick={() => vote('road_clear')} className="rounded-xl border border-white/20 py-3 font-bold transition hover:bg-white/10 disabled:opacity-50">Road Clear</button>
        </div>
      ) : <p className="mt-4 text-sm text-zinc-400">This report has {items[0].status === 'cleared' ? 'been cleared' : 'expired'}.</p>}
      {note && <p role="status" className="mt-3 text-sm">{note}</p>}
    </aside>
  )
}
