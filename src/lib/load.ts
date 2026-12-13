import { getGameLogs, getLeagueBundle, getMatchups, getState, getUniverse, avatarUrl, type SleeperLeague, type SleeperRoster } from './sleeper'
import { buildPlayers, valuate, detectMode, starterSlots, DEFAULT_SCORING, DEFAULT_SLOTS, type League, type Mode, type SeasonInfo, type Team } from './model'

export async function loadSleeperLeague(lg: SleeperLeague, myUserId: string) {
  const [{ league, rosters, users }, u] = await Promise.all([getLeagueBundle(lg.league_id), getUniverse(lg.season)])
  const rostered = new Set(rosters.flatMap((r) => r.players ?? []))
  const { players, refGames, weeksLeft } = buildPlayers(u, rostered)
  const userById = new Map(users.map((x) => [x.user_id, x]))
  const teams: Team[] = rosters.map((r) => {
    const usr = r.owner_id ? userById.get(r.owner_id) : undefined
    const s = r.settings ?? {}
    for (const id of r.players ?? []) if (players[id]) players[id].owner = r.roster_id
    return {
      id: r.roster_id,
      name: usr?.metadata?.team_name || usr?.display_name || `Team ${r.roster_id}`,
      owner: usr?.display_name ?? 'Unclaimed',
      avatar: avatarUrl(usr?.avatar ?? null),
      playerIds: (r.players ?? []).filter((id) => players[id]),
      record: s.wins != null ? `${s.wins}-${s.losses ?? 0}${s.ties ? `-${s.ties}` : ''}` : '',
    }
  })
  const scoring = Object.keys(league.scoring_settings ?? {}).length ? league.scoring_settings : DEFAULT_SCORING
  const mode = detectMode(league.scoring_settings)
  const slots = starterSlots(league.roster_positions ?? DEFAULT_SLOTS)
  const L: League = {
    id: league.league_id, name: league.name, season: league.season, isDemo: false,
    dynasty: league.settings?.type === 2, mode, detectedMode: mode, scoring,
    slots: slots.length ? slots : DEFAULT_SLOTS,
    rosterSize: (league.roster_positions ?? []).filter((p) => p !== 'IR' && p !== 'TAXI').length || 13,
    teams, players, replacement: null as never, weeksLeft, refGames,
    // Sleeper marks lock-in leagues with game_mode 1 (verify against your league; switchable in the UI).
    lock: league.settings?.game_mode === 1, detectedLock: league.settings?.game_mode === 1,
  }
  await Promise.all([attachLogs(L), attachSchedule(L, league, rosters).catch(() => undefined)])
  valuate(L)
  const me = rosters.find((r) => r.owner_id === myUserId)?.roster_id ?? teams[0]?.id
  return { league: L, myTeamId: me }
}

const DEMO_NAMES = [
  'Bucket Getters', 'Glass Cleaners', 'Corner Three Club', 'Pick & Pop Stars', 'Fast Break Fiends', 'Paint Protectors',
  'Euro Step Society', 'Full Court Press', 'Bench Mob', 'Moneyball Hoops', 'Dime Droppers', 'Triple Double Trouble',
]

export async function loadDemoLeague(season: string) {
  const u = await getUniverse(season)
  const { players, refGames, weeksLeft } = buildPlayers(u, new Set())
  const teams: Team[] = DEMO_NAMES.map((n, i) => ({ id: i + 1, name: n, owner: i === 0 ? 'You' : `Manager ${i + 1}`, avatar: null, playerIds: [], record: '' }))
  const L: League = {
    id: 'demo', name: 'Demo League', season, isDemo: true, dynasty: false, mode: 'points', detectedMode: 'points',
    scoring: DEFAULT_SCORING, slots: DEFAULT_SLOTS, rosterSize: 13, teams, players, replacement: null as never, weeksLeft, refGames,
    lock: false, detectedLock: false,
  }
  valuate(L)
  // Snake draft by value with a little noise so teams differ.
  let seed = 7
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const pool = Object.values(players).filter((p) => p.pos.length).sort((a, b) => b.tradeValue + rand() * 900 - (a.tradeValue + rand() * 900))
  for (let r = 0; r < 13; r++) {
    const order = r % 2 ? [...teams].reverse() : teams
    for (const t of order) {
      const p = pool.shift()
      if (!p) break
      p.owner = t.id
      t.playerIds.push(p.id)
    }
  }
  await attachLogs(L)
  valuate(L)
  L.sched = demoSchedule(teams.map((t) => t.id), Math.max(1, Math.round(weeksLeft)))
  return { league: L, myTeamId: 1 }
}

