// Valuation + projection engine.
import type { GameLine, Universe } from './sleeper'

export type Mode = 'points' | 'cat9' | 'cat8'
export const CATS = ['fg', 'ft', 'tpm', 'pts', 'reb', 'ast', 'stl', 'blk', 'to'] as const
export type Cat = (typeof CATS)[number]
export const CAT_LABEL: Record<Cat, string> = { fg: 'FG%', ft: 'FT%', tpm: '3PM', pts: 'PTS', reb: 'REB', ast: 'AST', stl: 'STL', blk: 'BLK', to: 'TO' }
export const catsFor = (m: Mode): Cat[] => (m === 'cat8' ? CATS.filter((c) => c !== 'to') : [...CATS])

export const DEFAULT_SCORING: Record<string, number> = {
  pts: 0.5, reb: 1, ast: 1, stl: 2, blk: 2, to: -1, tpm: 0.5, dd: 1, td: 2,
  bonus_pt_40p: 2, bonus_pt_50p: 2, bonus_reb_20p: 1, bonus_ast_15p: 1, tf: -2, ff: -2,
}
export const DEFAULT_SLOTS = ['PG', 'SG', 'G', 'SF', 'PF', 'F', 'C', 'UTIL', 'UTIL', 'UTIL']

export interface Player {
  id: string
  name: string
  nbaTeam: string
  pos: string[]
  injury: string | null
  age: number | null
  gp: number
  pg: Record<string, number> // blended per-game line
  min: number
  expGames: number
  fpg: number
  z: Record<Cat, number>
  metric: number // per-game strength in the active mode
  rosValue: number // rest-of-season value above replacement
  tradeValue: number // 0..10000 market-style value
  marketRank: number // rank by your value (lock-aware)
  mktRank: number // rank by how other managers likely price him (averages)
  mktValue: number
  adp: number // preseason redraft ADP (999 = undrafted)
  adpDyn: number
  owner: number | null // roster id
  teamGamesLeft: number
  logs: GameLine[] // this season's game-by-game lines
  fpSd: number // game-to-game spread of fantasy points (shrunk)
  ceiling: number // ~90th percentile single game
  lockWeek: number // expected locked score per week (lock-in leagues), schedule + health aware
  lockHealthy: number // same, for a healthy player on an average schedule
  lockSd: number
  pgBase?: Record<string, number> // season per-game line before the recent-form adjustment
  recentFpg: number // fantasy pts per game over his last 6 games (0 if too few games)
  form: number // recent minus season fantasy pts per game
  valueChange: number // trade value now minus a week ago
  rankChange: number // positive = moved up the rankings this week
}

export interface Team {
  id: number
  name: string
  owner: string
  avatar: string | null
  playerIds: string[]
  record: string
}

export interface League {
  id: string
  name: string
  season: string
  isDemo: boolean
  dynasty: boolean
  mode: Mode
  detectedMode: Mode
  scoring: Record<string, number>
  slots: string[]
  rosterSize: number
  teams: Team[]
  players: Record<string, Player>
  replacement: Player
  weeksLeft: number
  refGames: number
  lock: boolean // lock-in scoring: each player's week = the one game you lock
  detectedLock: boolean
  sched?: SeasonInfo
}

export interface SeasonInfo {
  currentWeek: number
  playoffTeams: number
  byes: number
  twoWeekRounds: boolean
  /** Remaining regular-season weeks, current week first. */
  weeks: { week: number; games: [number, number][]; points: Record<number, number> }[]
  records: Record<number, { w: number; l: number; t: number; pf: number }>
  /** Share of the current week still to be played (0-1). */
  currentLeft: number
}

const SKIP = /^(gp|gs|adp|rank|pos_rank|pts_std|pts_half|pts_ppr|plus_minus)/

// ---------- player building ----------
export function buildPlayers(u: Universe, include: Set<string>) {
  const played: Record<string, number> = {}
  const left: Record<string, number> = {}
  const now = Date.now()
  let lastDate = now
  for (const g of u.schedule) {
    for (const t of [g.home?.team, g.away?.team]) {
      if (!t) continue
      if (g.status === 'complete') played[t] = (played[t] ?? 0) + 1
      else left[t] = (left[t] ?? 0) + 1
    }
    const d = Date.parse(g.date)
    if (!isNaN(d) && d > lastDate) lastDate = d
  }
  const leftVals = Object.values(left).sort((a, b) => a - b)
  const refGames = leftVals.length ? leftVals[Math.floor(leftVals.length / 2)] : 60
  const weeksLeft = Math.max(1, (lastDate - now) / (7 * 864e5))

  const players: Record<string, Player> = {}
  for (const [id, info] of Object.entries(u.players)) {
    const act = u.stats[id]
    const proj = u.proj[id]
    const hasAct = !!act && (act.gp ?? 0) > 0
    const hasProj = !!proj && (proj.pts ?? 0) > 0
    if (!include.has(id) && (!info.team || !(hasAct || hasProj))) continue
    if (!info.fantasy_positions?.length && !include.has(id)) continue

    const gp = hasAct ? act.gp : 0
    const w = gp / (gp + 8)
    const pg: Record<string, number> = {}
    const keys = new Set([...Object.keys(hasAct ? act : {}), ...Object.keys(hasProj ? proj : {})])
    for (const k of keys) {
      if (SKIP.test(k)) continue
      const a = hasAct && act[k] != null ? act[k] / gp : undefined
      const p = hasProj ? proj[k] : undefined
      pg[k] = a != null && p != null ? w * a + (1 - w) * p : (a ?? p ?? 0)
    }
    // Sleeper "sp" = seconds played (per game after blending).
    if (hasAct && act.sp != null && hasProj && proj.sp != null) pg.sp = w * (act.sp / gp) + (1 - w) * proj.sp
    const min = (pg.sp ?? (pg.min ?? 0) * 60) / 60

    const team = info.team ?? ''
    const tp = played[team] ?? 0
    const tl = u.schedule.length ? (left[team] ?? 0) : 60
    // Games missed early in a season are mostly one injury, not a trend: shrink hard toward a healthy 85%.
    // A player who is healthy *now* gets most of his past absences forgiven (they were usually one
    // injury that has healed); a player currently hurt keeps more of that history.
    const inj = info.injury_status
    const hurt = inj === 'Out' || inj === 'Doubtful' || inj === 'IR'
    const pw = tp / (tp + (hurt ? 30 : 90))
    let rate = pw * (tp ? Math.min(1, gp / tp) : 0.85) + (1 - pw) * 0.85
    if (!hasAct && !hasProj) rate = 0
    const injMult = inj === 'Out' ? 0.85 : inj === 'Doubtful' ? 0.93 : inj === 'Questionable' ? 0.98 : 1
    players[id] = {
      id,
      name: `${info.first_name} ${info.last_name}`.trim(),
      nbaTeam: team || 'FA',
      pos: info.fantasy_positions ?? [],
      injury: inj,
      age: info.age,
      gp,
      pg,
      min,
      expGames: tl * rate * injMult,
      fpg: 0,
      z: Object.fromEntries(CATS.map((c) => [c, 0])) as Record<Cat, number>,
      metric: 0,
      rosValue: 0,
      tradeValue: 0,
      marketRank: 0,
      mktRank: 0,
      mktValue: 0,
      adp: proj?.adp_std ?? 999,
      adpDyn: proj?.adp_dynasty ?? 999,
      owner: null,
      teamGamesLeft: tl,
      logs: [],
      fpSd: 0,
      ceiling: 0,
      lockWeek: 0,
      lockHealthy: 0,
      lockSd: 0,
      recentFpg: 0,
      form: 0,
      valueChange: 0,
      rankChange: 0,
    }
  }
  return { players, refGames, weeksLeft }
}

