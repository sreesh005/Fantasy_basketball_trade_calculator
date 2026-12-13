import { useMemo, useState } from 'react'
import { useWorker } from '../lib/compute'
import { myRemainingGames, type Forced, type League, type Standing, type TeamOdds } from '../lib/model'
import { Card, Delta, Label, Segmented, Spinner, TeamAvatar, cx, fmt, pct } from './ui'

const SIMS = 10000

export function Playoffs({ league, standings, myTeamId }: { league: League; standings: Standing[]; myTeamId: number }) {
  const S = league.sched
  const [forced, setForced] = useState<Forced>({})
  // Simulations run in a background worker so the page stays responsive on phones.
  const sim = useWorker<{ baseline: TeamOdds[]; odds: TeamOdds[] }>(league, { kind: 'playoffs', myId: myTeamId, forced, sims: SIMS }, [league, standings, myTeamId, forced])
  const [last, setLast] = useState<typeof sim>(null)
  if (sim && sim !== last) setLast(sim)
  const shown = sim ?? last // keep the previous numbers on screen while a what-if recomputes
  const games = useMemo(() => myRemainingGames(league, standings, myTeamId), [league, standings, myTeamId])

  if (!S || !S.weeks.length) {
    return <Card className="p-12 text-center text-ink-400">No remaining regular-season schedule found for this league, so there is nothing to simulate.</Card>
  }
  if (!shown) return <div className="grid place-items-center py-24"><Spinner label="Simulating the season…" /></div>
  const { baseline, odds } = shown

  const team = (id: number) => standings.find((s) => s.team.id === id)!.team
  const me = odds.find((o) => o.teamId === myTeamId)!
  const me0 = baseline.find((o) => o.teamId === myTeamId)!
  const whatIf = Object.keys(forced).length > 0
  const rec = (id: number) => S.records[id] ?? { w: 0, l: 0, t: 0, pf: 0 }
  const sorted = [...odds].sort((a, b) => b.playoffs - a.playoffs || b.wins - a.wins)
  const games0 = S.weeks.length

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
        <Tile label="Make the playoffs" value={pct(me.playoffs, me.playoffs > 0.995 || me.playoffs < 0.005 ? 0 : 1)} delta={whatIf ? me.playoffs - me0.playoffs : undefined} hot />
        <Tile label={`First-round bye (top ${S.byes})`} value={pct(me.bye, 1)} delta={whatIf ? me.bye - me0.bye : undefined} />
        <Tile label="Win the title" value={pct(me.title, 1)} delta={whatIf ? me.title - me0.title : undefined} />
        <Tile
          label="Projected final record"
          value={`${Math.round(me.wins)}–${Math.round(me.losses)}`}
          sub={`Now ${rec(myTeamId).w}–${rec(myTeamId).l} · ${games0} games left`}
        />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card className="overflow-hidden">
          <div className="px-4 pt-5 pb-3 sm:px-6">
            <h2 className="text-xl font-semibold tracking-tight text-white">Playoff picture</h2>
            <p className="mt-1 text-sm text-ink-400">
              {SIMS.toLocaleString()} simulations of the rest of the season with your league's real schedule. Top {S.playoffTeams} make it; ties go to points for.
              {whatIf && ' Showing your what-if results.'}
            </p>
          </div>
          <div className="grid grid-cols-[1.25rem_minmax(0,1fr)_3.6rem_minmax(4.75rem,0.9fr)_2.75rem] gap-2 px-4 sm:grid-cols-[2rem_minmax(0,1fr)_4.5rem_4.5rem_minmax(7rem,1.2fr)_3.5rem_3.5rem] sm:gap-3 sm:px-6 items-center border-y border-white/[0.08] py-2">
            <Label>#</Label><Label>Team</Label><Label className="hidden text-right sm:block">Now</Label><Label className="text-right">Proj.</Label>
            <Label>Playoffs</Label><Label className="hidden text-right sm:block">Bye</Label><Label className="text-right">Title</Label>
          </div>
          <div>
            {sorted.map((o, i) => {
              const t = team(o.teamId)
              const mine = o.teamId === myTeamId
              const r = rec(o.teamId)
              return (
                <div key={o.teamId}>
                  {i === S.playoffTeams && (
                    <div className="flex items-center gap-3 px-4 py-1 sm:px-6">
                      <div className="h-px flex-1 border-t border-dashed border-white/25" />
                      <span className="text-[11px] text-ink-400">Playoff line</span>
                      <div className="h-px flex-1 border-t border-dashed border-white/25" />
                    </div>
                  )}
                  <div className={cx('grid grid-cols-[1.25rem_minmax(0,1fr)_3.6rem_minmax(4.75rem,0.9fr)_2.75rem] gap-2 px-4 sm:grid-cols-[2rem_minmax(0,1fr)_4.5rem_4.5rem_minmax(7rem,1.2fr)_3.5rem_3.5rem] sm:gap-3 sm:px-6 items-center py-2.5', mine && 'bg-brand/[0.10]')}>
                    <span className="text-sm tabular-nums text-ink-400">{i + 1}</span>
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="hidden sm:block"><TeamAvatar name={t.name} src={t.avatar} size={28} /></span>
                      <span className={cx('truncate text-sm', mine ? 'font-semibold text-white' : 'text-ink-100')}>{t.name}</span>
                      {mine && <span className="rounded-full bg-gradient-to-r from-brand to-brand2 px-2 py-px text-[10px] font-semibold text-white">YOU</span>}
                    </div>
                    <span className="hidden text-right text-sm tabular-nums text-ink-300 sm:block">{r.w}–{r.l}{r.t ? `–${r.t}` : ''}</span>
                    <span className="text-right text-[12.5px] whitespace-nowrap tabular-nums text-ink-100 sm:text-sm">{fmt(o.wins, 1)}–{fmt(o.losses, 1)}</span>
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.08]">
                        <div className={cx('h-full rounded-full', mine ? 'bar-fill' : 'bar-dim')} style={{ width: `${o.playoffs * 100}%` }} />
                      </div>
                      <span className="w-11 text-right text-sm font-semibold tabular-nums text-white">{oddsText(o.playoffs)}</span>
                    </div>
                    <span className="hidden text-right text-sm tabular-nums text-ink-300 sm:block">{oddsText(o.bye)}</span>
                    <span className="text-right text-sm tabular-nums text-ink-300">{oddsText(o.title)}</span>
                  </div>
                </div>
              )
            })}
          </div>
        </Card>

        <div className="space-y-6">
          <SeedChart odds={me} playoffTeams={S.playoffTeams} byes={S.byes} />
          <WhatIf
            games={games}
            team={team}
            forced={forced}
            setForced={setForced}
            mode={league.mode}
          />
        </div>
      </div>
    </div>
  )
}

