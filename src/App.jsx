import { useCallback, useEffect, useState } from 'react'
import Header from './components/Header.jsx'
import MapView from './components/MapView.jsx'
import DetailSheet from './components/DetailSheet.jsx'
import Leaderboard from './components/Leaderboard.jsx'
import Report from './pages/Report.jsx'
import { groupReportsByRadius, isLive, supabase } from './lib.js'

const getPath = () => window.location.pathname.replace(/\/+$/, '') || '/'

export default function App() {
  const [route, setRoute] = useState(getPath)
  const [reports, setReports] = useState([])
  const [mode, setMode] = useState('live')
  const [heatmap, setHeatmap] = useState(false)
  const [selected, setSelected] = useState(null)
  const [board, setBoard] = useState(false)
  const [focus, setFocus] = useState(null)
  const [resetKey, setResetKey] = useState(0)
  const [error, setError] = useState(supabase ? '' : 'Map data is not connected. Add the Supabase variables and redeploy.')
  const [now, setNow] = useState(Date.now())

  const navigate = useCallback(to => {
    window.history.pushState({}, '', to)
    setRoute(getPath())
  }, [])

  useEffect(() => {
    const onPop = () => setRoute(getPath())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const load = useCallback(async () => {
    if (!supabase) return
    // Active pins can be older than 7 days if people keep confirming them.
    const since = new Date(Date.now() - 7 * 86400000).toISOString()
    const { data, error } = await supabase.from('reports').select('*')
      .or(`created_at.gte.${since},expires_at.gt.${new Date().toISOString()}`)
      .order('created_at', { ascending: false }).limit(1000)
    if (error) return setError('Could not load reports. Retrying shortly.')
    setError(''); setReports(data); setNow(Date.now())
  }, [])

  useEffect(() => {
    load()
    const timer = setInterval(() => { setNow(Date.now()); load() }, 30000)
    const channel = supabase?.channel('reports')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reports' }, load)
      .subscribe(status => status === 'SUBSCRIBED' && load())
    return () => { clearInterval(timer); if (channel) supabase.removeChannel(channel) }
  }, [load])

  if (route === '/report') {
    const token = new URLSearchParams(window.location.search).get('token') || ''
    return <Report token={token} onDone={() => { load(); navigate('/') }} onBack={() => navigate('/')} />
  }

  const live = reports.filter(r => isLive(r, now))
  const week = reports.filter(r => Date.parse(r.created_at) > now - 7 * 86400000)
  const visibleReports = mode === 'live' ? live : week
  const liveGroups = groupReportsByRadius(live, 250)
  const visibleGroups = mode === 'live' ? liveGroups : groupReportsByRadius(week, 250)
  const current = selected ? visibleGroups.find(g => g.id === selected || g.items.some(r => r.id === selected)) : null

  return (
    <main className="relative h-full overflow-hidden">
      <MapView mode={mode} reports={visibleReports} heatmap={heatmap} onSelect={setSelected} focus={focus} resetKey={resetKey} />
      <Header
        count={liveGroups.length}
        mode={mode}
        setMode={m => { setMode(m); setSelected(null) }}
        openBoard={() => setBoard(b => !b)}
        onReset={() => { setFocus(null); setResetKey(k => k + 1) }}
        heatmap={heatmap}
        onToggleHeatmap={() => setHeatmap(h => !h)}
        onReport={() => navigate('/report')}
      />
      {board && <Leaderboard reports={week} onClose={() => setBoard(false)} onPick={r => { setFocus({ ...r }); setMode('hot'); setSelected(null); setBoard(false) }} />}
      {current && <DetailSheet key={current.id} group={current} now={now} onClose={() => setSelected(null)} reload={load} />}
      {!current && (error || (mode === 'live' && !live.length)) && (
        <p role="status" className="glass absolute bottom-10 left-1/2 z-[1000] w-[90%] max-w-sm -translate-x-1/2 rounded-2xl p-4 text-center">
          {error || 'No cattle reported right now. Spot some? Tap Report above.'}
        </p>
      )}
    </main>
  )
}