// ---------- valuation ----------
const DAY = () => Math.floor(Date.now() / 864e5)
const FORM_GAMES = 6

/**
 * Values everyone twice: as of a week ago and as of today, so each player carries a real
 * week-over-week change driven by how he has played lately.
 */
export function valuate(L: League) {
  const today = DAY()
  valuePass(L, today - 7)
  const prev = new Map(Object.values(L.players).map((p) => [p.id, [p.tradeValue, p.marketRank]]))
  valuePass(L, today)
  for (const p of Object.values(L.players)) {
    const [v, r] = prev.get(p.id) ?? [p.tradeValue, p.marketRank]
    p.valueChange = p.tradeValue - v
    p.rankChange = r - p.marketRank
  }
}

/** Games known by day `asOf` (undated lines count as known). */
const logsAsOf = (p: Player, asOf: number) => p.logs.filter((g) => g.day == null || g.day <= asOf)

/** Nudge each player's per-game line toward his last 6 games. Sitting out doesn't change form; only new games do. */
function applyForm(L: League, all: Player[], asOf: number) {
  const fp = (g: Record<string, number>) => Object.entries(L.scoring).reduce((s, [k, w]) => s + (g[k] ?? 0) * w, 0)
  for (const p of all) {
    if (!p.pgBase) p.pgBase = { ...p.pg }
    const pg: Record<string, number> = { ...p.pgBase }
    const known = logsAsOf(p, asOf)
    const recent = [...known].sort((a, b) => (a.day ?? 0) - (b.day ?? 0)).slice(-FORM_GAMES)
    p.recentFpg = 0
    p.form = 0
    if (known.length >= FORM_GAMES + 2) {
      const avg = (xs: Record<string, number>[], k: string) => xs.reduce((s, g) => s + (g[k] ?? 0), 0) / xs.length
      const w = 0.4 * (recent.length / (recent.length + 4))
      for (const k of Object.keys(pg)) {
        if (k === 'sp' || k === 'min' || k === 'day') continue
        pg[k] = Math.max(0, pg[k] + w * (avg(recent, k) - avg(known, k)))
      }
      p.recentFpg = recent.reduce((s, g) => s + fp(g), 0) / recent.length
      p.form = p.recentFpg - known.reduce((s, g) => s + fp(g), 0) / known.length
    }
    p.pg = pg
  }
}

function valuePass(L: League, asOf: number) {
  const all = Object.values(L.players)
  applyForm(L, all, asOf)
  for (const p of all) p.fpg = Object.entries(L.scoring).reduce((s, [k, w]) => s + (p.pg[k] ?? 0) * w, 0)

  // z-scores over a fantasy-relevant pool (by minutes)
  const poolN = Math.max(150, L.teams.length * L.rosterSize)
  const pool = [...all].sort((a, b) => b.min - a.min).slice(0, poolN)
  const sum = (f: (p: Player) => number) => pool.reduce((s, p) => s + f(p), 0)
  const lgFG = sum((p) => p.pg.fgm ?? 0) / Math.max(1, sum((p) => p.pg.fga ?? 0))
  const lgFT = sum((p) => p.pg.ftm ?? 0) / Math.max(1, sum((p) => p.pg.fta ?? 0))
  const raw: Record<Cat, (p: Player) => number> = {
    fg: (p) => (p.pg.fgm ?? 0) - (p.pg.fga ?? 0) * lgFG,
    ft: (p) => (p.pg.ftm ?? 0) - (p.pg.fta ?? 0) * lgFT,
    tpm: (p) => p.pg.tpm ?? 0, pts: (p) => p.pg.pts ?? 0, reb: (p) => p.pg.reb ?? 0,
    ast: (p) => p.pg.ast ?? 0, stl: (p) => p.pg.stl ?? 0, blk: (p) => p.pg.blk ?? 0,
    to: (p) => -(p.pg.to ?? 0),
  }
  for (const c of CATS) {
    const vals = pool.map(raw[c])
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length
    const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length) || 1
    for (const p of all) p.z[c] = (raw[c](p) - mean) / sd
  }
  const cats = catsFor(L.mode)
  computeCeilings(L, all, asOf)
  const lockOn = L.mode === 'points' && L.lock
  for (const p of all) p.metric = L.mode !== 'points' ? cats.reduce((s, c) => s + p.z[c], 0) : lockOn ? p.lockHealthy : p.fpg
  // share of a full, healthy rest-of-season this player will deliver
  const availOf = (p: Player) => (lockOn ? (p.lockHealthy > 0 ? p.lockWeek / p.lockHealthy : 0) : p.expGames / Math.max(1, L.refGames))

  // replacement level = best healthy free agents
  const healthy = (p: Player) => p.expGames >= 0.5 * L.refGames
  let fas = all.filter((p) => p.owner == null && healthy(p) && p.pos.length).sort((a, b) => b.metric - a.metric)
  if (L.isDemo || fas.length < 5) {
    const idx = L.teams.length * L.slots.length
    fas = all.filter(healthy).sort((a, b) => b.metric - a.metric).slice(idx)
  }
  const top = fas.slice(0, 5)
  const repl = top.length ? top[Math.min(2, top.length - 1)].metric : 0
  const rp: Record<string, number> = {}
  for (const p of top) for (const [k, v] of Object.entries(p.pg)) rp[k] = (rp[k] ?? 0) + v / top.length
  L.replacement = {
    ...(top[0] ?? all[0]), id: '__repl', name: 'Waiver pickup', pos: ['PG', 'SG', 'SF', 'PF', 'C'],
    pg: rp, metric: repl, expGames: L.refGames * 0.85, owner: null, injury: null,
  }
  L.replacement.fpg = Object.entries(L.scoring).reduce((s, [k, w]) => s + (rp[k] ?? 0) * w, 0)
  const avgOf = (f: (p: Player) => number) => (top.length ? top.reduce((s, p) => s + f(p), 0) / top.length : 0)
  Object.assign(L.replacement, {
    fpSd: avgOf((p) => p.fpSd), ceiling: avgOf((p) => p.ceiling), lockHealthy: avgOf((p) => p.lockHealthy),
    lockWeek: avgOf((p) => p.lockHealthy) * 0.9, lockSd: avgOf((p) => p.lockSd), logs: [],
  })

  for (const p of all) p.rosValue = (p.metric - repl) * availOf(p)

  // Trade value = talent, not just games left. Per-game quality dominates; availability is a modest
  // factor (an injured star still gets traded like a star). Then blend in market consensus (ADP),
  // the way FantasyCalc anchors on real trades, and map rank → value on a steep curve so one
  // star is worth far more than two role players.
  const mine = rankValues(L, all, (p) => p.metric, repl, availOf)
  // What other managers see: the same thing, priced off plain averages. In lock-in leagues that
  // ignores ceiling, which is exactly the gap the trade finder exploits.
  let mkt = mine
  if (lockOn) {
    const fas2 = all.filter((p) => p.owner == null && healthy(p) && p.pos.length).sort((a, b) => b.fpg - a.fpg)
    const pool2 = L.isDemo || fas2.length < 5 ? all.filter(healthy).sort((a, b) => b.fpg - a.fpg).slice(L.teams.length * L.slots.length) : fas2
    const repl2 = pool2.length ? pool2[Math.min(2, pool2.length - 1)].fpg : 0
    mkt = rankValues(L, all, (p) => p.fpg, repl2, (p) => p.expGames / Math.max(1, L.refGames))
  }
  for (const p of all) {
    ;[p.marketRank, p.tradeValue] = mine.get(p.id)!
    ;[p.mktRank, p.mktValue] = mkt.get(p.id)!
  }
}

