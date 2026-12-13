// Sleeper public API client (no auth, CORS-enabled).
const APP = 'https://api.sleeper.app/v1'
const COM = 'https://api.sleeper.com'

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Sleeper request failed (${res.status})`)
  const data = await res.json()
  return data as T
}

export interface SleeperUser { user_id: string; username: string; display_name: string; avatar: string | null }
export interface SleeperLeague {
  league_id: string
  name: string
  season: string
  avatar: string | null
  total_rosters: number
  roster_positions: string[]
  scoring_settings: Record<string, number>
  settings: Record<string, number>
  status: string
}
export interface SleeperRoster {
  roster_id: number
  owner_id: string | null
  players: string[] | null
  starters: string[] | null
  reserve: string[] | null
  settings: { wins?: number; losses?: number; ties?: number; fpts?: number }
}
export interface SleeperLeagueUser { user_id: string; display_name: string; avatar: string | null; metadata?: { team_name?: string } }
export interface SleeperPlayerInfo {
  player_id: string
  first_name: string
  last_name: string
  team: string | null
  fantasy_positions: string[] | null
  injury_status: string | null
  age: number | null
  active: boolean
  status: string | null
}
export interface StatRow { player_id: string; stats: Record<string, number> }
export interface ScheduleGame { status: string; date: string; home: { team: string }; away: { team: string } }

export const avatarUrl = (id: string | null) => (id ? `https://sleepercdn.com/avatars/thumbs/${id}` : null)
export const headshotUrl = (pid: string) => `https://sleepercdn.com/content/nba/players/${pid}.jpg`

export async function getSeason(): Promise<string> {
  const s = await get<{ league_season: string; season: string }>(`${APP}/state/nba`)
  return s.league_season || s.season
}

export async function getUser(username: string): Promise<SleeperUser> {
  const u = await get<SleeperUser | null>(`${APP}/user/${encodeURIComponent(username.trim())}`)
  if (!u) throw new Error(`No Sleeper user named "${username}"`)
  return u
}

export const getLeagues = (userId: string, season: string) =>
  get<SleeperLeague[]>(`${APP}/user/${userId}/leagues/nba/${season}`)

export async function getLeagueBundle(leagueId: string) {
  const [league, rosters, users] = await Promise.all([
    get<SleeperLeague>(`${APP}/league/${leagueId}`),
    get<SleeperRoster[]>(`${APP}/league/${leagueId}/rosters`),
    get<SleeperLeagueUser[]>(`${APP}/league/${leagueId}/users`),
  ])
  return { league, rosters, users }
}

// Season-wide data is shared across leagues; cache per page load.
let universeP: Promise<Universe> | null = null
export interface Universe {
  season: string
  players: Record<string, SleeperPlayerInfo>
  stats: Record<string, Record<string, number>> // season totals
  proj: Record<string, Record<string, number>> // per-game projections
  schedule: ScheduleGame[]
}

export function getUniverse(season: string): Promise<Universe> {
  if (!universeP) {
    universeP = (async () => {
      const [players, stats, proj, schedule] = await Promise.all([
        get<Record<string, SleeperPlayerInfo>>(`${APP}/players/nba`),
        get<StatRow[]>(`${COM}/stats/nba/${season}?season_type=regular`),
        get<StatRow[]>(`${COM}/projections/nba/${season}?season_type=regular`),
        get<ScheduleGame[]>(`${COM}/schedule/nba/regular/${season}`).catch(() => [] as ScheduleGame[]),
      ])
      const toMap = (rows: StatRow[]) => Object.fromEntries(rows.filter((r) => r.stats && Object.keys(r.stats).length).map((r) => [r.player_id, r.stats]))
      return { season, players, stats: toMap(stats), proj: toMap(proj), schedule }
    })()
    universeP.catch(() => (universeP = null))
  }
  return universeP
}

// ---------- per-game logs (for ceiling / lock-in modelling) ----------
export type GameLine = Record<string, number> // stat keys, plus `day` (days since epoch)
const LOG_KEYS = ['pts', 'reb', 'ast', 'stl', 'blk', 'to', 'tpm', 'dd', 'td', 'tf', 'ff', 'bonus_pt_40p', 'bonus_pt_50p', 'bonus_reb_20p', 'bonus_ast_15p', 'fgm', 'fga', 'ftm', 'fta', 'min']
const logMem = new Map<string, GameLine[]>()

function cacheKey(season: string) {
  return `hl-logs2:${season}:${new Date().toISOString().slice(0, 10)}`
}

export async function getGameLogs(season: string, ids: string[], onProgress?: (done: number, total: number) => void) {
  const key = cacheKey(season)
  if (!logMem.size) {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, GameLine[]>
      for (const [k, v] of Object.entries(saved)) logMem.set(k, v)
    } catch { /* ignore bad cache */ }
  }
  const todo = ids.filter((id) => !logMem.has(id))
  let done = ids.length - todo.length
  onProgress?.(done, ids.length)
  const worker = async () => {
    while (todo.length) {
      const id = todo.pop()!
      try {
        const weeks = await get<Record<string, { date?: string | null; stats?: Record<string, number> }[]>>(
          `${COM}/stats/nba/player/${id}?season_type=regular&season=${season}&grouping=week`,
        )
        const games: GameLine[] = []
        for (const wk of Object.values(weeks ?? {})) {
          if (!Array.isArray(wk)) continue
          for (const g of wk) {
            const s = g?.stats
            if (!s || !((s.min ?? 0) > 0 || s.pts != null)) continue
            const line: GameLine = {}
            for (const k of LOG_KEYS) if (s[k]) line[k] = s[k]
            // Game date as a day number, for recent-form and week-over-week value changes.
            if (g.date) line.day = Math.floor(Date.parse(g.date + 'T12:00:00Z') / 864e5)
            games.push(line)
          }
        }
        logMem.set(id, games)
      } catch {
        logMem.set(id, [])
      }
      onProgress?.(++done, ids.length)
    }
  }
  await Promise.all(Array.from({ length: 16 }, worker))
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k?.startsWith('hl-logs') && k !== key) localStorage.removeItem(k)
    }
    localStorage.setItem(key, JSON.stringify(Object.fromEntries(logMem)))
  } catch { /* quota: fine, memory cache still works */ }
  return Object.fromEntries(ids.map((id) => [id, logMem.get(id) ?? []]))
}

// ---------- schedule (for playoff odds) ----------
export interface SleeperMatchup { roster_id: number; matchup_id: number | null; points: number | null }
export const getMatchups = (leagueId: string, week: number) => get<SleeperMatchup[]>(`${APP}/league/${leagueId}/matchups/${week}`)
export const getState = () => get<{ season_start_date: string; league_season: string; leg: number }>(`${APP}/state/nba`)
