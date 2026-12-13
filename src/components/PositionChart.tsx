import { useMemo, useState, type ReactNode } from 'react'
import { GROUP_LABEL, positionStrength, type Group, type League, type Player, type Standing } from '../lib/model'
import { Card, Label, Segmented, cx, fmt, useWidth } from './ui'

// Categorical slots 1-3 of the reference palette (dark steps), validated on this app's surface.
const COLOR: Record<Group, string> = { guards: '#338ced', forwards: '#e76624', centers: '#00a888' }
const GROUPS: Group[] = ['guards', 'forwards', 'centers']

interface TeamRow {
  s: Standing
  g: Record<Group, { value: number; players: Player[] }>
  total: number
}

export function PositionChart({ league, standings, myTeamId }: { league: League; standings: Standing[]; myTeamId: number }) {
  const unit = league.mode !== 'points' ? 'z / wk' : league.lock ? 'locked pts / wk' : 'pts / wk'
  const digits = league.mode !== 'points' ? 1 : 0

  const rows: TeamRow[] = useMemo(
    () =>
      standings.map((s) => {
        const g = positionStrength(league, s)
        return { s, g, total: g.guards.value + g.forwards.value + g.centers.value }
      }),
    [league, standings],
  )

  return (
    <StackedRankings rows={rows} myTeamId={myTeamId} unit={unit} digits={digits} />
  )
}

/* ---------------- stacked bar power rankings ---------------- */

type SortKey = 'total' | Group

function StackedRankings({ rows, myTeamId, unit, digits }: { rows: TeamRow[]; myTeamId: number; unit: string; digits: number }) {
  const [sort, setSort] = useState<SortKey>('total')
  const [tip, setTip] = useState<{ x: number; y: number; body: ReactNode } | null>(null)
  const order: Group[] = sort === 'total' ? GROUPS : [sort, ...GROUPS.filter((g) => g !== sort)]
  const sorted = [...rows].sort((a, b) => (sort === 'total' ? b.total - a.total : b.g[sort].value - a.g[sort].value))
  const max = Math.max(...rows.map((r) => r.total), 1)
  const step = niceStep(max / 4)
  const axisMax = Math.ceil(max / step) * step

  const [box, boxW] = useWidth<HTMLDivElement>()
  const narrow = boxW < 480
  const W = Math.max(260, boxW), LBL = narrow ? 92 : 150, RIGHT = narrow ? 40 : 56, ROW = narrow ? 32 : 34, TOP = 8, BAR = narrow ? 18 : 20
  const H = TOP + sorted.length * ROW + 26
  const x = (v: number) => LBL + (v / axisMax) * (W - LBL - RIGHT)

  return (
    <Card className="p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Label>Power rankings</Label>
          <h2 className="mt-1 text-xl font-semibold tracking-tight text-white">Starting lineup strength</h2>
          <p className="mt-1 text-sm text-ink-400">Each bar is a team's weekly output ({unit}), split by position.</p>
        </div>
        <Segmented
          value={sort}
          onChange={setSort}
          options={[{ value: 'total', label: 'Total' }, ...GROUPS.map((g) => ({ value: g, label: GROUP_LABEL[g] }))]}
        />
      </div>

      <div className="mt-4 flex items-center gap-5 text-xs text-ink-300">
        {GROUPS.map((g) => (
          <span key={g} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: COLOR[g] }} />
            {GROUP_LABEL[g]}
          </span>
        ))}
      </div>

      <div ref={box} className="relative mt-3 rounded-2xl bg-[#15181d] p-2 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] sm:p-3" onMouseLeave={() => setTip(null)}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block" role="img" aria-label="Weekly lineup strength by team, split into guards, forwards and centers">
          {Array.from({ length: Math.round(axisMax / step) + 1 }, (_, i) => i * step).map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={TOP} y2={H - 22} stroke="rgb(255 255 255 / .06)" />
              <text x={x(t)} y={H - 6} textAnchor="middle" className="fill-ink-400 text-[10.5px]">{fmt(t, 0)}</text>
            </g>
          ))}
          {sorted.map((r, i) => {
            const y = TOP + i * ROW + (ROW - BAR) / 2
            const me = r.s.team.id === myTeamId
            let acc = 0
            return (
              <g key={r.s.team.id}>
                {me && <rect x={0} y={TOP + i * ROW + 1} width={W} height={ROW - 2} rx={6} fill="rgb(255 255 255 / .05)" />}
                <text x={LBL - 12} y={y + BAR / 2 + 4} textAnchor="end" className={cx('text-[12.5px]', me ? 'fill-white font-semibold' : 'fill-ink-300')}>
                  {truncate(r.s.team.name, narrow ? 11 : 18)}
                </text>
                {order.map((g, gi) => {
                  const v = Math.max(0, r.g[g].value)
                  const x0 = x(acc), x1 = x(acc + v)
                  acc += v
                  const last = gi === order.length - 1
                  const w = Math.max(0, x1 - x0 - (last ? 0 : 2)) // 2px surface gap between segments
                  return (
                    <rect
                      key={g}
                      x={x0}
                      y={y}
                      width={w}
                      height={BAR}
                      rx={3}
                      fill={COLOR[g]}
                      opacity={sort === 'total' || g === sort ? 1 : 0.35}
                      className="cursor-pointer transition-opacity"
                      onMouseMove={(e) => {
                        const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect()
                        setTip({
                          x: e.clientX - box.left,
                          y: e.clientY - box.top,
                          body: (
                            <>
                              <div className="text-sm font-medium text-white">{r.s.team.name}</div>
                              <div className="mt-1 flex items-center justify-between gap-4 text-xs">
                                <span className="flex items-center gap-1.5 text-ink-300"><span className="h-2 w-2 rounded-sm" style={{ background: COLOR[g] }} />{GROUP_LABEL[g]}</span>
                                <span className="font-semibold text-white">{fmt(r.g[g].value, digits)}</span>
                              </div>
                              <div className="mt-1.5 text-[11px] text-ink-400">{r.g[g].players.map((p) => p.name).join(' · ') || 'Waiver-level fill-in'}</div>
                            </>
                          ),
                        })
                      }}
                    />
                  )
                })}
                <text x={x(acc) + 8} y={y + BAR / 2 + 4} className="fill-ink-100 text-[11.5px] font-semibold">
                  {fmt(sort === 'total' ? r.total : r.g[sort].value, digits)}
                </text>
                {me && !narrow && <text x={6} y={y + BAR / 2 + 4} className="fill-brand text-[9.5px] font-bold">YOU</text>}
              </g>
            )
          })}
        </svg>
        {tip && (
          <div className="pointer-events-none absolute z-20 w-64 rounded-xl border border-white/15 bg-ink-900/95 p-3 shadow-2xl backdrop-blur-xl" style={{ left: Math.max(0, Math.min(tip.x + 14, W - 256)), top: tip.y + 14 }}>
            {tip.body}
          </div>
        )}
      </div>
    </Card>
  )
}

/* ---------------- helpers ---------------- */

function niceStep(raw: number) {
  const p = Math.pow(10, Math.floor(Math.log10(raw)))
  const n = raw / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p
}
const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