function rankValues(L: League, all: Player[], metricOf: (p: Player) => number, repl: number, availOf: (p: Player) => number) {
  const talent = new Map<string, number>()
  for (const p of all) {
    const gw = Math.min(1, availOf(p) / 0.85)
    const ageMult = !L.dynasty || p.age == null ? 1 : p.age <= 22 ? 1.3 : p.age <= 25 ? 1.15 : p.age <= 28 ? 1 : p.age <= 31 ? 0.82 : 0.6
    const above = metricOf(p) - repl
    const avail = L.dynasty ? 0.85 + 0.15 * gw : 0.6 + 0.4 * gw
    talent.set(p.id, (above > 0 ? above * avail : above) * (above > 0 ? ageMult : 1))
  }
  const byModel = [...all].sort((a, b) => talent.get(b.id)! - talent.get(a.id)!)
  const modelRank = new Map(byModel.map((p, i) => [p.id, i + 1]))
  const adpOf = (p: Player) => (L.dynasty ? p.adpDyn : p.adp)
  const byAdp = all.filter((p) => adpOf(p) < 400).sort((a, b) => adpOf(a) - adpOf(b))
  const adpRank = new Map(byAdp.map((p, i) => [p.id, i + 1]))
  // Market weight shrinks as the season produces real data.
  const mw = 0.35 * (1 - Math.min(1, L.refGames ? (82 - L.refGames) / 82 : 0.5) * 0.6)
  const score = (p: Player) => {
    const m = modelRank.get(p.id)!
    const a = adpRank.get(p.id)
    return a == null ? m : Math.exp((1 - mw) * Math.log(m) + mw * Math.log(a))
  }
  const out = new Map<string, [number, number]>()
  ;[...all].sort((a, b) => score(a) - score(b)).forEach((p, i) => out.set(p.id, [i + 1, Math.round(10000 * Math.pow(1 + i / 12, -1.15))]))
  return out
}

// ---------- team projection ----------
const ELIG: Record<string, string[] | null> = {
  PG: ['PG'], SG: ['SG'], SF: ['SF'], PF: ['PF'], C: ['C'], G: ['PG', 'SG'], F: ['SF', 'PF'],
  UTIL: null, UT: null, FLEX: null,
}
const SLOT_ORDER = ['PG', 'SG', 'SF', 'PF', 'C', 'G', 'F', 'UTIL', 'UT', 'FLEX']

export interface TeamProj {
  teamId: number
  lineup: { slot: string; player: Player }[]
  bench: Player[]
  totals: Record<string, number> // ROS totals
  weekly: Record<string, number> // per-week (cats: pct for fg/ft)
  points: number // weekly fantasy points (locked points in lock-in leagues)
  sd: number // weekly spread of `points`
}

const STAT_KEYS = ['pts', 'reb', 'ast', 'stl', 'blk', 'to', 'tpm', 'fgm', 'fga', 'ftm', 'fta']

export function projectTeam(L: League, teamId: number, ids: string[], depth = true): TeamProj {
  const ps = ids.map((id) => L.players[id]).filter(Boolean).sort((a, b) => b.rosValue - a.rosValue)
  const slots = [...L.slots].sort((a, b) => SLOT_ORDER.indexOf(a) - SLOT_ORDER.indexOf(b))
  const filled: { slot: string; player: Player }[] = []
  const used = new Set<string>()
  const open = [...slots]
  for (const p of ps) {
    const i = open.findIndex((s) => { const e = ELIG[s]; return e === undefined || e === null || p.pos.some((x) => e.includes(x)) })
    if (i === -1) continue
    filled.push({ slot: open[i], player: p })
    used.add(p.id)
    open.splice(i, 1)
    if (!open.length) break
  }
  for (const s of open) filled.push({ slot: s, player: L.replacement })
  filled.sort((a, b) => slots.indexOf(a.slot) - slots.indexOf(b.slot))
  const bench = ps.filter((p) => !used.has(p.id))

  const totals: Record<string, number> = { fpts: 0 }
  const add = (p: Player, games: number) => {
    totals.fpts += p.fpg * games
    for (const k of STAT_KEYS) totals[k] = (totals[k] ?? 0) + (p.pg[k] ?? 0) * games
  }
  let gap = 0
  for (const { player } of filled) {
    add(player, player.expGames)
    gap += Math.max(0, L.refGames * 0.92 - player.expGames)
  }
  // Bench depth covers missed starter games at reduced efficiency (schedule overlap).
  for (const b of bench) {
    if (!depth || gap <= 0 || b.rosValue <= 0) break
    const g = Math.min(gap, b.expGames)
    add(b, g * 0.6)
    gap -= g
  }
  const wk = L.weeksLeft
  const weekly: Record<string, number> = {}
  for (const k of STAT_KEYS) weekly[k] = (totals[k] ?? 0) / wk
  weekly.fg = (totals.fgm ?? 0) / Math.max(1, totals.fga ?? 0)
  weekly.ft = (totals.ftm ?? 0) / Math.max(1, totals.fta ?? 0)
  if (L.mode === 'points' && L.lock) {
    // Each slot scores the one game you lock. Depth only matters in weeks a starter doesn't play at all.
    let points = 0, varSum = 0, zeroWeeks = 0
    const nAvg = L.refGames / Math.max(1, wk)
    for (const { player } of filled) {
      points += player.lockWeek
      varSum += player.lockSd ** 2
      const avail = player.teamGamesLeft ? Math.min(1, player.expGames / player.teamGamesLeft) : 0.85
      zeroWeeks += (1 - avail) ** nAvg
    }
    for (const b of bench) {
      if (!depth || zeroWeeks <= 0.01) break
      const share = Math.min(1, zeroWeeks)
      points += share * b.lockWeek * 0.85
      zeroWeeks -= share
    }
    totals.fpts = points * wk
    return { teamId, lineup: filled, bench, totals, weekly, points, sd: Math.sqrt(varSum) }
  }
  const points = totals.fpts / wk
  return { teamId, lineup: filled, bench, totals, weekly, points, sd: 0.16 * points }
}

