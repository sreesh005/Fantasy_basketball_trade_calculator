import { useDeferredValue, useMemo, useState } from 'react'
import { Landing } from './components/Landing'
import { Rankings } from './components/Rankings'
import { TradeCalc, type TradeDraft } from './components/TradeCalc'
import { Finder } from './components/Finder'
import { Players } from './components/Players'
import { Playoffs } from './components/Playoffs'
import { Waivers } from './components/Waivers'
import { Logo, Segmented, Spinner, TeamAvatar, cx } from './components/ui'
import { loadDemoLeague, loadSleeperLeague, setLogProgress, setMode } from './lib/load'
import { projectLeague, type League, type Mode } from './lib/model'

type Tab = 'rankings' | 'playoffs' | 'trade' | 'finder' | 'waivers' | 'players'
const TABS: { id: Tab; label: string; short: string }[] = [
  { id: 'rankings', label: 'Power Rankings', short: 'Rankings' },
  { id: 'playoffs', label: 'Playoff Odds', short: 'Playoffs' },
  { id: 'trade', label: 'Trade Calculator', short: 'Trade' },
  { id: 'finder', label: 'Trade Finder', short: 'Finder' },
  { id: 'waivers', label: 'Waiver Wire', short: 'Waivers' },
  { id: 'players', label: 'Player Values', short: 'Players' },
]

