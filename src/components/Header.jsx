import { LocateFixed, MessageCircle, Trophy } from 'lucide-react'

export default function Header({ count, mode, setMode, openBoard, onReset }) {
  return (
    <header className="pointer-events-none absolute inset-x-0 top-0 z-[1000] flex flex-col items-start gap-2 p-3" style={{ paddingTop: 'max(.75rem, env(safe-area-inset-top))' }}>
      <div className="glass pointer-events-auto flex w-full flex-wrap items-center gap-3 rounded-2xl px-4 py-3">
        <div className="mr-auto">
          <h1 className="text-xl font-extrabold leading-tight">GaiRakshak</h1>
          <p className="text-xs text-zinc-400">Goa Cattle Watch</p>
        </div>
        <span className="rounded-full border border-cow/50 px-3 py-1 text-sm font-bold text-cow">{count} live</span>
        <button onClick={openBoard} className="flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-2 text-sm transition hover:bg-white/10"><Trophy size={16} />Hotspot Leaderboard</button>
        <a href={`https://wa.me/${import.meta.env.VITE_BOT_PHONE || ''}?text=cow`} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 rounded-xl bg-cow px-3 py-2 text-sm font-bold text-ink transition hover:brightness-110"><MessageCircle size={16} />Report on WhatsApp</a>
      </div>
      <div className="flex w-full flex-wrap items-center justify-between gap-2">
        <div className="glass pointer-events-auto flex rounded-full p-1 text-sm">
          {[['live', 'Live Now'], ['hot', '7-Day Hotspots']].map(([k, label]) => (
            <button key={k} aria-pressed={mode === k} onClick={() => setMode(k)} className={`rounded-full px-4 py-1.5 font-medium transition ${mode === k ? 'bg-white text-ink' : 'text-zinc-300'}`}>{label}</button>
          ))}
        </div>
        <button onClick={onReset} className="glass pointer-events-auto flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10">
          <LocateFixed size={14} />Reset to Goa
        </button>
      </div>
    </header>
  )
}