// ---------- head-to-head odds ----------
const PHI = (x: number) => {
  const t = 1 / (1 + 0.2316419 * Math.abs(x))
  const d = 0.3989423 * Math.exp((-x * x) / 2)
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))))
  return x > 0 ? 1 - p : p
}

export function catWinProb(c: Cat, a: TeamProj, b: TeamProj) {
  if (c === 'fg' || c === 'ft') {
    const sd = c === 'fg' ? 0.028 : 0.05
    return PHI((a.weekly[c] - b.weekly[c]) / (sd * Math.SQRT2))
  }
  const avg = (a.weekly[c] + b.weekly[c]) / 2 || 1
  const diff = c === 'to' ? b.weekly[c] - a.weekly[c] : a.weekly[c] - b.weekly[c]
  return PHI(diff / (0.18 * avg * Math.SQRT2))
}

export function matchupWinProb(L: League, a: TeamProj, b: TeamProj) {
  if (L.mode === 'points') {
    const sd = Math.sqrt(a.sd ** 2 + b.sd ** 2) || 1
    return PHI((a.points - b.points) / sd)
  }
  const cats = catsFor(L.mode)
  let mu = 0, v = 0
  for (const c of cats) { const p = catWinProb(c, a, b); mu += p; v += p * (1 - p) }
  return PHI((mu - cats.length / 2) / Math.sqrt(1.8 * v + 0.3))
}

export function winPct(L: League, proj: TeamProj, all: TeamProj[]) {
  const others = all.filter((o) => o.teamId !== proj.teamId)
  return others.reduce((s, o) => s + matchupWinProb(L, proj, o), 0) / Math.max(1, others.length)
}

export interface Standing { proj: TeamProj; team: Team; win: number; rank: number; catRanks: Partial<Record<Cat, number>> }

export function projectLeague(L: League, depth = true): Standing[] {
  const projs = L.teams.map((t) => projectTeam(L, t.id, t.playerIds, depth))
  const rows = L.teams.map((t, i) => ({ team: t, proj: projs[i], win: winPct(L, projs[i], projs), rank: 0, catRanks: {} as Partial<Record<Cat, number>> }))
  for (const c of CATS) {
    const sorted = [...rows].sort((a, b) => (c === 'to' ? a.proj.weekly[c] - b.proj.weekly[c] : b.proj.weekly[c] - a.proj.weekly[c]))
    sorted.forEach((r, i) => (r.catRanks[c] = i + 1))
  }
  rows.sort((a, b) => b.win - a.win).forEach((r, i) => (r.rank = i + 1))
  return rows
}

// ---------- trades ----------
const PKG_W = [1, 0.8, 0.66, 0.56, 0.5, 0.45]
export const packageValue = (ps: Player[], val: (p: Player) => number = (p) => p.tradeValue) =>
  [...ps].sort((a, b) => val(b) - val(a)).reduce((s, p, i) => s + val(p) * (PKG_W[i] ?? 0.4), 0)
const mktOf = (p: Player) => p.mktValue
export const lineupCeiling = (t: TeamProj) => t.lineup.reduce((s, l) => s + l.player.ceiling, 0)

export interface TradeResult {
  myBefore: TeamProj; myAfter: TeamProj; theirBefore: TeamProj; theirAfter: TeamProj
  myWinBefore: number; myWinAfter: number; theirWinBefore: number; theirWinAfter: number
  myRankBefore: number; myRankAfter: number
  giveValue: number; getValue: number
  giveMkt: number; getMkt: number
}

export function evalTrade(L: League, base: Standing[], myId: number, theirId: number, give: string[], get: string[]): TradeResult {
  const me = base.find((s) => s.team.id === myId)!
  const them = base.find((s) => s.team.id === theirId)!
  const myIds = me.team.playerIds.filter((id) => !give.includes(id)).concat(get)
  const thIds = them.team.playerIds.filter((id) => !get.includes(id)).concat(give)
  const myAfter = projectTeam(L, myId, myIds)
  const theirAfter = projectTeam(L, theirId, thIds)
  const after = base.map((s) => (s.team.id === myId ? myAfter : s.team.id === theirId ? theirAfter : s.proj))
  const myWinAfter = winPct(L, myAfter, after)
  const theirWinAfter = winPct(L, theirAfter, after)
  const winsAfter = after.map((p) => (p === myAfter ? myWinAfter : p === theirAfter ? theirWinAfter : winPct(L, p, after)))
  const myRankAfter = 1 + winsAfter.filter((w) => w > myWinAfter).length
  return {
    myBefore: me.proj, myAfter, theirBefore: them.proj, theirAfter,
    myWinBefore: me.win, myWinAfter, theirWinBefore: them.win, theirWinAfter,
    myRankBefore: me.rank, myRankAfter,
    giveValue: packageValue(give.map((id) => L.players[id])),
    getValue: packageValue(get.map((id) => L.players[id])),
    giveMkt: packageValue(give.map((id) => L.players[id]), mktOf),
    getMkt: packageValue(get.map((id) => L.players[id]), mktOf),
  }
}

export interface FoundTrade {
  theirId: number; give: string[]; get: string[]; myDelta: number; theirDelta: number
  giveValue: number; getValue: number // your (ceiling-aware) value
  giveMkt: number; getMkt: number // how the other manager likely prices it
  hiddenEdge: number // value you gain that the market doesn't see
  ceilDelta: number // change in your starting lineup's summed ceiling
}

function combos<T>(arr: T[], k: number): T[][] {
  if (k === 1) return arr.map((x) => [x])
  const out: T[][] = []
  for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) out.push([arr[i], arr[j]])
  return out
}