export default function App() {
  const [league, setLeague] = useState<League | null>(null)
  const [myTeamId, setMyTeamId] = useState(0)
  const [loading, setLoading] = useState('')
  const [error, setError] = useState('')
  const [tab, setTab] = useState<Tab>('rankings')
  // The tab bar highlights instantly; page content follows as a deferred render.
  const view = useDeferredValue(tab)
  const [version, setVersion] = useState(0)
  const [draft, setDraft] = useState<TradeDraft>({ theirId: null, give: [], get: [] })

  const standings = useMemo(() => (league ? projectLeague(league) : []), [league, version])

  async function run(label: string, f: () => Promise<{ league: League; myTeamId: number }>) {
    setLoading(label); setError('')
    setLogProgress((d, t) => setLoading(`Loading game logs · ${d}/${t}`))
    try {
      const r = await f()
      setLeague(r.league); setMyTeamId(r.myTeamId); setTab('rankings'); setDraft({ theirId: null, give: [], get: [] })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading('')
    }
  }

  if (loading) return <div className="grid h-full place-items-center"><Spinner label={loading} /></div>
  if (!league)
    return (
      <>
        {error && <div className="fixed inset-x-0 top-4 z-10 mx-auto w-fit rounded-lg bg-bad/15 px-4 py-2 text-sm text-bad">{error}</div>}
        <Landing
          onPick={(l, u) => run(`Syncing ${l.name}…`, () => loadSleeperLeague(l, u.user_id))}
          onDemo={(season) => run('Building demo league…', () => loadDemoLeague(season))}
        />
      </>
    )

  const changeMode = (m: Mode) => { setMode(league, m); setVersion((v) => v + 1) }
  // Switch tabs immediately; heavy tab content renders as a low-priority update.
  const go = (t: Tab) => { setTab(t); window.scrollTo({ top: 0 }) }
  const changeLock = (lock: boolean) => { setMode(league, league.mode, lock); setVersion((v) => v + 1) }
  const myTeam = league.teams.find((t) => t.id === myTeamId)

  return (
    <div className="min-h-full">
      <header className="material sticky top-0 z-20 border-b border-white/[0.08]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3 sm:px-6 sm:py-3.5">
          <button onClick={() => setLeague(null)} className="flex shrink-0 items-center gap-2.5" aria-label="Back to start">
            <Logo size={26} />
            <span className="hidden text-[17px] font-semibold tracking-tight text-white sm:inline">HoopsLab</span>
          </button>
          <div className="hidden h-5 w-px bg-white/15 sm:block" />
          <div className="min-w-0 flex-1 sm:flex-none">
            <div className="truncate text-sm font-semibold text-white">{league.name}</div>
            <div className="truncate text-[11.5px] font-medium text-ink-300 tabular-nums">
              {league.teams.length} teams · {league.dynasty ? 'Dynasty' : 'Redraft'} · {league.season}-{String(Number(league.season) + 1).slice(2)} · {Math.round(league.weeksLeft)} wks left
            </div>
          </div>
          {/* Controls: one swipeable row on phones, right-aligned on desktop. */}
          <div className="-mx-4 flex w-[calc(100%+2rem)] items-center gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] sm:mx-0 sm:ml-auto sm:w-auto sm:flex-wrap sm:gap-3 sm:overflow-visible sm:px-0 sm:pb-0 [&::-webkit-scrollbar]:hidden">
            <div className="flex shrink-0 items-center gap-2">
              {myTeam && <TeamAvatar name={myTeam.name} src={myTeam.avatar} size={28} />}
              <select value={myTeamId} onChange={(e) => { setMyTeamId(Number(e.target.value)); setDraft({ theirId: null, give: [], get: [] }) }} className="max-w-[9.5rem] truncate rounded-[10px] bg-ink-800 px-3 py-1.5 text-[14px] text-white outline-none focus:ring-2 focus:ring-brand/70 sm:max-w-none">
                {league.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
            {league.mode === 'points' && (
              <div className="shrink-0" title={`Lock-in: each player's week is the one game you lock, so ceiling matters. Detected from league settings: ${league.detectedLock ? 'lock-in' : 'totals'}`}>
                <Segmented value={league.lock ? 'lock' : 'total'} onChange={(v) => changeLock(v === 'lock')} options={[{ value: 'lock', label: 'Lock-in' }, { value: 'total', label: 'Totals' }]} />
              </div>
            )}
            <div className="shrink-0" title={`Detected from league settings: ${league.detectedMode}`}>
              <Segmented value={league.mode} onChange={changeMode} options={[{ value: 'points', label: 'Points' }, { value: 'cat9', label: '9-Cat' }, { value: 'cat8', label: '8-Cat' }]} />
            </div>
          </div>
        </div>
        <nav className="mx-auto hidden max-w-7xl justify-center px-6 pb-3 sm:flex">
          <div className="inline-flex pill-track rounded-full p-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => go(t.id)}
                className={cx('rounded-full px-4 py-1 text-[13px] font-medium whitespace-nowrap transition-all', tab === t.id ? 'bg-white text-black shadow-[0_4px_14px_rgba(0,0,0,0.25)]' : 'text-ink-100/90 hover:text-white')}
              >
                {t.label}
              </button>
            ))}
          </div>
        </nav>
      </header>

      {/* Phone tab bar, iOS style. */}
      <nav className="material fixed inset-x-0 bottom-0 z-50 border-t border-white/[0.08] pb-[max(env(safe-area-inset-bottom),12px)] sm:hidden">
        <div className="grid" style={{ gridTemplateColumns: `repeat(${TABS.length}, minmax(0, 1fr))` }}>
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-current={tab === t.id ? 'page' : undefined}
              onClick={() => go(t.id)}
              className={cx('flex min-h-14 select-none flex-col items-center justify-center gap-1 pt-2 pb-1 text-[10px] font-medium', tab === t.id ? 'text-white' : 'text-ink-400')}
            >
              <span className={cx('grid h-7 w-12 place-items-center rounded-full transition-colors', tab === t.id && 'bg-white text-black')}>
                <TabIcon id={t.id} />
              </span>
              {t.short}
            </button>
          ))}
        </div>
      </nav>

      <main className="mx-auto max-w-7xl px-4 pt-5 pb-28 sm:px-6 sm:py-8">
        {view === 'rankings' && <Rankings league={league} standings={standings} myTeamId={myTeamId} version={version} />}
        {view === 'trade' && <TradeCalc league={league} standings={standings} myTeamId={myTeamId} draft={draft} setDraft={setDraft} />}
        {view === 'finder' && (
          <Finder league={league} standings={standings} myTeamId={myTeamId} onOpen={(t) => { setDraft({ give: t.give, get: t.get, dest: Object.fromEntries(t.give.map((id) => [id, t.theirId])) }); setTab('trade') }} />
        )}
        {view === 'players' && <Players league={league} standings={standings} myTeamId={myTeamId} />}
        {view === 'playoffs' && <Playoffs league={league} standings={standings} myTeamId={myTeamId} />}
        {view === 'waivers' && <Waivers league={league} standings={standings} myTeamId={myTeamId} />}
        <footer className="mt-14 text-center text-[10.5px] leading-relaxed text-ink-600">
          Data from Sleeper's public API. Projections blend this season's stats with Sleeper projections. Not affiliated with Sleeper or the NBA.
        </footer>
      </main>
    </div>
  )
}


function TabIcon({ id }: { id: Tab }) {
  const p = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  switch (id) {
    case 'rankings': return <svg {...p}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>
    case 'playoffs': return <svg {...p}><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4ZM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4" /></svg>
    case 'trade': return <svg {...p}><path d="M7 7h13l-4-4M17 17H4l4 4" /></svg>
    case 'finder': return <svg {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
    case 'waivers': return <svg {...p}><path d="M12 5v14M5 12h14" /><circle cx="12" cy="12" r="9" /></svg>
    case 'players': return <svg {...p}><circle cx="9" cy="8" r="3.5" /><path d="M3 20a6 6 0 0 1 12 0M16 4.5a3.5 3.5 0 0 1 0 7M21 20a6 6 0 0 0-3.5-5.5" /></svg>
  }
}
