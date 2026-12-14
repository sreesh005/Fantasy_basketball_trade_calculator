// Background thread for the heavy simulations, so taps and scrolling never freeze on phones.
import { findTrades, findTradesAway, findTradesFor, projectLeague, simulateSeason, type Forced, type League } from './model'

export type Job =
  | { kind: 'playoffs'; myId: number; forced: Forced; sims: number }
  | { kind: 'finder'; myId: number; theirMin: number; myMin: number; targetId?: number; playerId?: string | null; awayId?: string | null }

self.onmessage = (e: MessageEvent<{ id: number; league: League; job: Job }>) => {
  const { id, league, job } = e.data
  const standings = projectLeague(league)
  let result: unknown
  if (job.kind === 'playoffs') {
    const baseline = simulateSeason(league, standings, job.myId, {}, job.sims)
    const odds = Object.keys(job.forced).length ? simulateSeason(league, standings, job.myId, job.forced, job.sims) : baseline
    result = { baseline, odds }
  } else if (job.playerId) {
    result = findTradesFor(league, standings, job.myId, job.playerId, { theirMin: job.theirMin, awayId: job.awayId })
  } else if (job.awayId) {
    result = findTradesAway(league, standings, job.myId, job.awayId, { theirMin: job.theirMin, myMin: job.myMin, targetId: job.targetId })
  } else {
    result = findTrades(league, standings, job.myId, { theirMin: job.theirMin, myMin: job.myMin, targetId: job.targetId })
  }
  ;(self as unknown as Worker).postMessage({ id, result })
}