export function findTrades(L: League, base: Standing[], myId: number, opts: { theirMin: number; myMin: number; targetId?: number }): FoundTrade[] {
  const me = base.find((s) => s.team.id === myId)!
  const topN = (ids: string[], n: number) => ids.map((id) => L.players[id]).filter((p) => p && p.tradeValue > 0).sort((a, b) => b.tradeValue - a.tradeValue).slice(0, n).map((p) => p.id)
  const mine = topN(me.team.playerIds, 9)
  const results: FoundTrade[] = []
  const projs = base.map((s) => s.proj)
  for (const opp of base) {
    if (opp.team.id === myId || (opts.targetId != null && opp.team.id !== opts.targetId)) continue
    const theirs = topN(opp.team.playerIds, 9)
    for (const [gk, rk] of [[1, 1], [2, 1], [1, 2], [2, 2]] as const) {
      for (const give of combos(mine, gk)) {
        const gp = give.map((id) => L.players[id])
        const gv = packageValue(gp), gvM = packageValue(gp, mktOf)
        for (const get of combos(theirs, rk)) {
          const rp = get.map((id) => L.players[id])
          const rv = packageValue(rp), rvM = packageValue(rp, mktOf)
          // You judge by your (ceiling-aware) value; they judge by the market's (average-based) value.
          if (gvM < rvM * opts.theirMin || rv < gv * opts.myMin) continue
          const myIds = me.team.playerIds.filter((id) => !give.includes(id)).concat(get)
          const thIds = opp.team.playerIds.filter((id) => !get.includes(id)).concat(give)
          const myA = projectTeam(L, myId, myIds)
          const thA = projectTeam(L, opp.team.id, thIds)
          const after = projs.map((p) => (p.teamId === myId ? myA : p.teamId === opp.team.id ? thA : p))
          const myDelta = winPct(L, myA, after) - me.win
          if (myDelta < 0.004) continue
          const theirDelta = winPct(L, thA, after) - opp.win
          if (theirDelta < -0.03) continue
          const edge = (rv - gv) / Math.max(rv, gv, 1)
          const mEdge = (rvM - gvM) / Math.max(rvM, gvM, 1)
          results.push({
            theirId: opp.team.id, give, get, myDelta, theirDelta, giveValue: gv, getValue: rv, giveMkt: gvM, getMkt: rvM,
            hiddenEdge: edge - mEdge, ceilDelta: lineupCeiling(myA) - lineupCeiling(me.proj),
          })
        }
      }
    }
  }
  const lockOn = L.mode === 'points' && L.lock
  const score = (r: FoundTrade) =>
    r.myDelta + 0.3 * r.theirDelta + 0.03 * (r.getValue - r.giveValue) / Math.max(r.getValue, r.giveValue) +
    (lockOn ? 0.05 * r.hiddenEdge + 0.0006 * r.ceilDelta : 0)
  results.sort((a, b) => score(b) - score(a))
  // De-dupe: keep at most 3 deals per target player set
  // Variety: at most 2 deals per target package and 4 per opponent (unless one team is targeted).
  const seen = new Map<string, number>()
  const perTeam = new Map<number, number>()
  return results.filter((r) => {
    const k = r.get.join(',')
    const n = seen.get(k) ?? 0
    const t = perTeam.get(r.theirId) ?? 0
    if (n >= 2 || (opts.targetId == null && t >= 4)) return false
    seen.set(k, n + 1)
    perTeam.set(r.theirId, t + 1)
    return true
  }).slice(0, 40)
}

// ---------- league assembly ----------
export function detectMode(scoring: Record<string, number>): Mode {
  const s = scoring ?? {}
  return ['pts', 'reb', 'ast', 'stl', 'blk'].some((k) => (s[k] ?? 0) !== 0) ? 'points' : 'cat9'
}

export function starterSlots(pos: string[]) {
  return pos.filter((p) => !['BN', 'IR', 'TAXI'].includes(p))
}

// ---------- ceiling & lock-in modelling ----------
// Lock-in leagues: after each game you either lock that score for the week or keep waiting.
// That is an optimal-stopping problem: with k games left the expected result is
//   V(1) = mu,   V(k) = E[max(X, V(k-1))]
// so spread (ceiling) matters a lot. A 20 +/- 10 player beats a steady 22 +/- 3 player over 3-4 tries.
const pdf = (z: number) => 0.3989422804 * Math.exp((-z * z) / 2)

/** Mean and second moment of the locked score with n games for X ~ N(mu, sd). */
function lockMoments(mu: number, sd: number, n: number): [number, number][] {
  const out: [number, number][] = [[0, 0], [mu, mu * mu + sd * sd]]
  for (let k = 2; k <= n; k++) {
    const [v, s2] = out[k - 1]
    if (sd <= 0) { out.push([Math.max(mu, v), Math.max(mu, v) ** 2]); continue }
    const a = (v - mu) / sd
    const F = PHI(a), f = pdf(a)
    const mean = mu * (1 - F) + sd * f + F * v
    const second = (mu * mu + sd * sd) * (1 - F) + sd * (v + mu) * f + F * s2
    out.push([mean, second])
  }
  return out
}

/** Expected locked score (and sd) for a week of `gamesPerWeek` scheduled games, each played with prob `avail`. */
export function lockValue(mu: number, sd: number, gamesPerWeek: number, avail: number) {
  const lo = Math.floor(gamesPerWeek), hi = lo + 1, wHi = gamesPerWeek - lo
  const moments = lockMoments(mu, sd, hi)
  let m1 = 0, m2 = 0
  for (const [n, wn] of [[lo, 1 - wHi], [hi, wHi]] as const) {
    if (wn <= 0) continue
    for (let k = 0; k <= n; k++) {
      const pk = binom(n, k) * avail ** k * (1 - avail) ** (n - k)
      m1 += wn * pk * moments[k][0]
      m2 += wn * pk * moments[k][1]
    }
  }
  return { mean: m1, sd: Math.sqrt(Math.max(0, m2 - m1 * m1)) }
}

function binom(n: number, k: number) {
  let r = 1
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i
  return r
}

function computeCeilings(L: League, all: Player[], asOf: number) {
  const fp = (g: GameLine) => Object.entries(L.scoring).reduce((s, [k, w]) => s + (g[k] ?? 0) * w, 0)
  // League-wide prior for spread relative to average, from players with real samples.
  const ratios: number[] = []
  const emp = new Map<string, { n: number; sd: number }>()
  for (const p of all) {
    const xs = logsAsOf(p, asOf).map(fp)
    const n = xs.length
    if (n < 2) continue
    const m = xs.reduce((a, b) => a + b, 0) / n
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1))
    emp.set(p.id, { n, sd })
    if (n >= 8 && m > 8) ratios.push(sd / m)
  }
  ratios.sort((a, b) => a - b)
  const k = ratios.length ? ratios[Math.floor(ratios.length / 2)] : 0.3
  const nAvg = L.refGames / Math.max(1, L.weeksLeft)
  for (const p of all) {
    const e = emp.get(p.id)
    const prior = k * Math.max(0, p.fpg)
    p.fpSd = e ? (e.n * e.sd + 6 * prior) / (e.n + 6) : prior
    p.ceiling = p.fpg + 1.2816 * p.fpSd
    const healthy = lockValue(Math.max(0, p.fpg), p.fpSd, nAvg, 0.9)
    const sched = p.teamGamesLeft / Math.max(1, L.weeksLeft)
    const avail = p.teamGamesLeft > 0 ? Math.min(1, p.expGames / p.teamGamesLeft) : 0
    const real = lockValue(Math.max(0, p.fpg), p.fpSd, Math.min(6, sched), avail)
    p.lockHealthy = healthy.mean
    p.lockWeek = real.mean
    p.lockSd = real.sd
  }
}

// ---------- position groups ----------
export type Group = 'guards' | 'forwards' | 'centers'
export const GROUP_LABEL: Record<Group, string> = { guards: 'Guards', forwards: 'Forwards', centers: 'Centers' }
const SLOT_GROUP: Record<string, Group> = { PG: 'guards', SG: 'guards', G: 'guards', SF: 'forwards', PF: 'forwards', F: 'forwards', C: 'centers' }

/** A player's main group: any C eligibility makes him a big; otherwise the majority of his positions. */
export function groupOf(p: Player): Group {
  if (p.pos.includes('C')) return 'centers'
  const g = p.pos.filter((x) => x === 'PG' || x === 'SG').length
  const f = p.pos.filter((x) => x === 'SF' || x === 'PF').length
  return g > f ? 'guards' : 'forwards'
}

/** Weekly contribution of a starter in the active scoring mode. */
export function weeklyContribution(L: League, p: Player) {
  if (L.mode !== 'points') return p.metric * (p.expGames / Math.max(1, L.refGames))
  return L.lock ? p.lockWeek : (p.fpg * p.expGames) / Math.max(1, L.weeksLeft)
}

