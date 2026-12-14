import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { CAT_LABEL, catsFor, evalMultiTrade, groupOf, packageValue, type League, type MultiTradeResult, type Player, type Standing, type TeamImpact } from '../lib/model'
import { Card, Delta, Headshot, InjuryTag, Label, TeamAvatar, Trend, cx, fmt, pct } from './ui'

/** give = players Team 1 sends; get = players Team 2 sends (from any teams); dest = where each sent player goes. */
export interface TradeDraft { leftId?: number | null; theirId?: number | null; give: string[]; get: string[]; dest?: Record<string, number> }

const GROUP_TAG = { guards: 'G', forwards: 'F', centers: 'C' } as const

export function TradeCalc({ league, standings, myTeamId, draft, setDraft }: {
  league: League; standings: Standing[]; myTeamId: number; draft: TradeDraft; setDraft: (d: TradeDraft) => void
}) {
  const leftId = draft.leftId ?? myTeamId
  const left = standings.find((s) => s.team.id === leftId)!
  const allTeams = [...standings].sort((a, b) => a.team.name.localeCompare(b.team.name))
  const teamName = (id: number | null) => standings.find((s) => s.team.id === id)?.team.name ?? ''

  // Position rank badges (G4, F12, C3) across the whole player pool, by value.
  const posRank = useMemo(() => {
    const m = new Map<string, string>()
    const counts = { guards: 0, forwards: 0, centers: 0 }
    for (const p of Object.values(league.players).sort((a, b) => b.tradeValue - a.tradeValue)) {
      const g = groupOf(p)
      m.set(p.id, `${GROUP_TAG[g]}${++counts[g]}`)
    }
    return m
  }, [league, standings])

  const leftPs = draft.give.map((id) => league.players[id])
  const rightPs = draft.get.map((id) => league.players[id])

  // Teams sending players to Team 1, biggest contributor first.
  const partners = useMemo(() => {
    const byTeam = new Map<number, number>()
    for (const p of rightPs) if (p.owner != null) byTeam.set(p.owner, (byTeam.get(p.owner) ?? 0) + p.tradeValue)
    return [...byTeam.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id)
  }, [draft.get, league]) // eslint-disable-line
  // Each player Team 1 sends goes to a partner; default to the biggest one.
  const dest = useMemo(() => {
    const d: Record<string, number> = {}
    for (const id of draft.give) {
      const want = draft.dest?.[id]
      if (want != null && partners.includes(want)) d[id] = want
      else if (partners.length) d[id] = partners[0]
    }
    return d
  }, [draft.give, draft.dest, partners])

  const result = useMemo(
    () => (draft.give.length || draft.get.length ? evalMultiTrade(league, standings, leftId, draft.give, draft.get, dest) : null),
    [league, standings, leftId, draft.give, draft.get, dest],
  )

  const rawL = leftPs.reduce((s, p) => s + p.tradeValue, 0)
  const rawR = rightPs.reduce((s, p) => s + p.tradeValue, 0)
  // Consolidation: N role players are worth less than their sum (roster spots, stars win weeks).
  const lossL = rawL - packageValue(leftPs)
  const lossR = rawR - packageValue(rightPs)
  const both = leftPs.length > 0 && rightPs.length > 0
  const adjL = both ? Math.max(0, lossR - lossL) : 0
  const adjR = both ? Math.max(0, lossL - lossR) : 0
  const totL = rawL + adjL
  const totR = rawR + adjR

  const set = (patch: Partial<TradeDraft>) => setDraft({ ...draft, leftId, ...patch })
  const toggle = (side: 'give' | 'get', id: string, on: boolean) =>
    set({ [side]: on ? (draft[side].includes(id) ? draft[side] : [...draft[side], id]) : draft[side].filter((x) => x !== id) })
  const otherIds = allTeams.filter((t) => t.team.id !== leftId).flatMap((t) => t.team.playerIds)

  return (
    <div className="space-y-6">
      <Card className="p-3 sm:p-6 md:p-8">
        {/* Always side by side (phones included) so one screenshot shows the whole trade. */}
        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2.5 sm:gap-6 lg:gap-8">
          <Side
            title="Team 1"
            subtitle={
              <TeamSelect value={leftId} teams={allTeams} onChange={(id) => setDraft({ leftId: id, give: [], get: draft.get.filter((g) => league.players[g]?.owner !== id), dest: {} })} />
            }
            league={league}
            posRank={posRank}
            search={<PlayerSearch league={league} candidates={left.team.playerIds} exclude={draft.give} placeholder="Add a player" onPick={(p) => toggle('give', p.id, true)} />}
            players={leftPs}
            adj={adjL}
            total={totL}
            onRemove={(id) => toggle('give', id, false)}
            extra={(p) =>
              partners.length > 1 ? (
                <select
                  value={dest[p.id]}
                  onChange={(e) => set({ dest: { ...dest, [p.id]: Number(e.target.value) } })}
                  title="Which team gets this player"
                  className="max-w-[9rem] truncate rounded-md bg-ink-700 px-1.5 py-0.5 text-[11px] text-ink-300 outline-none"
                >
                  {partners.map((t) => <option key={t} value={t}>→ {teamName(t)}</option>)}
                </select>
              ) : partners.length === 1 ? <span className="truncate text-[11px] text-ink-400">→ {teamName(partners[0])}</span> : null
            }
          />
          <Side
            title="Team 2"
            subtitle={
              <div className="flex min-h-9 flex-wrap items-center gap-1.5 text-[12px] text-ink-400 sm:text-sm">
                {partners.length === 0 ? <span>Any team<span className="hidden sm:inline">: 3-team trades work too</span></span> : partners.map((t) => {
                  const s = standings.find((x) => x.team.id === t)!
                  return (
                    <span key={t} className="flex min-w-0 max-w-full items-center gap-1.5 rounded-full bg-ink-800 py-0.5 pr-2.5 pl-0.5 text-ink-100">
                      <TeamAvatar name={s.team.name} src={s.team.avatar} size={20} /> <span className="truncate">{s.team.name}</span>
                    </span>
                  )
                })}
              </div>
            }
            league={league}
            posRank={posRank}
            search={
              <PlayerSearch
                league={league}
                candidates={otherIds}
                exclude={draft.get}
                ownerName={(p) => teamName(p.owner)}
                placeholder="Add from any team"
                align="right"
                onPick={(p) => toggle('get', p.id, true)}
              />
            }
            players={rightPs}
            adj={adjR}
            total={totR}
            onRemove={(id) => toggle('get', id, false)}
            extra={(p) => <span className="truncate text-[11px] text-ink-400">from {teamName(p.owner)}</span>}
          />
        </div>

        {(leftPs.length > 0 || rightPs.length > 0) && <Favors leftName={left.team.name} totL={totL} totR={totR} />}
      </Card>

      {result ? (
        <Impact league={league} r={result} teamName={teamName} onClear={() => set({ give: [], get: [], dest: {} })} />
      ) : (
        <p className="text-center text-sm text-ink-400">Type a name and press Enter. Team 2 can take players from several teams for a 3-team trade.</p>
      )}
    </div>
  )
}

