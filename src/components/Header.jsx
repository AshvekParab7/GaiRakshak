import { Camera, Flame, LocateFixed, MessageCircle, Trophy } from 'lucide-react'

export default function Header({ count, mode, setMode, openBoard, onReset, heatmap, onToggleHeatmap, onReport }) {
  return (
    <header className="pointer-events-none absolute inset-x-0 top-0 z-[1000] flex flex-col items-start gap-2 p-3" style={{ paddingTop: 'max(.75rem, env(safe-area-inset-top))' }}>
      <div className="glass pointer-events-auto flex w-full flex-wrap items-center gap-3 rounded-2xl px-4 py-3">
        <div className="mr-auto">
          <h1 className="text-xl font-extrabold leading-tight">GaiRakshak</h1>
          <p className="text-xs text-zinc-400">Goa Cattle Watch</p>
        </div>
        <span className="rounded-full border border-cow/50 px-3 py-1 text-sm font-bold text-cow">{count} live</span>
        <button onClick={openBoard} className="flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-2 text-sm transition hover:bg-white/10"><Trophy size={16} />Hotspot Leaderboard</button>
        <a
          href="https://whatsapp.com/channel/0029Vb9XRuKAjPXUOduvHh2h"
          target="_blank"
          rel="noopener noreferrer"
          title="Join Goa Alerts Channel"
          className="flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-2 text-sm transition hover:bg-white/10"
        >
          <MessageCircle size={16} />
          <span>Join Goa Alerts Channel</span>
        </a>
        <button onClick={onReport} className="flex items-center gap-1.5 rounded-xl bg-cow px-3.5 py-2 text-sm font-bold text-ink transition hover:brightness-110"><Camera size={16} />Report</button>
      </div>
      <div className="flex w-full flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="glass pointer-events-auto flex rounded-full p-1 text-sm">
            {[['live', 'Live Now'], ['hot', '7-Day Hotspots']].map(([k, label]) => (
              <button key={k} aria-pressed={mode === k} onClick={() => setMode(k)} className={`rounded-full px-4 py-1.5 font-medium transition ${mode === k ? 'bg-white text-ink' : 'text-zinc-300'}`}>{label}</button>
            ))}
          </div>
          <button
            type="button"
            aria-pressed={heatmap}
            onClick={onToggleHeatmap}
            className={`glass pointer-events-auto flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
              heatmap
                ? 'border-cow/60 bg-gradient-to-r from-cow/25 to-herd/25 text-cow shadow-[0_0_16px_rgba(255,107,0,0.3)]'
                : 'text-zinc-300 hover:bg-white/10'
            }`}
          >
            <Flame size={15} className={heatmap ? 'text-cow' : 'text-zinc-400'} />
            <span>Heatmap</span>
            <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${heatmap ? 'bg-cow text-ink' : 'bg-white/10 text-zinc-400'}`}>
              {heatmap ? 'ON' : 'OFF'}
            </span>
          </button>
        </div>
        <button onClick={onReset} className="glass pointer-events-auto flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10">
          <LocateFixed size={14} />Reset to Goa
        </button>
      </div>
    </header>
  )
}