export interface GroupStrength { value: number; players: Player[] }

/** Strength of each position group in a team's projected lineup. UTIL starters count toward their own group. */
export function positionStrength(L: League, s: Standing): Record<Group, GroupStrength> {
  const out: Record<Group, GroupStrength> = { guards: { value: 0, players: [] }, forwards: { value: 0, players: [] }, centers: { value: 0, players: [] } }
  for (const { slot, player } of s.proj.lineup) {
    const g = SLOT_GROUP[slot] ?? groupOf(player)
    out[g].value += weeklyContribution(L, player)
    if (player.id !== '__repl') out[g].players.push(player)
  }
  return out
}

// ---------- multi-team trades ----------
export interface TeamImpact { teamId: number; winBefore: number; winAfter: number; rankBefore: number; rankAfter: number; before: TeamProj; after: TeamProj; gets: string[]; sends: string[] }
export interface MultiTradeResult {
  me: TeamImpact
  others: TeamImpact[]
  giveValue: number; getValue: number; giveMkt: number; getMkt: number
}

/**
 * Team 1 (myId) sends `give` and receives `get`, where `get` can come from any number of teams.
 * `dest` says which team each sent player goes to.
 */
export function evalMultiTrade(L: League, base: Standing[], myId: number, give: string[], get: string[], dest: Record<string, number>): MultiTradeResult {
  const rosters = new Map(base.map((s) => [s.team.id, [...s.team.playerIds]]))
  const sends = new Map<number, string[]>(), gets = new Map<number, string[]>()
  const push = (m: Map<number, string[]>, k: number, v: string) => m.set(k, [...(m.get(k) ?? []), v])
  for (const id of get) {
    const owner = L.players[id]?.owner
    if (owner == null || owner === myId) continue
    rosters.set(owner, rosters.get(owner)!.filter((x) => x !== id))
    rosters.set(myId, [...rosters.get(myId)!, id])
    push(sends, owner, id)
    push(gets, myId, id)
  }
  for (const id of give) {
    const to = dest[id]
    rosters.set(myId, rosters.get(myId)!.filter((x) => x !== id))
    if (to != null && rosters.has(to)) { rosters.set(to, [...rosters.get(to)!, id]); push(gets, to, id) }
    push(sends, myId, id)
  }
  const touched = new Set([myId, ...sends.keys(), ...gets.keys()])
  const after = base.map((s) => (touched.has(s.team.id) ? projectTeam(L, s.team.id, rosters.get(s.team.id)!) : s.proj))
  const winsAfter = after.map((p) => winPct(L, p, after))
  const rankOf = (i: number) => 1 + winsAfter.filter((w) => w > winsAfter[i]).length
  const impact = (teamId: number): TeamImpact => {
    const i = base.findIndex((s) => s.team.id === teamId)
    return {
      teamId, winBefore: base[i].win, winAfter: winsAfter[i], rankBefore: base[i].rank, rankAfter: rankOf(i),
      before: base[i].proj, after: after[i], gets: gets.get(teamId) ?? [], sends: sends.get(teamId) ?? [],
    }
  }
  const ps = (ids: string[]) => ids.map((id) => L.players[id])
  return {
    me: impact(myId),
    others: [...touched].filter((t) => t !== myId).map(impact),
    giveValue: packageValue(ps(give)), getValue: packageValue(ps(get)),
    giveMkt: packageValue(ps(give), mktOf), getMkt: packageValue(ps(get), mktOf),
  }
}

// ---------- target a specific player ----------
/**
 * Packages from your roster (1-3 players) that would land `targetId`, optionally with one of their
 * other players coming back as a throw-in. Kept if the other manager sees it as fair by market value;
 * ranked by what it does to your win rate, with overpaying penalised. Your win rate may go down:
 * the point is to show the cheapest ways to get the player you want.
 */
export function findTradesFor(L: League, base: Standing[], myId: number, targetId: string, opts: { theirMin: number; awayId?: string | null }): FoundTrade[] {
  const target = L.players[targetId]
  const me = base.find((s) => s.team.id === myId)
  const opp = base.find((s) => s.team.id === target?.owner)
  if (!target || !me || !opp || opp.team.id === myId) return []
  const byValue = (ids: string[]) => ids.map((id) => L.players[id]).filter((p) => p && p.tradeValue > 0).sort((a, b) => b.tradeValue - a.tradeValue)
  // Paired with "trade away": every package must include that player of yours.
  const away = opts.awayId && me.team.playerIds.includes(opts.awayId) ? opts.awayId : null
  const mine = byValue(me.team.playerIds).filter((p) => p.id !== away).slice(0, away ? 12 : 10).map((p) => p.id)
  const extras = byValue(opp.team.playerIds).filter((p) => p.id !== targetId).slice(0, 8).map((p) => p.id)
  const gives: string[][] = []
  if (away) {
    gives.push([away])
    for (let i = 0; i < mine.length; i++) {
      gives.push([away, mine[i]])
      for (let j = i + 1; j < mine.length; j++) gives.push([away, mine[i], mine[j]])
    }
  } else {
    for (let i = 0; i < mine.length; i++) {
      gives.push([mine[i]])
      for (let j = i + 1; j < mine.length; j++) {
        gives.push([mine[i], mine[j]])
        for (let k = j + 1; k < mine.length; k++) gives.push([mine[i], mine[j], mine[k]])
      }
    }
  }
  const gets = [[targetId], ...extras.map((e) => [targetId, e])]
  // With a fixed player going out, he may be worth more than the target: allow two throw-ins back.
  if (away) for (let i = 0; i < extras.length; i++) for (let j = i + 1; j < extras.length; j++) gets.push([targetId, extras[i], extras[j]])
  const projs = base.map((s) => s.proj)
  const results: FoundTrade[] = []
  for (const give of gives) {
    const gp = give.map((id) => L.players[id])
    const gv = packageValue(gp), gvM = packageValue(gp, mktOf)
    for (const get of gets) {
      const rp = get.map((id) => L.players[id])
      const rv = packageValue(rp), rvM = packageValue(rp, mktOf)
      if (gvM < rvM * opts.theirMin) continue // they must see it as fair
      if (gv > rv * 1.6) continue // ignore absurd overpays
      const myIds = me.team.playerIds.filter((id) => !give.includes(id)).concat(get)
      const thIds = opp.team.playerIds.filter((id) => !get.includes(id)).concat(give)
      const myA = projectTeam(L, myId, myIds)
      const thA = projectTeam(L, opp.team.id, thIds)
      const after = projs.map((p) => (p.teamId === myId ? myA : p.teamId === opp.team.id ? thA : p))
      const edge = (rv - gv) / Math.max(rv, gv, 1)
      const mEdge = (rvM - gvM) / Math.max(rvM, gvM, 1)
      results.push({
        theirId: opp.team.id, give, get,
        myDelta: winPct(L, myA, after) - me.win, theirDelta: winPct(L, thA, after) - opp.win,
        giveValue: gv, getValue: rv, giveMkt: gvM, getMkt: rvM,
        hiddenEdge: edge - mEdge, ceilDelta: lineupCeiling(myA) - lineupCeiling(me.proj),
      })
    }
  }
  // Best for you first; overpaying in value costs you.
  const score = (r: FoundTrade) => r.myDelta + 0.06 * Math.min(0, (r.getValue - r.giveValue) / Math.max(r.getValue, r.giveValue))
  results.sort((a, b) => score(b) - score(a))
  // Variety: each package of yours once, at most 2 packages built around the same lead player.
  const seen = new Set<string>()
  const lead = new Map<string, number>()
  return results.filter((r) => {
    const k = r.give.join(',') + '|' + r.get.join(',')
    // With a fixed player going out, group deals by their core pieces (ignoring small throw-ins on either side).
    const core = (ids: string[], tot: number) => ids.filter((id) => L.players[id].tradeValue >= 0.12 * tot).join(',')
    const top = away
      ? core(r.give, r.give.reduce((t, id) => t + L.players[id].tradeValue, 0)) + '|' + core(r.get, r.get.reduce((t, id) => t + L.players[id].tradeValue, 0))
      : [...r.give].sort((a, b) => L.players[b].tradeValue - L.players[a].tradeValue)[0]
    if (seen.has(k) || (lead.get(top) ?? 0) >= (away ? 1 : 3)) return false
    seen.add(k)
    lead.set(top, (lead.get(top) ?? 0) + 1)
    return true
  }).slice(0, 24)
}