function TeamSelect({ value, teams, onChange }: { value: number; teams: Standing[]; onChange: (id: number) => void }) {
  return (
    <div className="relative inline-flex max-w-full items-center">
      <select
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="max-w-full cursor-pointer appearance-none truncate bg-transparent pr-6 text-[14px] font-medium text-ink-100 outline-none [field-sizing:content] sm:text-base"
      >
        {teams.map((t) => <option key={t.team.id} value={t.team.id}>{t.team.name}</option>)}
      </select>
      <svg className="pointer-events-none absolute right-0.5 text-brand" width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2.5 4.5 6 8l3.5-3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </div>
  )
}

function Side({ title, subtitle, league, posRank, search, players, adj, total, onRemove, extra }: {
  title: string; subtitle: ReactNode; league: League; posRank: Map<string, string>; search: ReactNode
  players: Player[]; adj: number; total: number; onRemove: (id: string) => void; extra: (p: Player) => ReactNode
}) {
  const lock = league.mode === 'points' && league.lock
  // Tablet rows skip Age (columns are narrower side by side); desktop shows everything.
  const cols = lock ? 'grid-cols-[minmax(0,1fr)_2.5rem_3.75rem_1.5rem] lg:grid-cols-[minmax(0,1fr)_3rem_3rem_4.5rem_1.75rem]' : 'grid-cols-[minmax(0,1fr)_3.75rem_1.5rem] lg:grid-cols-[minmax(0,1fr)_3rem_4.5rem_1.75rem]'
  return (
    <div className="flex min-w-0 flex-col">
      <div className="text-lg font-semibold tracking-tight text-white sm:text-2xl">{title}</div>
      <div className="mt-0.5 mb-2.5 min-h-8 min-w-0 sm:mt-1 sm:mb-3 sm:min-h-9">{subtitle}</div>
      {search}

      {/* Phones: compact cards so both teams fit side by side. */}
      <div className="mt-3 space-y-1.5 sm:hidden">
        {players.length === 0 && <div className="grid h-20 place-items-center rounded-xl bg-ink-850 text-[12px] text-ink-600">No players</div>}
        {players.map((p) => (
          <div key={p.id} className="relative rounded-xl bg-ink-800 p-2 pr-6">
            <div className="flex items-start gap-2">
              <Headshot p={p} size={28} />
              <div className="min-w-0 flex-1">
                <div className="line-clamp-2 text-[12.5px] leading-tight font-semibold text-white">{p.name}</div>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <span className="rounded-full bg-ink-700 px-1.5 py-px text-[9.5px] font-semibold text-ink-300">{posRank.get(p.id)}</span>
                  <InjuryTag s={p.injury} />
                </div>
              </div>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-1">
              <Trend v={p.valueChange} />
              <span className="text-[14px] font-semibold tabular-nums text-white">{p.tradeValue.toLocaleString()}</span>
            </div>
            <div className="mt-1 flex min-w-0 [&_select]:w-full [&_select]:max-w-none">{extra(p)}</div>
            <button onClick={() => onRemove(p.id)} aria-label={`Remove ${p.name}`} className="absolute top-1.5 right-1.5 grid h-5 w-5 place-items-center rounded-full bg-ink-700 text-[10px] text-ink-300">✕</button>
          </div>
        ))}
        {adj > 0 && (
          <div className="flex items-center justify-between rounded-xl bg-ink-850 px-2 py-1.5 text-[11.5px]" title="Two good players are worth less than their sum, so the side sending fewer players gets this bump.">
            <span className="text-ink-300">Consolidation</span>
            <span className="font-semibold tabular-nums text-ink-100">+{Math.round(adj).toLocaleString()}</span>
          </div>
        )}
        <div className="flex items-baseline justify-between border-t border-white/10 px-1 pt-2.5">
          <span className="text-[12px] font-medium text-ink-300">Total</span>
          <span className="text-lg font-bold tabular-nums text-white">{Math.round(total).toLocaleString()}</span>
        </div>
      </div>

      {/* Tablet and up: full table rows. */}
      <div className="hidden sm:block">
      <div className={cx('mt-5 grid items-center gap-2 px-3 pb-2', cols)}>
        <Label>Sends</Label>
        <Label className="hidden text-right lg:block">Age</Label>
        {lock && <Label className="text-right">Ceil</Label>}
        <Label className="text-right">Value</Label>
        <span />
      </div>
      <div className="min-h-[132px] space-y-1.5">
        {players.length === 0 && (
          <div className="grid h-[132px] place-items-center rounded-xl bg-ink-850 text-sm text-ink-600">No players added</div>
        )}
        {players.map((p) => (
          <div key={p.id} className={cx('grid items-center gap-2 rounded-xl bg-ink-800 px-3 py-2.5', cols)}>
            <div className="flex min-w-0 items-center gap-2.5">
              <Headshot p={p} size={30} />
              <div className="min-w-0">
                <div className="truncate font-semibold text-white">{p.name}</div>
                <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
                  <span className="shrink-0 rounded-full bg-ink-700 px-1.5 py-px text-[10px] font-semibold text-ink-300">{posRank.get(p.id)}</span>
                  <InjuryTag s={p.injury} />
                  <Trend v={p.valueChange} />
                  {extra(p)}
                </div>
              </div>
            </div>
            <span className="hidden text-right text-sm tabular-nums text-ink-300 lg:block">{p.age ?? '—'}</span>
            {lock && <span className="text-right text-sm tabular-nums text-ink-300">{p.ceiling.toFixed(0)}</span>}
            <span className="text-right text-sm font-semibold tabular-nums text-white">{p.tradeValue.toLocaleString()}</span>
            <button onClick={() => onRemove(p.id)} title="Remove" className="grid h-6 w-6 place-items-center rounded-full bg-ink-700 text-xs text-ink-300 transition-colors hover:bg-bad hover:text-white">✕</button>
          </div>
        ))}
        {adj > 0 && (
          <div
            title="Two good players are worth less than their sum: the team getting more players has to drop someone, and stars win weeks. The side sending fewer players gets this bump."
            className={cx('grid items-center gap-2 rounded-xl bg-ink-850 px-3 py-2 text-sm', cols)}
          >
            <span className="text-ink-300">Consolidation <span className="hidden lg:inline">adjustment </span><span className="text-ink-600">ⓘ</span></span>
            <span className="hidden lg:block" />
            {lock && <span />}
            <span className="text-right font-semibold tabular-nums text-ink-100">+{Math.round(adj).toLocaleString()}</span>
            <span />
          </div>
        )}
      </div>
      <div className={cx('mt-4 grid items-center gap-2 border-t border-white/10 px-3 pt-4', cols)}>
        <span className="font-medium text-white">Total value</span>
        <span className="hidden lg:block" />
        {lock && <span />}
        <span className="text-right text-lg font-semibold tabular-nums text-white">{Math.round(total).toLocaleString()}</span>
        <span />
      </div>
      </div>
    </div>
  )
}