const oddsText = (p: number) => (p >= 0.995 ? '>99%' : p > 0 && p < 0.005 ? '<1%' : pct(p))

function Tile({ label, value, sub, delta, hot }: { label: string; value: string; sub?: string; delta?: number; hot?: boolean }) {
  return (
    <Card className="p-3.5 sm:p-5" hot={hot}>
      <Label>{label}</Label>
      <div className={cx('mt-1.5 text-3xl font-bold tracking-tight sm:mt-2 sm:text-4xl', hot ? 'accent-text' : 'text-white')}>{value}</div>
      {delta != null ? (
        <div className="mt-1 text-xs text-ink-400"><Delta v={delta * 100} suffix=" pts" /> vs. no what-ifs</div>
      ) : (
        sub && <div className="mt-1 text-xs text-ink-400">{sub}</div>
      )}
    </Card>
  )
}

function SeedChart({ odds, playoffTeams, byes }: { odds: TeamOdds; playoffTeams: number; byes: number }) {
  const bars = [...odds.seeds.slice(0, playoffTeams).map((p, i) => ({ label: `${i + 1}`, p, kind: i < byes ? 'bye' : 'in' })), { label: 'Miss', p: 1 - odds.playoffs, kind: 'out' }]
  const max = Math.max(...bars.map((b) => b.p), 0.01)
  return (
    <Card className="p-4 sm:p-6">
      <h3 className="text-lg font-semibold tracking-tight text-white">Where you'll finish</h3>
      <p className="mt-1 text-sm text-ink-400">Chance of each final seed.</p>
      <div className="mt-5 flex h-40 items-end gap-2">
        {bars.map((b) => (
          <div key={b.label} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5" title={`${b.label === 'Miss' ? 'Miss the playoffs' : `Seed ${b.label}`}: ${pct(b.p, 1)}`}>
            <span className="text-[11px] tabular-nums text-ink-300">{b.p >= 0.005 ? pct(b.p) : ''}</span>
            <div
              className={cx('w-full rounded-t-md', b.kind === 'out' ? 'bar-dim' : 'bar-fill')}
              style={{ height: `${Math.max(2, (b.p / max) * 100)}%`, opacity: b.kind === 'in' ? 0.75 : 1 }}
            />
            <span className="text-[12px] text-ink-400">{b.label}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 text-[11px] text-ink-400">Seeds 1–{byes} get a first-round bye.</div>
    </Card>
  )
}

function WhatIf({ games, team, forced, setForced, mode }: {
  games: ReturnType<typeof myRemainingGames>
  team: (id: number) => { name: string; avatar: string | null }
  forced: Forced
  setForced: (f: Forced) => void
  mode: League['mode']
}) {
  const set = (week: number, v: 'auto' | 'W' | 'L') => {
    const next = { ...forced }
    if (v === 'auto') delete next[week]
    else next[week] = v
    setForced(next)
  }
  return (
    <Card className="p-4 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold tracking-tight text-white">What if?</h3>
          <p className="mt-1 text-sm text-ink-400">Lock in a win or loss for any of your games and the odds update.</p>
        </div>
        {Object.keys(forced).length > 0 && (
          <button onClick={() => setForced({})} className="shrink-0 rounded-full bg-white px-3 py-1 text-[12px] font-semibold text-black">Reset</button>
        )}
      </div>
      <div className="mt-4 space-y-2">
        {games.map((g) => {
          const o = team(g.opp)
          const v = forced[g.week] ?? 'auto'
          return (
            <div key={g.week} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-ink-800 px-3 py-2.5">
              <div className="w-12 shrink-0 text-[12px] text-ink-400">Wk {g.week}</div>
              <TeamAvatar name={o.name} src={o.avatar} size={26} />
              <div className="min-w-[9rem] flex-1">
                <div className="truncate text-sm text-white">vs {o.name}</div>
                <div className="text-[11px] text-ink-400">
                  {g.current ? `Live · ${fmt(g.myPts ?? 0, mode === 'points' ? 1 : 0)}–${fmt(g.oppPts ?? 0, mode === 'points' ? 1 : 0)} · ` : ''}
                  {pct(g.winProb)} to win
                </div>
              </div>
              <div className="ml-auto"><Segmented value={v} onChange={(x) => set(g.week, x)} options={[{ value: 'auto', label: 'Auto' }, { value: 'W', label: 'W' }, { value: 'L', label: 'L' }]} /></div>
            </div>
          )
        })}
      </div>
    </Card>
  )
}
