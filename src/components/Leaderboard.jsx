import { X } from 'lucide-react'

export default function Leaderboard({ reports, onClose, onPick }) {
  const villages = {}
  for (const r of reports) {
    const name = r.villageName || r.area.replace(/^Near /, '')
    villages[name] ||= { name, subDist: r.subDist || '', n: 0, lat: r.lat, lng: r.lng }
    villages[name].n++
    if (!villages[name].subDist && r.subDist) villages[name].subDist = r.subDist
  }
  const rows = Object.values(villages).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))
  return (
    <section className="glass absolute bottom-0 right-0 top-0 z-[1200] w-72 overflow-y-auto p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-extrabold">Hotspot Leaderboard</h2>
        <button aria-label="Close" onClick={onClose}><X size={20} /></button>
      </div>
      <p className="mb-3 text-sm text-zinc-400">Rider reports in the last 7 days</p>
      {!rows.length && <p className="text-sm">No reports yet this week.</p>}
      <ol>{rows.map((v, i) => (
        <li key={v.name}>
          <button onClick={() => onPick(v)} className="flex w-full items-center gap-3 border-b border-white/10 py-3 text-left transition hover:text-cow">
            <span className="w-5 text-zinc-500">{i + 1}</span>
            <span className="flex-1">
              <span className="block font-medium leading-tight">{v.name}</span>
              {v.subDist && <span className="block text-xs text-zinc-400">{v.subDist}</span>}
            </span>
            <b className="text-cow">{v.n}</b>
          </button>
        </li>
      ))}</ol>
    </section>
  )
}
