import { useMemo, useState, type ReactNode } from 'react'
import { CAT_LABEL, catsFor, projectLeague, type Cat, type League, type Standing } from '../lib/model'
import { Card, Headshot, InjuryTag, Label, Segmented, TeamAvatar, cx, fmt, pct } from './ui'
import { PositionChart } from './PositionChart'

function rankStyle(rank: number, n: number) {
  const t = (rank - 1) / Math.max(1, n - 1) // 0 best → 1 worst
  const hue = 165 - t * 175 // cyan-green → red
  return {
    background: `hsl(${hue} 90% 55% / ${0.08 + (1 - Math.abs(t - 0.5) * 2) * 0.02 + (t < 0.25 || t > 0.75 ? 0.1 : 0)})`,
    color: `hsl(${hue} 95% 72%)`,
    boxShadow: `inset 0 0 0 1px hsl(${hue} 90% 60% / .25)`,
  }
}

type Basis = 'roster' | 'starters'

export function Rankings({ league, standings: full, myTeamId, version }: { league: League; standings: Standing[]; myTeamId: number; version: number }) {
  const [basis, setBasis] = useState<Basis>('roster')
  const [open, setOpen] = useState<number | null>(myTeamId)
  const startersOnly = useMemo(() => projectLeague(league, false), [league, version])
  const standings = basis === 'roster' ? full : startersOnly
  const cats = catsFor(league.mode)
  const n = standings.length
  const me = standings.find((s) => s.team.id === myTeamId)
  const maxWin = Math.max(...standings.map((s) => s.win))
  const strengths = me && league.mode !== 'points' ? [...cats].sort((a, b) => (me.catRanks[a] ?? 0) - (me.catRanks[b] ?? 0)) : []
  const avgPts = standings.reduce((s, x) => s + x.proj.points, 0) / n

  return (
    <div className="space-y-6">
      {me && (
        <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
          <Stat label="Power rank" value={<><span className="text-ink-400">#</span>{me.rank}</>} sub={`of ${n} teams`} hot />
          <Stat label="Projected win rate" value={pct(me.win, 1)} sub="vs. an average opponent · rest of season" />
          {league.mode === 'points' ? (
            <Stat label={league.lock ? 'Locked points / week' : 'Weekly points'} value={fmt(me.proj.points, 1)} sub={`League avg ${fmt(avgPts, 1)}`} />
          ) : (
            <Stat
              label="Category profile"
              value={<span className="text-base sm:text-2xl">{strengths.slice(0, 2).map((c) => CAT_LABEL[c]).join(' · ')}</span>}
              sub={`Weakest: ${strengths.slice(-2).map((c) => CAT_LABEL[c]).join(' · ')}`}
            />
          )}
        </div>
      )}

      <PositionChart league={league} standings={standings} myTeamId={myTeamId} />

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-4 px-4 pt-5 pb-4 sm:px-6">
          <div>
            <Label>Standings</Label>
            <h2 className="mt-1 text-xl font-semibold tracking-tight text-white">Power rankings</h2>
            <p className="mt-1 text-sm text-ink-400">
              {basis === 'roster'
                ? league.mode === 'points' && league.lock
                  ? 'Lock-in scoring: each starter is worth the best game you can lock each week, so high-ceiling players count for more. Bench depth fills weeks a starter sits out.'
                  : 'Best legal lineup over the rest of the season, plus bench depth covering missed games.'
                : 'Starting lineup only. Bench players count for nothing.'}
            </p>
          </div>
          <Segmented value={basis} onChange={setBasis} options={[{ value: 'roster', label: 'Full roster' }, { value: 'starters', label: 'Starters only' }]} />
        </div>

        <div className="hidden items-center gap-4 border-y border-white/5 bg-white/[0.015] px-6 py-2 md:flex">
          <Label className="w-10">Rk</Label>
          <Label className="flex-1">Team</Label>
          {league.mode === 'points' ? <Label className="w-28 text-right">{league.lock ? 'Locked / wk' : 'Pts / wk'}</Label> : (
            <div className="flex gap-1">{cats.map((c) => <Label key={c} className="w-10 text-center">{CAT_LABEL[c]}</Label>)}</div>
          )}
          <Label className="w-48 text-right">Win rate</Label>
        </div>

        <div className="divide-y divide-white/[0.04]">
          {standings.map((s) => {
            const mine = s.team.id === myTeamId
            return (
              <div key={s.team.id}>
                <button
                  onClick={() => setOpen(open === s.team.id ? null : s.team.id)}
                  className={cx('group relative flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-white/[0.03] sm:gap-4 sm:px-6 sm:py-3.5', mine && 'bg-brand/[0.10]')}
                >
                  <div className={cx('w-6 shrink-0 text-base font-semibold tabular-nums sm:w-10 sm:text-lg', s.rank <= 3 ? 'text-white' : 'text-ink-400')}>
                    {String(s.rank).padStart(2, '0')}
                  </div>
                  <TeamAvatar name={s.team.name} src={s.team.avatar} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium text-white">{s.team.name}</span>
                      {mine && <span className="rounded-full bg-gradient-to-r from-brand to-brand2 px-2 py-px text-[10px] font-semibold text-white">YOU</span>}
                    </div>
                    <div className="text-[11px] text-ink-400">{s.team.owner}{s.team.record && ` · ${s.team.record}`}</div>
                  </div>
                  {league.mode === 'points' ? (
                    <div className="hidden w-28 text-right font-semibold tabular-nums text-ink-100 sm:block">{fmt(s.proj.points, 1)}</div>
                  ) : (
                    <div className="hidden gap-1 md:flex">
                      {cats.map((c) => (
                        <div key={c} title={`${CAT_LABEL[c]}: ${c === 'fg' || c === 'ft' ? pct(s.proj.weekly[c], 1) : fmt(s.proj.weekly[c], 1) + '/wk'}`} style={rankStyle(s.catRanks[c as Cat] ?? n, n)} className="w-10 rounded-md py-1 text-center text-xs font-semibold tabular-nums">
                          {s.catRanks[c as Cat]}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="w-24 shrink-0 sm:w-48">
                    <div className={cx('mb-1.5 text-right text-sm font-semibold tabular-nums', mine ? 'text-brand' : 'text-white')}>{pct(s.win, 1)}</div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                      <div className={cx('h-full rounded-full', mine ? 'bar-fill' : 'bar-dim')} style={{ width: `${(s.win / maxWin) * 100}%` }} />
                    </div>
                  </div>
                </button>
                {open === s.team.id && <Lineup league={league} s={s} showBench={basis === 'roster'} />}
              </div>
            )
          })}
        </div>
      </Card>
    </div>
  )
}

function Stat({ label, value, sub, hot }: { label: string; value: ReactNode; sub: string; hot?: boolean }) {
  return (
    <Card className="p-3.5 sm:p-5" hot={hot}>
      <Label className="text-[11px] leading-tight sm:text-[13px]">{label}</Label>
      <div className={cx('mt-1.5 text-[26px] leading-none font-bold tracking-tight sm:mt-2 sm:text-5xl', hot ? 'accent-text' : 'text-white')}>{value}</div>
      <div className="mt-1.5 hidden text-xs text-ink-400 sm:block">{sub}</div>
    </Card>
  )
}

function Lineup({ league, s, showBench }: { league: League; s: Standing; showBench: boolean }) {
  const pts = league.mode === 'points'
  return (
    <div className="border-t border-white/[0.08] bg-transparent px-4 py-4 sm:px-6">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-0.5 md:grid-cols-[repeat(2,minmax(0,1fr))]">
        {s.proj.lineup.map(({ slot, player }, i) => (
          <div key={i} className="flex items-center gap-3 py-1.5">
            <div className="w-11 rounded-md bg-white/[0.04] py-0.5 text-center text-[10px] font-semibold text-ink-300">{slot}</div>
            <Headshot p={player} size={28} />
            <div className="min-w-0 flex-1 truncate text-sm text-ink-100">{player.name} <span className="text-[11px] text-ink-400">{player.nbaTeam}</span></div>
            <InjuryTag s={player.injury} />
            {pts && league.lock && <div className="hidden w-16 text-right text-[11px] tabular-nums text-ink-400 lg:block" title="Average per game">{fmt(player.fpg, 1)} avg</div>}
            <div className="w-20 shrink-0 text-right text-sm tabular-nums text-ink-300 sm:w-24" title={pts && league.lock ? 'Expected locked score this week' : undefined}>{pts ? fmt(league.lock ? player.lockWeek : player.fpg, 1) : fmt(player.metric, 2)}<span className="text-ink-600">{pts ? (league.lock ? ' lock' : ' fp') : ' z'}</span></div>
          </div>
        ))}
      </div>
      {s.proj.bench.length > 0 && (
        <div className={cx('mt-3 border-t border-white/[0.08] pt-3 text-xs', showBench ? 'text-ink-400' : 'text-ink-600 line-through decoration-ink-600/60')}>
          <span className="hud-label mr-2 inline">Bench</span>{s.proj.bench.map((p) => p.name).join(' · ')}
        </div>
      )}
    </div>
  )
}