function Favors({ leftName, totL, totR }: { leftName: string; totL: number; totR: number }) {
  const diff = Math.abs(totR - totL)
  const fair = diff < 0.05 * Math.max(totL, totR, 1)
  // Each column is what that side sends, so the side receiving the richer column wins on value.
  const winner = totR > totL ? `Team 1 (${leftName})` : 'Team 2'
  return (
    <div className="mt-8 flex flex-col items-center">
      <div className={cx('flex items-center gap-3 rounded-full px-6 py-2.5', fair ? 'bg-good/15' : 'bg-brand/15')}>
        {!fair && totR > totL && <span className="text-lg text-brand">←</span>}
        <span className={cx('text-lg', fair ? 'text-good' : 'text-ink-100')}>
          {fair ? 'Fair trade' : <>Favors <b className="text-white">{winner}</b> by <b className="text-brand">{Math.round(diff).toLocaleString()}</b></>}
        </span>
        {!fair && totL > totR && <span className="text-lg text-brand">→</span>}
      </div>
      <div className="mt-2 text-[11px] text-ink-600">Value only. The breakdown below shows what the trade does to every team involved.</div>
    </div>
  )
}

function Impact({ league, r, teamName, onClear }: { league: League; r: MultiTradeResult; teamName: (id: number) => string; onClear: () => void }) {
  const myD = r.me.winAfter - r.me.winBefore
  const cats = catsFor(league.mode)
  const lock = league.mode === 'points' && league.lock
  const t1 = teamName(r.me.teamId)
  const verdict = myD > 0.005 ? (r.others.every((o) => o.winAfter >= o.winBefore) ? 'Win-win: every team gets better' : `${t1} gets better`) : myD < -0.005 ? `${t1} gets worse` : `Roughly neutral for ${t1}`
  const tone = myD > 0.005 ? 'text-good' : myD < -0.005 ? 'text-bad' : 'text-white'
  const edge = (r.getValue - r.giveValue) / Math.max(1, r.getValue, r.giveValue)
  const mEdge = (r.getMkt - r.giveMkt) / Math.max(1, r.getMkt, r.giveMkt)
  const empty = r.others.filter((o) => o.gets.length === 0)
  return (
    <Card className="overflow-hidden" hot={myD > 0.005}>
      <div className="p-6">
        <div className="flex items-center justify-between">
          <Label>Projected impact{r.others.length > 1 ? ` · ${r.others.length + 1}-team trade` : ''}</Label>
          <button onClick={onClear} className="text-[10.5px] text-ink-400 hover:text-ink-100">Clear trade ✕</button>
        </div>
        <div className={cx('mt-1.5 text-3xl font-semibold tracking-tight', tone)}>{verdict}</div>
        <div className={cx('mt-5 grid gap-4', r.others.length >= 2 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
          <Odds label={`${t1} (Team 1)`} t={r.me} />
          {r.others.map((o) => <Odds key={o.teamId} label={teamName(o.teamId)} t={o} />)}
        </div>
        {empty.length > 0 && (
          <div className="mt-3 text-[12.5px] text-amber-300">
            {empty.map((o) => teamName(o.teamId)).join(', ')} {empty.length > 1 ? 'receive' : 'receives'} nothing yet. Add a Team 1 player and send it their way.
          </div>
        )}
        {lock && Math.abs(edge - mEdge) > 0.08 && (
          <div className="mt-4 rounded-xl bg-violet/10 px-3 py-2 text-[12.5px] text-ink-300">
            <span className="text-[10px] text-violet">Ceiling check </span>
            {edge > mEdge
              ? `${t1} gains ceiling that average-based values don't show, so the other side may see this as fairer than it is.`
              : `Team 2 gets ceiling that average-based values don't show.`}
          </div>
        )}
      </div>
      <div className="border-t border-white/[0.08] bg-transparent px-6 py-4">
        <Label className="mb-2.5">Change to {t1}'s weekly output</Label>
        <div className="flex flex-wrap gap-2">
          {league.mode === 'points' ? (
            <Chip label={lock ? 'Locked pts / wk' : 'Fantasy pts / wk'} v={r.me.after.points - r.me.before.points} />
          ) : (
            cats.map((c) => {
              const d = r.me.after.weekly[c] - r.me.before.weekly[c]
              const isPct = c === 'fg' || c === 'ft'
              return <Chip key={c} label={CAT_LABEL[c]} v={isPct ? d * 100 : d} digits={isPct ? 2 : 1} suffix={isPct ? '%' : ''} invert={c === 'to'} />
            })
          )}
        </div>
      </div>
    </Card>
  )
}

function Odds({ label, t }: { label: string; t: TeamImpact }) {
  return (
    <div className="rounded-xl bg-ink-800 p-4">
      <Label className="truncate">{label} win rate</Label>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span className="text-2xl font-semibold tabular-nums text-white">{pct(t.winAfter, 1)}</span>
        <Delta v={(t.winAfter - t.winBefore) * 100} suffix=" pts" className="text-sm" />
      </div>
      <div className="text-[11px] text-ink-400">was {pct(t.winBefore, 1)} · Rank #{t.rankBefore} → #{t.rankAfter}</div>
    </div>
  )
}

function Chip({ label, v, digits = 1, suffix = '', invert }: { label: string; v: number; digits?: number; suffix?: string; invert?: boolean }) {
  const good = invert ? v < 0 : v > 0
  const neutral = Math.abs(v) < Math.pow(10, -digits) / 2
  return (
    <div className={cx('flex items-center gap-2 rounded-full px-3 py-1.5 text-sm', neutral ? 'bg-ink-800' : good ? 'bg-good/15' : 'bg-bad/15')}>
      <span className="text-[11px] text-ink-300">{label}</span>
      <Delta v={v} digits={digits} suffix={suffix} invert={invert} />
    </div>
  )
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[.'’-]/g, '').toLowerCase()

export function PlayerSearch({ league, candidates, exclude, onPick, placeholder, ownerName, align = 'left' }: {
  league: League; candidates: string[]; exclude: string[]; onPick: (p: Player) => void; placeholder: string; ownerName?: (p: Player) => string; align?: 'left' | 'right'
}) {
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)
  const [focus, setFocus] = useState(false)
  const [browse, setBrowse] = useState(false) // empty box + click: list the roster
  const ref = useRef<HTMLInputElement>(null)
  const pool = useMemo(() => candidates.map((id) => league.players[id]).filter(Boolean).map((p) => ({ p, n: norm(p.name) })), [candidates, league])
  const matches = useMemo(() => {
    const n = norm(q.trim())
    const base = pool.filter((x) => !exclude.includes(x.p.id))
    // Empty box on your own roster: show your players by value, so you can just click.
    if (!n) return browse && !ownerName ? [...base].sort((a, b) => b.p.tradeValue - a.p.tradeValue).slice(0, 8).map((x) => x.p) : []
    const toks = n.split(/\s+/)
    return base
      .filter((x) => toks.every((t) => x.n.includes(t)))
      .map((x) => ({ ...x, s: (x.n.startsWith(n) ? 2 : 0) + (x.n.split(' ').some((w) => w.startsWith(toks[0])) ? 1 : 0) }))
      .sort((a, b) => b.s - a.s || b.p.tradeValue - a.p.tradeValue)
      .slice(0, 8)
      .map((x) => x.p)
  }, [q, pool, exclude, browse, ownerName])

  const pick = (p: Player) => { onPick(p); setQ(''); setHi(0); setBrowse(false); ref.current?.focus() }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, matches.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)) }
    else if (e.key === 'Enter' && matches[hi]) { e.preventDefault(); pick(matches[hi]) }
    else if (e.key === 'Escape') { setQ(''); setBrowse(false); ref.current?.blur() }
  }

  return (
    <div className="relative">
      <div className={cx('flex items-center gap-2 rounded-[10px] bg-ink-800 px-3 transition-shadow', focus && 'ring-2 ring-brand/70')}>
        <input
          ref={ref}
          value={q}
          onChange={(e) => { setQ(e.target.value); setHi(0) }}
          onKeyDown={onKey}
          onFocus={() => setFocus(true)}
          onMouseDown={() => setBrowse(true)}
          onBlur={() => setTimeout(() => { setFocus(false); setBrowse(false) }, 120)}
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent py-2.5 text-[15px] text-white outline-none placeholder:text-ink-400"
        />
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" className="text-ink-400"><circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" /><path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
      </div>
      {focus && matches.length > 0 && (
        <div className={cx('absolute top-full z-30 bg-[#2a3038] mt-1.5 w-[min(20rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl p-1 shadow-[0_16px_48px_rgba(0,0,0,0.75)] ring-1 ring-white/15 sm:inset-x-0 sm:w-auto', align === 'right' ? 'right-0' : 'left-0')}>
          {matches.map((p, i) => (
            <button
              key={p.id}
              onMouseDown={(e) => { e.preventDefault(); pick(p) }}
              onMouseEnter={() => setHi(i)}
              className={cx('flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left', i === hi ? 'bg-white/10' : '')}
            >
              <Headshot p={p} size={30} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 truncate text-sm font-medium text-white">{p.name} <InjuryTag s={p.injury} /></div>
                <div className="truncate text-[11px] text-ink-400">{p.nbaTeam} · {p.pos.join('/')}{ownerName ? ` · ${ownerName(p)}` : ''} · {fmt(league.mode === 'points' ? p.fpg : p.metric, 1)}</div>
              </div>
              <span className="text-sm font-semibold text-ink-100">{p.tradeValue.toLocaleString()}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
