import { useState, type FormEvent } from 'react'
import { getLeagues, getSeason, getUser, avatarUrl, type SleeperLeague, type SleeperUser } from '../lib/sleeper'
import { Card, Label, Logo, Spinner, TeamAvatar } from './ui'

export function Landing({ onPick, onDemo }: { onPick: (l: SleeperLeague, u: SleeperUser) => void; onDemo: (season: string) => void }) {
  const [name, setName] = useState(() => localStorage.getItem('sleeperUser') ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [found, setFound] = useState<{ user: SleeperUser; leagues: SleeperLeague[] } | null>(null)

  async function lookup(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true); setErr(''); setFound(null)
    try {
      const [user, season] = await Promise.all([getUser(name), getSeason()])
      const leagues = await getLeagues(user.user_id, season)
      localStorage.setItem('sleeperUser', name.trim())
      if (!leagues.length) throw new Error(`${user.display_name} has no NBA leagues for the ${season} season.`)
      if (leagues.length === 1) onPick(leagues[0], user)
      else setFound({ user, leagues })
    } catch (x) {
      setErr((x as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function demo() {
    setBusy(true)
    try { onDemo(await getSeason()) } catch (x) { setErr((x as Error).message); setBusy(false) }
  }

  return (
    <div className="relative min-h-full overflow-hidden">
      <div className="relative mx-auto flex max-w-xl flex-col items-center px-6 pt-24 pb-16 text-center">
        <div className="mb-8 flex items-center gap-2 rounded-full bg-ink-900 px-3 py-1 text-[13px] text-ink-300">
          <span className="h-1.5 w-1.5 rounded-full bg-good" /> Live NBA stats + projections
        </div>
        <Logo size={72} />
        <h1 className="mt-6 text-[56px] leading-none font-bold tracking-[-0.03em] text-white">HoopsLab</h1>
        <p className="mt-5 text-[19px] leading-snug text-ink-400">Sync your Sleeper fantasy basketball league. See who really has the best team, and which trades move your odds.</p>

        <Card className="mt-10 w-full p-6 text-left">
            <form onSubmit={lookup}>
              <Label className="mb-2">Sleeper username</Label>
              <div className="flex gap-2">
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. hoopsfan23"
                  autoFocus
                  className="min-w-0 flex-1 rounded-[10px] bg-ink-800 px-3 py-2 text-[15px] text-white outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-brand/70"
                />
                <button disabled={busy} className="rounded-full bg-white px-5 text-[15px] font-semibold text-black shadow-[0_6px_20px_rgba(0,0,0,0.3)] transition-colors hover:bg-white/90 disabled:opacity-60">
                  Sync
                </button>
              </div>
            </form>

          {busy && <div className="mt-5"><Spinner label="Syncing…" /></div>}
          {err && <div className="mt-4 rounded-lg bg-bad/10 px-3 py-2 text-sm text-bad">{err}</div>}

          {found && (
            <div className="mt-6">
              <div className="mb-3 text-sm text-ink-400">Pick a league</div>
              <div className="space-y-2">
                {found.leagues.map((l) => (
                  <button key={l.league_id} onClick={() => onPick(l, found.user)} className="flex w-full items-center gap-3 rounded-xl bg-ink-800 p-3 text-left transition-colors hover:bg-ink-700">
                    <TeamAvatar name={l.name} src={avatarUrl(l.avatar)} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-white">{l.name}</div>
                      <div className="text-xs text-ink-400">{l.total_rosters} teams · {l.settings?.type === 2 ? 'Dynasty' : l.settings?.type === 1 ? 'Keeper' : 'Redraft'}</div>
                    </div>
                    <span className="text-ink-400">→</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </Card>

        <button onClick={demo} disabled={busy} className="mt-6 text-[15px] text-brand hover:underline">
          No league handy? Try a demo league with real players →
        </button>
      </div>
    </div>
  )
}
