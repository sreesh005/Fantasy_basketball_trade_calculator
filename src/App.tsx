import { useMemo, useState } from 'react'
import { Landing } from './components/Landing'
import { Rankings } from './components/Rankings'
import { TradeCalc, type TradeDraft } from './components/TradeCalc'
import { Finder } from './components/Finder'
import { Players } from './components/Players'
import { Playoffs } from './components/Playoffs'
import { Logo, Segmented, Spinner, TeamAvatar, cx } from './components/ui'
import { loadDemoLeague, loadSleeperLeague, setLogProgress, setMode } from './lib/load'
import { projectLeague, type League, type Mode } from './lib/model'

type Tab = 'rankings' | 'playoffs' | 'trade' | 'finder' | 'players'
const TABS: { id: Tab; label: string }[] = [
  { id: 'rankings', label: 'Power Rankings' },
  { id: 'playoffs', label: 'Playoff Odds' },
  { id: 'trade', label: 'Trade Calculator' },
  { id: 'finder', label: 'Trade Finder' },
  { id: 'players', label: 'Player Values' },
]

export default function App() {
  const [league, setLeague] = useState<League | null>(null)
  const [myTeamId, setMyTeamId] = useState(0)
  const [loading, setLoading] = useState('')
  const [error, setError] = useState('')
  const [tab, setTab] = useState<Tab>('rankings')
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
  const changeLock = (lock: boolean) => { setMode(league, league.mode, lock); setVersion((v) => v + 1) }
  const myTeam = league.teams.find((t) => t.id === myTeamId)

  return (
    <div className="min-h-full">
      <header className="material sticky top-0 z-20 border-b border-white/[0.08]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-4 px-6 py-3.5">
          <button onClick={() => setLeague(null)} className="flex items-center gap-2.5">
            <Logo size={26} />
            <span className="text-[17px] font-semibold tracking-tight text-white">HoopsLab</span>
          </button>
          <div className="h-5 w-px bg-white/15" />
          <div className="min-w-0">
            <div className="flex items-center gap-2 truncate text-sm font-medium text-white">
              {league.name}
            </div>
            <div className="text-[10.5px] text-ink-400">
              {league.teams.length} teams · {league.dynasty ? 'Dynasty' : 'Redraft'} · {league.season}-{String(Number(league.season) + 1).slice(2)} · {Math.round(league.weeksLeft)} wks left
            </div>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              {myTeam && <TeamAvatar name={myTeam.name} src={myTeam.avatar} size={28} />}
              <select value={myTeamId} onChange={(e) => { setMyTeamId(Number(e.target.value)); setDraft({ theirId: null, give: [], get: [] }) }} className="rounded-[10px] bg-ink-800 px-3 py-1.5 text-[14px] text-white outline-none focus:ring-2 focus:ring-brand/70">
                {league.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
            {league.mode === 'points' && (
              <div title={`Lock-in: each player's week is the one game you lock, so ceiling matters. Detected from league settings: ${league.detectedLock ? 'lock-in' : 'totals'}`}>
                <Segmented value={league.lock ? 'lock' : 'total'} onChange={(v) => changeLock(v === 'lock')} options={[{ value: 'lock', label: 'Lock-in' }, { value: 'total', label: 'Totals' }]} />
              </div>
            )}
            <div title={`Detected from league settings: ${league.detectedMode}`}>
              <Segmented value={league.mode} onChange={changeMode} options={[{ value: 'points', label: 'Points' }, { value: 'cat9', label: '9-Cat' }, { value: 'cat8', label: '8-Cat' }]} />
            </div>
          </div>
        </div>
        <nav className="mx-auto flex max-w-7xl justify-center overflow-x-auto px-6 pb-3">
          <div className="inline-flex pill-track rounded-full p-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={cx('rounded-full px-4 py-1 text-[13px] font-medium whitespace-nowrap transition-all', tab === t.id ? 'bg-white text-black shadow-[0_4px_14px_rgba(0,0,0,0.25)]' : 'text-ink-100/90 hover:text-white')}
              >
                {t.label}
              </button>
            ))}
          </div>
        </nav>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-8">
        {tab === 'rankings' && <Rankings league={league} standings={standings} myTeamId={myTeamId} version={version} />}
        {tab === 'trade' && <TradeCalc league={league} standings={standings} myTeamId={myTeamId} draft={draft} setDraft={setDraft} />}
        {tab === 'finder' && (
          <Finder league={league} standings={standings} myTeamId={myTeamId} onOpen={(t) => { setDraft({ give: t.give, get: t.get, dest: Object.fromEntries(t.give.map((id) => [id, t.theirId])) }); setTab('trade') }} />
        )}
        {tab === 'players' && <Players league={league} standings={standings} myTeamId={myTeamId} />}
        {tab === 'playoffs' && <Playoffs league={league} standings={standings} myTeamId={myTeamId} />}
        <footer className="mt-14 text-center text-[10.5px] text-ink-600">
          Data from Sleeper's public API. Projections blend this season's stats with Sleeper projections. Not affiliated with Sleeper or the NBA.
        </footer>
      </main>
    </div>
  )
}

