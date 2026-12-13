import { useEffect, useState } from 'react'
import { findTrades, findTradesFor, type FoundTrade, type League, type Standing } from '../lib/model'
import { PlayerSearch } from './TradeCalc'
import { Card, Delta, Headshot, InjuryTag, Label, Segmented, Spinner, TeamAvatar } from './ui'

// myMin: least value you'll accept back (you never overpay much).
// theirMin: least value they get back relative to what they give.
const FAIRNESS = {
  strict: { myMin: 0.95, theirMin: 0.95 },
  bold: { myMin: 0.9, theirMin: 0.78 },
}

export function Finder({ league, standings, myTeamId, onOpen }: {
  league: League; standings: Standing[]; myTeamId: number; onOpen: (t: FoundTrade) => void
}) {
  const [fair, setFair] = useState<keyof typeof FAIRNESS>('strict')
  const [target, setTarget] = useState<string>('all')
  const [player, setPlayer] = useState<string | null>(null) // a specific player to trade for
  const [res, setRes] = useState<FoundTrade[] | null>(null)
  const lock = league.mode === 'points' && league.lock
  const [sort, setSort] = useState<'win' | 'ceiling'>('win')
  const shown = !res ? null : sort === 'win' || !lock ? res : [...res].sort((a, b) => b.ceilDelta + 40 * b.hiddenEdge - (a.ceilDelta + 40 * a.hiddenEdge))

  useEffect(() => {
    setRes(null)
    const h = setTimeout(() => {
      setRes(
        player
          ? findTradesFor(league, standings, myTeamId, player, FAIRNESS[fair])
          : findTrades(league, standings, myTeamId, { ...FAIRNESS[fair], targetId: target === 'all' ? undefined : Number(target) }),
      )
    }, 30)
    return () => clearTimeout(h)
  }, [league, standings, myTeamId, fair, target, player])
  const targetP = player ? league.players[player] : null

  const teamOf = (id: number) => standings.find((s) => s.team.id === id)!.team
  const others = standings.filter((s) => s.team.id !== myTeamId)

  return (
    <div className="space-y-5">
      <Card className="flex flex-wrap items-end justify-between gap-4 p-4 sm:p-6">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-white">Trade finder</h2>
          <p className="mt-1 max-w-xl text-sm text-ink-400">
            Trades that raise your win rate without you overpaying, and close enough to fair that the other manager might say yes.
            {lock && ' Lock-in: other managers price players by averages, so the finder hunts for high-ceiling players they undervalue.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {!player && (
            <select value={target} onChange={(e) => setTarget(e.target.value)} className="rounded-[10px] bg-ink-800 px-3 py-2 text-[14px] text-white outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-brand/70">
              <option value="all">All teams</option>
              {others.map((o) => <option key={o.team.id} value={o.team.id}>{o.team.name}</option>)}
            </select>
          )}
          {lock && <Segmented value={sort} onChange={setSort} options={[{ value: 'win', label: 'Win rate' }, { value: 'ceiling', label: 'Ceiling' }]} />}
          <Segmented value={fair} onChange={setFair} options={[{ value: 'strict', label: 'Fair' }, { value: 'bold', label: 'Bold' }]} />
        </div>
        <div className="w-full border-t border-white/[0.08] pt-4">
          <Label className="mb-2">Target a player</Label>
          {targetP ? (
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-3 rounded-full bg-ink-800 py-1.5 pr-2 pl-1.5">
                <Headshot p={targetP} size={34} />
                <div>
                  <div className="flex items-center gap-2 font-medium text-white">{targetP.name} <InjuryTag s={targetP.injury} /></div>
                  <div className="text-[11px] text-ink-400">{targetP.nbaTeam} · {targetP.owner != null ? teamOf(targetP.owner).name : ''} · value {targetP.tradeValue.toLocaleString()}</div>
                </div>
                <button onClick={() => setPlayer(null)} title="Stop targeting" className="ml-2 grid h-6 w-6 place-items-center rounded-full bg-white/10 text-xs text-ink-100 hover:bg-bad/80">✕</button>
              </div>
              <span className="text-sm text-ink-400">Packages from your roster that land him, best for you first.</span>
            </div>
          ) : (
            <div className="max-w-md">
              <PlayerSearch
                league={league}
                candidates={others.flatMap((o) => o.team.playerIds)}
                exclude={[]}
                ownerName={(p) => (p.owner != null ? teamOf(p.owner).name : '')}
                placeholder="e.g. Jokić: see what it would take to get him"
                onPick={(p) => setPlayer(p.id)}
              />
            </div>
          )}
        </div>
      </Card>

      {!shown ? (
        <div className="grid place-items-center py-20"><Spinner label="Simulating trades" /></div>
      ) : shown.length === 0 ? (
        <Card className="p-12 text-center text-ink-400">
          {player ? 'No package on your roster is worth enough for their manager to accept. Try "Bold".' : 'No trades found that help you at fair value. Try "Bold" or a specific team.'}
        </Card>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[repeat(2,minmax(0,1fr))]">
          {shown.map((t, i) => {
            const opp = teamOf(t.theirId)
            const winwin = t.theirDelta > 0
            const valEdge = (t.getValue - t.giveValue) / Math.max(t.getValue, t.giveValue)
            return (
              <Card key={i} className="group p-4 sm:p-5">
                <div className="mb-4 flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm text-ink-300">
                    <TeamAvatar name={opp.name} src={opp.avatar} size={24} /> <span className="text-[11px] text-ink-400">with</span> <span className="font-medium text-white">{opp.name}</span>
                  </div>
                  <div className="flex gap-2">
                    {lock && t.hiddenEdge > 0.08 && (
                      <span title="You gain ceiling-adjusted value the other manager's average-based view doesn't see" className="rounded-full bg-violet/15 px-2.5 py-0.5 text-[11px] font-semibold text-violet">CEILING BUY</span>
                    )}
                    {winwin && <span className="rounded-full bg-good/15 px-2.5 py-0.5 text-[11px] font-semibold text-good">WIN-WIN</span>}
                  </div>
                </div>
                <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[1fr_auto_1fr]">
                  <Side label="You send" ids={t.give} league={league} total={t.giveValue} lock={lock} />
                  <div className="grid h-full place-items-center sm:pt-5">
                    <div className="grid h-8 w-8 place-items-center rounded-full bg-ink-800 text-ink-300">⇄</div>
                  </div>
                  <Side label="You get" ids={t.get} league={league} total={t.getValue} lock={lock} />
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-4">
                  <div className="flex flex-wrap gap-x-5 gap-y-2 sm:gap-6">
                    <div><Label>Your win rate</Label><Delta v={t.myDelta * 100} suffix=" pts" className="text-lg" /></div>
                    <div><Label>Theirs</Label><Delta v={t.theirDelta * 100} suffix=" pts" className="text-lg" /></div>
                    <div><Label>Value edge</Label><Delta v={valEdge * 100} digits={0} suffix="%" className="text-lg" /></div>
                    {lock && <div title="Change in your starting lineup's summed ceiling (top-10% games)"><Label>Ceiling</Label><Delta v={t.ceilDelta} className="text-lg" /></div>}
                  </div>
                  <button onClick={() => onOpen(t)} className="w-full sm:w-auto rounded-full bg-white px-4 py-1.5 text-[13px] font-semibold text-black shadow-[0_4px_14px_rgba(0,0,0,0.25)] transition-colors hover:bg-white/90">
                    Analyze →
                  </button>
                </div>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}

function Side({ label, ids, league, total, lock }: { label: string; ids: string[]; league: League; total: number; lock: boolean }) {
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <Label>{label}</Label>
        <span className="text-[11px] text-ink-300">{Math.round(total).toLocaleString()}</span>
      </div>
      <div className="space-y-2">
        {ids.map((id) => {
          const p = league.players[id]
          return (
            <div key={id} className="flex items-center gap-2.5">
              <Headshot p={p} size={34} />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 truncate text-sm font-medium text-white">{p.name} <InjuryTag s={p.injury} /></div>
                <div className="text-[11px] text-ink-400">
                  {p.nbaTeam} · #{p.marketRank} · {p.tradeValue.toLocaleString()}
                  {lock && <span className="text-violet"> · ceil {p.ceiling.toFixed(0)}</span>}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
