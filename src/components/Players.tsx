import { useMemo, useState } from 'react'
import type { League, Standing } from '../lib/model'
import { Card, FormTag, Headshot, InjuryTag, Label, Segmented, Trend, ValueBar, cx, fmt } from './ui'

export function Players({ league, standings, myTeamId }: { league: League; standings: Standing[]; myTeamId: number }) {
  const [q, setQ] = useState('')
  const [who, setWho] = useState<'all' | 'mine' | 'fa'>('all')
  const [order, setOrder] = useState<'value' | 'up' | 'down'>('value')
  const teamName = useMemo(() => new Map(standings.map((s) => [s.team.id, s.team.name])), [standings])
  const pts = league.mode === 'points'

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase()
    return Object.values(league.players)
      .filter((p) => p.pos.length && (p.gp > 0 || p.tradeValue > 0 || p.owner != null))
      .filter((p) => (who === 'mine' ? p.owner === myTeamId : who === 'fa' ? p.owner == null : true))
      .filter((p) => !s || p.name.toLowerCase().includes(s) || p.nbaTeam.toLowerCase() === s)
      .filter((p) => order === 'value' || p.tradeValue >= 150) // risers/fallers: skip deep bench noise
      .sort((a, b) => order === 'up' ? b.valueChange - a.valueChange : order === 'down' ? a.valueChange - b.valueChange : b.tradeValue - a.tradeValue || b.metric - a.metric)
      .slice(0, 200)
  }, [league, q, who, order, myTeamId])

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-5 sm:px-6">
        <div>
          <Label>Players</Label>
          <h2 className="mt-1 text-xl font-semibold tracking-tight text-white">Player values</h2>
          <p className="text-sm text-ink-400">Rest-of-season value above the best waiver options in your league. Values move weekly with recent form.</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search players or team…" className="w-full rounded-[10px] sm:w-60 bg-ink-800 px-3 py-2 text-[14px] text-white outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-brand/70" />
          <Segmented value={who} onChange={setWho} options={[{ value: 'all', label: 'All' }, { value: 'mine', label: 'My team' }, { value: 'fa', label: 'Free agents' }]} />
          <Segmented value={order} onChange={setOrder} options={[{ value: 'value', label: 'Value' }, { value: 'up', label: 'Rising' }, { value: 'down', label: 'Falling' }]} />
        </div>
      </div>
      {/* Phones: compact list with the value up front. */}
      <div className="divide-y divide-white/[0.06] sm:hidden">
        {rows.map((p, i) => (
          <div key={p.id} className={cx('flex items-center gap-3 px-4 py-2.5', p.owner === myTeamId && 'bg-brand/[0.08]')}>
            <span className="w-6 shrink-0 text-right text-[12px] tabular-nums text-ink-400">{i + 1}</span>
            <Headshot p={p} size={34} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[14px] font-semibold text-white">{p.name}</span>
                <InjuryTag s={p.injury} />
                <FormTag form={p.form} />
              </div>
              <div className="truncate text-[11px] text-ink-400">
                {p.pos.join('/')} · {p.owner != null ? teamName.get(p.owner) : <span className="text-good">Free agent</span>} · {fmt(pts ? p.fpg : p.metric, pts ? 1 : 2)} {pts ? 'fp/g' : 'z'}
              </div>
            </div>
            <div className="w-16 shrink-0">
              <div className="text-right text-[14px] font-semibold tabular-nums text-white">{p.tradeValue.toLocaleString()}</div>
              <ValueBar value={p.tradeValue} className="mt-1" />
              <div className="mt-0.5 text-right"><Trend v={p.valueChange} /></div>
            </div>
          </div>
        ))}
      </div>
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="text-left text-[10px] text-ink-400">
            <tr className="border-b border-white/[0.08]">
              <th className="px-5 py-2.5 font-medium">#</th>
              <th className="py-2.5 font-medium">Player</th>
              <th className="py-2.5 font-medium">Owner</th>
              <th className="py-2.5 text-right font-medium">GP</th>
              <th className="py-2.5 text-right font-medium">MIN</th>
              <th className="py-2.5 text-right font-medium">PTS</th>
              <th className="py-2.5 text-right font-medium">REB</th>
              <th className="py-2.5 text-right font-medium">AST</th>
              <th className="py-2.5 text-right font-medium">STL</th>
              <th className="py-2.5 text-right font-medium">BLK</th>
              <th className="py-2.5 text-right font-medium">{pts ? 'FP/G' : 'Z'}</th>
              {pts && <th className="py-2.5 text-right font-medium" title="Game-to-game spread of fantasy points">± SD</th>}
              {pts && <th className="py-2.5 text-right font-medium" title="Roughly a top-10% game">Ceiling</th>}
              {pts && league.lock && <th className="py-2.5 text-right font-medium" title="Expected locked score per week">Lock / wk</th>}
              <th className="py-2.5 text-right font-medium" title="Projected games played rest of season">Games left</th>
              <th className="py-2.5 text-right font-medium" title="Change in value over the last 7 days">7 days</th>
              <th className="w-40 px-5 py-2.5 text-right font-medium">Value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.04]">
            {rows.map((p, i) => (
              <tr key={p.id} className={cx('hover:bg-white/[0.03]', p.owner === myTeamId && 'bg-brand/[0.05]')}>
                <td className="px-5 py-2 text-ink-400 tabular-nums">{i + 1}</td>
                <td className="py-2">
                  <div className="flex items-center gap-3">
                    <Headshot p={p} size={30} />
                    <div>
                      <div className="flex items-center gap-2 font-medium text-white">{p.name} <InjuryTag s={p.injury} /> <FormTag form={p.form} /></div>
                      <div className="text-xs text-ink-400">{p.pos.join('/')} · {p.nbaTeam}{p.age ? ` · ${p.age}y` : ''}</div>
                    </div>
                  </div>
                </td>
                <td className="max-w-40 truncate py-2 text-ink-300">{p.owner != null ? teamName.get(p.owner) : <span className="text-good">Free agent</span>}</td>
                <Num v={p.gp} d={0} />
                <Num v={p.min} />
                <Num v={p.pg.pts ?? 0} />
                <Num v={p.pg.reb ?? 0} />
                <Num v={p.pg.ast ?? 0} />
                <Num v={p.pg.stl ?? 0} />
                <Num v={p.pg.blk ?? 0} />
                <td className="py-2 text-right font-semibold tabular-nums text-ink-100">{fmt(pts ? p.fpg : p.metric, pts ? 1 : 2)}</td>
                {pts && <Num v={p.fpSd} />}
                {pts && <td className="py-2 text-right tabular-nums text-violet">{fmt(p.ceiling, 1)}</td>}
                {pts && league.lock && <td className="py-2 text-right font-semibold tabular-nums text-brand">{fmt(p.lockWeek, 1)}</td>}
                <Num v={p.expGames} d={0} />
                <td className="py-2 text-right"><Trend v={p.valueChange} /></td>
                <td className="px-5 py-2">
                  <div className="text-right font-semibold tabular-nums text-white">{p.tradeValue.toLocaleString()}</div>
                  <ValueBar value={p.tradeValue} className="mt-1" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

const Num = ({ v, d = 1 }: { v: number; d?: number }) => <td className="py-2 text-right tabular-nums text-ink-300">{fmt(v, d)}</td>