// ---------- shop a specific player of yours ----------
/**
 * Best returns for one of your players (`awayId`), optionally with one more of yours added.
 * You get 1-3 players back from one team. Kept if both sides see it as fair: you by your
 * (ceiling-aware) value, them by market value. Your win rate may drop (you are selling a player);
 * deals are ranked by what they do to your team.
 */
export function findTradesAway(L: League, base: Standing[], myId: number, awayId: string, opts: { theirMin: number; myMin: number; targetId?: number }): FoundTrade[] {
  const me = base.find((s) => s.team.id === myId)
  const away = L.players[awayId]
  if (!me || !away || !me.team.playerIds.includes(awayId)) return []
  const byValue = (ids: string[]) => ids.map((id) => L.players[id]).filter((p) => p && p.tradeValue > 0).sort((a, b) => b.tradeValue - a.tradeValue).map((p) => p.id)
  // Add-ons are sweeteners: never worth more than the player you are shopping.
  const addOns = byValue(me.team.playerIds).filter((id) => id !== awayId && L.players[id].tradeValue < away.tradeValue).slice(0, 8)
  const gives = [[awayId], ...addOns.map((a) => [awayId, a])]
  const projs = base.map((s) => s.proj)
  const results: FoundTrade[] = []
  for (const opp of base) {
    if (opp.team.id === myId || (opts.targetId != null && opp.team.id !== opts.targetId)) continue
    const theirs = byValue(opp.team.playerIds).slice(0, 10)
    const gets: string[][] = []
    for (let i = 0; i < theirs.length; i++) {
      gets.push([theirs[i]])
      for (let j = i + 1; j < theirs.length; j++) {
        gets.push([theirs[i], theirs[j]])
        for (let k = j + 1; k < theirs.length; k++) gets.push([theirs[i], theirs[j], theirs[k]])
      }
    }
    for (const give of gives) {
      const gp = give.map((id) => L.players[id])
      const gv = packageValue(gp), gvM = packageValue(gp, mktOf)
      for (const get of gets) {
        // Adding one of yours only makes sense when you get at least two back.
        if (give.length > 1 && get.length < 2) continue
        const rp = get.map((id) => L.players[id])
        const rv = packageValue(rp), rvM = packageValue(rp, mktOf)
        if (gvM < rvM * opts.theirMin || rv < gv * opts.myMin) continue
        const myIds = me.team.playerIds.filter((id) => !give.includes(id)).concat(get)
        const thIds = opp.team.playerIds.filter((id) => !get.includes(id)).concat(give)
        const myA = projectTeam(L, myId, myIds)
        const thA = projectTeam(L, opp.team.id, thIds)
        const after = projs.map((p) => (p.teamId === myId ? myA : p.teamId === opp.team.id ? thA : p))
        const edge = (rv - gv) / Math.max(rv, gv, 1)
        const mEdge = (rvM - gvM) / Math.max(rvM, gvM, 1)
        results.push({
          theirId: opp.team.id, give, get,
          myDelta: winPct(L, myA, after) - me.win, theirDelta: winPct(L, thA, after) - opp.win,
          giveValue: gv, getValue: rv, giveMkt: gvM, getMkt: rvM,
          hiddenEdge: edge - mEdge, ceilDelta: lineupCeiling(myA) - lineupCeiling(me.proj),
        })
      }
    }
  }
  const lockOn = L.mode === 'points' && L.lock
  const score = (r: FoundTrade) =>
    r.myDelta + 0.03 * (r.getValue - r.giveValue) / Math.max(r.getValue, r.giveValue) +
    (lockOn ? 0.0006 * r.ceilDelta : 0)
  results.sort((a, b) => score(b) - score(a))
  // Variety: each return package once, at most 4 deals per team (unless one team is picked).
  const seen = new Set<string>()
  const perTeam = new Map<number, number>()
  return results.filter((r) => {
    const k = r.get.join(',')
    const t = perTeam.get(r.theirId) ?? 0
    if (seen.has(k) || (opts.targetId == null && t >= 4)) return false
    seen.add(k)
    perTeam.set(r.theirId, t + 1)
    return true
  }).slice(0, 30)
}

// ---------- playoff odds (Monte Carlo) ----------
export interface TeamOdds {
  teamId: number
  wins: number // projected final wins
  losses: number
  playoffs: number
  bye: number
  topSeed: number
  title: number
  seeds: number[] // probability of each final seed (index 0 = seed 1)
}
export type Forced = Record<string, 'W' | 'L'> // key `${week}` for your games

