import { X } from 'lucide-react'

export default function Leaderboard({ reports, onClose, onPick }) {
  const areas = {}
  for (const r of reports) {
    const name = r.area.replace(/^Near /, '')
    areas[name] ||= { name, n: 0, lat: r.lat, lng: r.lng }
    areas[name].n++
  }
  const rows = Object.values(areas).sort((a, b) => b.n - a.n)
  return (
    <section className="glass absolute bottom-0 right-0 top-0 z-[1200] w-72 overflow-y-auto p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-extrabold">Hotspot Leaderboard</h2>
        <button aria-label="Close" onClick={onClose}><X size={20} /></button>
      </div>
      <p className="mb-3 text-sm text-zinc-400">Rider reports in the last 7 days</p>
      {!rows.length && <p className="text-sm">No reports yet this week.</p>}
      <ol>{rows.map((a, i) => (
        <li key={a.name}>
          <button onClick={() => onPick(a)} className="flex w-full items-center gap-3 border-b border-white/10 py-3 text-left transition hover:text-cow">
            <span className="w-5 text-zinc-500">{i + 1}</span>
            <span className="flex-1 font-medium">{a.name}</span>
            <b className="text-cow">{a.n}</b>
          </button>
        </li>
      ))}</ol>
    </section>
  )
}
