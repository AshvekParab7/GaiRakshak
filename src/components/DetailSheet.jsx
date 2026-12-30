import { useState } from 'react'
import { X, Navigation } from 'lucide-react'
import { ago, isLive } from '../lib.js'

export default function DetailSheet({ report: r, now, onClose, reload }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  async function vote(action) {
    setBusy(true); setNote('')
    try {
      const res = await fetch('/api/vote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.id, action }) })
      const body = await res.json()
      setNote(res.ok ? (action === 'still_there' ? 'Confirmed. The pin stays for 3 more hours.' : 'Marked as clear. Two votes remove the pin.') : body.error)
      await reload()
    } catch { setNote('Vote not saved. Check your connection and try again.') }
    setBusy(false)
  }
  return (
    <aside className="glass absolute inset-x-0 bottom-0 z-[1100] max-h-[75%] overflow-y-auto rounded-t-3xl p-4 md:inset-x-auto md:right-4 md:bottom-6 md:w-96 md:rounded-3xl" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
      <div className="relative">
        <img src={r.photo_url} alt={`Cattle reported near ${r.area}`} className="h-44 w-full rounded-2xl object-cover" />
        <button aria-label="Close" onClick={onClose} className="glass absolute right-2 top-2 rounded-full p-2"><X size={18} /></button>
      </div>
      <h2 className="mt-3 text-2xl font-extrabold">{r.area}</h2>
      <p className={`font-bold ${r.count >= 3 ? 'text-herd' : 'text-cow'}`}>{r.count} cattle</p>
      <p className="text-sm text-zinc-400">{ago(r.created_at, now)}. {r.confirmations} confirmation{r.confirmations === 1 ? '' : 's'}.</p>
      <a href={`https://www.google.com/maps/dir/?api=1&destination=${r.lat},${r.lng}`} target="_blank" rel="noreferrer" className="mt-3 flex items-center gap-2 underline underline-offset-4"><Navigation size={16} />Directions in Google Maps</a>
      {isLive(r, now) ? (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button disabled={busy} onClick={() => vote('still_there')} className="rounded-xl bg-cow py-3 font-bold text-ink transition disabled:opacity-50">Still There</button>
          <button disabled={busy} onClick={() => vote('road_clear')} className="rounded-xl border border-white/20 py-3 font-bold transition hover:bg-white/10 disabled:opacity-50">Road Clear</button>
        </div>
      ) : <p className="mt-4 text-sm text-zinc-400">This report has {r.status === 'cleared' ? 'been cleared' : 'expired'}.</p>}
      {note && <p role="status" className="mt-3 text-sm">{note}</p>}
    </aside>
  )
}