function gauss(rng: () => number) {
  let u = 0
  while (u === 0) u = rng()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng())
}
function mulberry(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function simulateSeason(L: League, base: Standing[], myId: number, forced: Forced, sims = 10000): TeamOdds[] {
  const S = L.sched
  const ids = base.map((s) => s.team.id)
  const proj = new Map(base.map((s) => [s.team.id, s.proj]))
  const n = ids.length
  const out = new Map(ids.map((id) => [id, { teamId: id, wins: 0, losses: 0, playoffs: 0, bye: 0, topSeed: 0, title: 0, seeds: new Array(n).fill(0) }]))
  if (!S) return [...out.values()]
  const rng = mulberry(12345)
  const points = L.mode === 'points'
  // One weekly score draw (points leagues) or a win draw (category leagues).
  const score = (id: number, scale = 1) => {
    const p = proj.get(id)!
    return p.points * scale + gauss(rng) * p.sd * Math.sqrt(scale)
  }
  const pairWin = (a: number, b: number, scale = 1) => {
    if (points) return score(a, scale) > score(b, scale)
    return rng() < matchupWinProb(L, proj.get(a)!, proj.get(b)!)
  }

  for (let it = 0; it < sims; it++) {
    const w = new Map(ids.map((id) => [id, S.records[id]?.w ?? 0]))
    const l = new Map(ids.map((id) => [id, S.records[id]?.l ?? 0]))
    const pf = new Map(ids.map((id) => [id, S.records[id]?.pf ?? 0]))
    S.weeks.forEach((wk, wi) => {
      const cur = wi === 0 && wk.week === S.currentWeek
      const scale = cur ? S.currentLeft : 1
      for (const [a, b] of wk.games) {
        let aScore: number, bScore: number
        if (points) {
          aScore = (cur ? wk.points[a] ?? 0 : 0) + score(a, scale)
          bScore = (cur ? wk.points[b] ?? 0 : 0) + score(b, scale)
        } else {
          const aw = rng() < matchupWinProb(L, proj.get(a)!, proj.get(b)!)
          aScore = aw ? 1 : 0; bScore = aw ? 0 : 1
        }
        const f = a === myId ? forced[wk.week] : b === myId ? (forced[wk.week] === 'W' ? 'L' : forced[wk.week] === 'L' ? 'W' : undefined) : undefined
        let aWins = aScore > bScore
        if (f === 'W') aWins = true
        if (f === 'L') aWins = false
        w.set(aWins ? a : b, w.get(aWins ? a : b)! + 1)
        l.set(aWins ? b : a, l.get(aWins ? b : a)! + 1)
        if (points) { pf.set(a, pf.get(a)! + Math.max(0, aScore)); pf.set(b, pf.get(b)! + Math.max(0, bScore)) }
      }
    })
    // Seed by wins, then points for (Sleeper's default tiebreak).
    const order = [...ids].sort((x, y) => w.get(y)! - w.get(x)! || pf.get(y)! - pf.get(x)!)
    order.forEach((id, i) => {
      const o = out.get(id)!
      o.seeds[i]++
      o.wins += w.get(id)!
      o.losses += l.get(id)!
      if (i < S.playoffTeams) o.playoffs++
      if (i < S.byes) o.bye++
      if (i === 0) o.topSeed++
    })
    // Playoff bracket: byes for the top seeds, re-seed each round (best remaining vs worst).
    const scale = S.twoWeekRounds ? 2 : 1
    let alive = order.slice(0, S.playoffTeams)
    let waiting = alive.slice(0, S.byes)
    let playing = alive.slice(S.byes)
    while (waiting.length + playing.length > 1) {
      const winners: number[] = []
      while (playing.length > 1) {
        const hi = playing.shift()!, lo = playing.pop()!
        winners.push(pairWin(hi, lo, scale) ? hi : lo)
      }
      if (playing.length === 1) winners.push(playing[0])
      alive = [...waiting, ...winners].sort((x, y) => order.indexOf(x) - order.indexOf(y))
      waiting = []
      playing = alive
    }
    if (playing[0] != null) out.get(playing[0])!.title++
  }
  return [...out.values()].map((o) => ({
    ...o, wins: o.wins / sims, losses: o.losses / sims, playoffs: o.playoffs / sims, bye: o.bye / sims,
    topSeed: o.topSeed / sims, title: o.title / sims, seeds: o.seeds.map((c) => c / sims),
  }))
}

/** Your remaining games with plain head-to-head odds (for the what-if list). */
export function myRemainingGames(L: League, base: Standing[], myId: number) {
  const S = L.sched
  if (!S) return []
  const proj = new Map(base.map((s) => [s.team.id, s.proj]))
  const out: { week: number; opp: number; winProb: number; current: boolean; myPts?: number; oppPts?: number }[] = []
  S.weeks.forEach((wk, wi) => {
    for (const [a, b] of wk.games) {
      if (a !== myId && b !== myId) continue
      const opp = a === myId ? b : a
      const cur = wi === 0 && wk.week === S.currentWeek
      let p = matchupWinProb(L, proj.get(myId)!, proj.get(opp)!)
      if (cur && L.mode === 'points') {
        const me = proj.get(myId)!, them = proj.get(opp)!
        const diff = (wk.points[myId] ?? 0) - (wk.points[opp] ?? 0) + (me.points - them.points) * S.currentLeft
        const sd = Math.sqrt((me.sd ** 2 + them.sd ** 2) * Math.max(0.05, S.currentLeft))
        p = PHI(diff / sd)
      }
      out.push({ week: wk.week, opp, winProb: p, current: cur, myPts: cur ? wk.points[myId] : undefined, oppPts: cur ? wk.points[opp] : undefined })
    }
  })
  return out
}

// ---------- waiver wire ----------
export interface WaiverPick {
  player: Player
  drop: Player | null
  delta: number // change in your projected win rate
  weekly: number // change in your weekly output (points / locked points; category leagues: summed z)
  upgrade: number // his expected weekly contribution minus the dropped player's (availability included)
}

/**
 * Best free agents for your team: each candidate is added and the least painful of your three
 * lowest-value players is dropped, then your whole-league win rate is re-projected.
 */
export function waiverTargets(L: League, base: Standing[], myId: number, group: Group | 'all' = 'all'): WaiverPick[] {
  const me = base.find((s) => s.team.id === myId)
  if (!me) return []
  const projs = base.map((s) => s.proj)
  const fas = Object.values(L.players)
    .filter((p) => p.owner == null && p.pos.length && p.nbaTeam !== 'FA' && p.expGames > 0)
    .filter((p) => group === 'all' || groupOf(p) === group)
  // Shortlist: best by value plus anyone running hot, so breakout players surface.
  const byValue = [...fas].sort((a, b) => b.rosValue - a.rosValue).slice(0, 45)
  const hot = [...fas].sort((a, b) => b.form - a.form).slice(0, 15)
  const pool = [...new Map([...byValue, ...hot].map((p) => [p.id, p])).values()]
  const mine = me.team.playerIds.map((id) => L.players[id]).filter(Boolean)
  const drops = [...mine].sort((a, b) => a.tradeValue - b.tradeValue || a.rosValue - b.rosValue).slice(0, 3)
  const weeklyOf = (t: TeamProj) => (L.mode === 'points' ? t.points : t.lineup.reduce((s, l) => s + l.player.metric, 0))
  const out: WaiverPick[] = []
  for (const fa of pool) {
    let best: WaiverPick | null = null
    for (const d of drops.length ? drops : [null]) {
      const ids = me.team.playerIds.filter((id) => id !== d?.id).concat(fa.id)
      const myA = projectTeam(L, myId, ids)
      const after = projs.map((p) => (p.teamId === myId ? myA : p))
      const delta = winPct(L, myA, after) - me.win
      const upgrade = weeklyContribution(L, fa) - (d ? weeklyContribution(L, d) : 0)
      const pick = { player: fa, drop: d, delta, weekly: weeklyOf(myA) - weeklyOf(me.proj), upgrade }
      if (!best || delta > best.delta + 1e-4 || (Math.abs(delta - best.delta) <= 1e-4 && upgrade > best.upgrade)) best = pick
    }
    if (best) out.push(best)
  }
  // Win-rate gains first (pickups that crack your lineup), then the biggest weekly upgrade over the drop.
  const tier = (w: WaiverPick) => Math.round(w.delta * 1000) // 0.1-pt buckets
  return out.sort((a, b) => tier(b) - tier(a) || b.upgrade - a.upgrade).slice(0, 25)
}
