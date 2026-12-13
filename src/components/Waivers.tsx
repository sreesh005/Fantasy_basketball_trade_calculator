import { useMemo, useState } from 'react'
import { GROUP_LABEL, waiverTargets, type Group, type League, type Standing } from '../lib/model'
import { Card, Delta, FormTag, Headshot, InjuryTag, Segmented, Trend, fmt } from './ui'

export function Waivers({ league, standings, myTeamId }: { league: League; standings: Standing[]; myTeamId: number }) {
  const [group, setGroup] = useState<Group | 'all'>('all')
  const [order, setOrder] = useState<'fit' | 'hot'>('fit')
  const picks = useMemo(() => waiverTargets(league, standings, myTeamId, group), [league, standings, myTeamId, group])
  const shown = order === 'fit' ? picks : [...picks].sort((a, b) => b.player.form - a.player.form)
  const pts = league.mode === 'points'
  const unit = pts ? (league.lock ? 'locked pts/wk' : 'pts/wk') : 'z/wk'

  return (
    <div className="space-y-5">
      <Card className="flex flex-wrap items-end justify-between gap-4 p-4 sm:p-6">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-white">Waiver wire</h2>
          <p className="mt-1 max-w-xl text-sm text-ink-400">
            The best free agents for <span className="text-ink-100">your</span> roster, ranked by how much weekly output each adds over the player you'd drop. Pickups that crack your starting lineup also show the win-rate gain.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Segmented value={group} onChange={setGroup} options={[{ value: 'all', label: 'All' }, { value: 'guards', label: 'G' }, { value: 'forwards', label: 'F' }, { value: 'centers', label: 'C' }]} />
          <Segmented value={order} onChange={setOrder} options={[{ value: 'fit', label: 'Best fit' }, { value: 'hot', label: 'Hot' }]} />
        </div>
      </Card>

      {shown.length === 0 ? (
        <Card className="p-12 text-center text-ink-400">No free agents found{group !== 'all' ? ` at ${GROUP_LABEL[group].toLowerCase()}` : ''}.</Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="divide-y divide-white/[0.06]">
            {shown.map((w, i) => {
              const p = w.player
              const helps = w.delta > 0.002
              return (
                <div key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-6">
                  <span className="w-5 shrink-0 text-right text-[12px] tabular-nums text-ink-400">{i + 1}</span>
                  <Headshot p={p} size={40} />
                  <div className="min-w-[10rem] flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-[15px] font-semibold text-white">{p.name}</span>
                      <InjuryTag s={p.injury} />
                      <FormTag form={p.form} />
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-ink-400">
                      <span>{p.pos.join('/')} · {p.nbaTeam}</span>
                      <span>
                        {pts ? `${fmt(p.fpg, 1)} fp/g` : `${fmt(p.metric, 2)} z`}
                        {pts && p.recentFpg > 0 && <span className="text-ink-300"> · last 6 games {fmt(p.recentFpg, 1)}</span>}
                      </span>
                      <Trend v={p.valueChange} />
                    </div>
                  </div>
                  <div className="ml-auto flex items-center gap-4 sm:gap-6">
                    <div className="text-right" title={`His expected weekly output minus ${w.drop?.name ?? 'nothing'}'s, counting games he'll actually play`}>
                      <div className="text-[11px] text-ink-400">Upgrade</div>
                      <Delta v={w.upgrade} digits={pts ? 1 : 2} className="text-[15px]" />
                      <span className="text-[10px] text-ink-400"> {unit}</span>
                    </div>
                    <div className="text-right" title="Change in your projected win rate">
                      <div className="text-[11px] text-ink-400">Win rate</div>
                      {helps ? <Delta v={w.delta * 100} suffix=" pts" className="text-[15px]" /> : <span className="text-[13px] text-ink-400">bench</span>}
                    </div>
                    <div className="w-28 text-right">
                      <div className="text-[11px] text-ink-400">Drop</div>
                      <div className="truncate text-[13px] text-ink-100">{w.drop ? w.drop.name : '—'}</div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </Card>
      )}
      <p className="text-center text-[11px] text-ink-600">Free agents are players on an NBA roster who aren't on any team in your league.</p>
    </div>
  )
}