export function setMode(L: League, mode: Mode, lock = L.lock) {
  L.mode = mode
  L.lock = lock
  valuate(L)
}

export let onLogProgress: ((done: number, total: number) => void) | null = null
export const setLogProgress = (f: typeof onLogProgress) => (onLogProgress = f)

/** Game logs for everyone who matters: rostered players plus the top free agents by minutes. */
async function attachLogs(L: League) {
  const all = Object.values(L.players)
  const rostered = all.filter((p) => p.owner != null)
  const fas = all.filter((p) => p.owner == null && p.pos.length).sort((a, b) => b.min - a.min).slice(0, 60)
  const ids = [...rostered, ...fas].map((p) => p.id)
  const logs = await getGameLogs(L.season, ids, (d, t) => onLogProgress?.(d, t))
  for (const [id, g] of Object.entries(logs)) if (L.players[id]) L.players[id].logs = g
}

/** Remaining regular-season schedule, records and the in-progress week, for playoff odds. */
async function attachSchedule(L: League, league: SleeperLeague, rosters: SleeperRoster[]) {
  const st = league.settings ?? {}
  const playoffStart = st.playoff_week_start || 0
  const state = await getState()
  const current = Math.max(1, st.leg || state.leg || 1)
  const lastRegular = playoffStart ? playoffStart - 1 : current + Math.round(L.weeksLeft)
  if (current > lastRegular) return
  const weeksN = Array.from({ length: lastRegular - current + 1 }, (_, i) => current + i)
  const all = await Promise.all(weeksN.map((w) => getMatchups(league.league_id, w).catch(() => [])))
  const weeks = all.map((ms, i) => {
    const byMatch = new Map<number, number[]>()
    const points: Record<number, number> = {}
    for (const m of ms) {
      points[m.roster_id] = m.points ?? 0
      if (m.matchup_id == null) continue
      byMatch.set(m.matchup_id, [...(byMatch.get(m.matchup_id) ?? []), m.roster_id])
    }
    const games = [...byMatch.values()].filter((g) => g.length === 2).map((g) => [g[0], g[1]] as [number, number])
    return { week: weeksN[i], games, points }
  })
  const records: SeasonInfo['records'] = {}
  for (const r of rosters) {
    const x = r.settings as Record<string, number>
    records[r.roster_id] = { w: x.wins ?? 0, l: x.losses ?? 0, t: x.ties ?? 0, pf: (x.fpts ?? 0) + (x.fpts_decimal ?? 0) / 100 }
  }
  // Sleeper NBA weeks run Monday to Sunday; week 1 starts the Monday on or before opening night.
  const open = new Date(state.season_start_date + 'T00:00:00')
  const firstMonday = new Date(open.getTime() - ((open.getDay() + 6) % 7) * 864e5)
  const weekEnd = firstMonday.getTime() + current * 7 * 864e5
  const currentLeft = Math.min(1, Math.max(0, (weekEnd - Date.now()) / (7 * 864e5)))
  const playoffTeams = st.playoff_teams || 6
  L.sched = {
    currentWeek: current, playoffTeams, byes: playoffTeams === 6 ? 2 : playoffTeams === 12 ? 4 : 0,
    twoWeekRounds: st.playoff_round_type === 2, weeks, records, currentLeft,
  }
}

function demoSchedule(ids: number[], weeks: number): SeasonInfo {
  // Round-robin (circle method).
  const t = [...ids]
  const out: SeasonInfo['weeks'] = []
  for (let w = 0; w < weeks; w++) {
    const games: [number, number][] = []
    for (let i = 0; i < t.length / 2; i++) games.push([t[i], t[t.length - 1 - i]])
    out.push({ week: w + 1, games, points: {} })
    t.splice(1, 0, t.pop()!)
  }
  return {
    currentWeek: 0, playoffTeams: 6, byes: 2, twoWeekRounds: false, weeks: out, currentLeft: 0,
    records: Object.fromEntries(ids.map((id) => [id, { w: 0, l: 0, t: 0, pf: 0 }])),
  }
}
