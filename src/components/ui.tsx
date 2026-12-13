import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { headshotUrl } from '../lib/sleeper'
import type { Player } from '../lib/model'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')
export const pct = (x: number, d = 0) => `${(x * 100).toFixed(d)}%`
export const fmt = (x: number, d = 1) => x.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d })

export function Card({ children, className, hot }: { children: ReactNode; className?: string; hot?: boolean }) {
  return <div className={cx('panel', hot && 'panel-hot', className)}>{children}</div>
}

export function Label({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('hud-label', className)}>{children}</div>
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex pill-track rounded-full p-1">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            'rounded-full px-3.5 py-1 text-[13px] font-medium transition-all',
            value === o.value ? 'bg-white text-black shadow-[0_4px_14px_rgba(0,0,0,0.25)]' : 'text-ink-100/90 hover:text-white',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function TeamAvatar({ name, src, size = 36 }: { name: string; src: string | null; size?: number }) {
  const initials = name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360
  return src ? (
    <img src={src} width={size} height={size} style={{ width: size, height: size }} className="shrink-0 rounded-full object-cover" alt="" />
  ) : (
    <div
      style={{ width: size, height: size, background: `linear-gradient(180deg, hsl(${h} 45% 55%), hsl(${h} 45% 40%))` }}
      className="grid shrink-0 place-items-center rounded-full text-[11px] font-semibold text-white"
    >
      {initials}
    </div>
  )
}

export function Headshot({ p, size = 36 }: { p: Player; size?: number }) {
  return (
    <div style={{ width: size, height: size }} className="shrink-0 overflow-hidden rounded-full bg-ink-700">
      {p.id !== '__repl' && (
        <img src={headshotUrl(p.id)} alt="" className="h-full w-full object-cover object-top" loading="lazy" onError={(e) => ((e.currentTarget.style.visibility = 'hidden'))} />
      )}
    </div>
  )
}

export function InjuryTag({ s }: { s: string | null }) {
  if (!s) return null
  const color = s === 'Out' ? 'text-bad bg-bad/15' : 'text-[#ff9f0a] bg-[#ff9f0a]/15'
  const label = s === 'Questionable' ? 'Q' : s === 'Doubtful' ? 'D' : s === 'Out' ? 'OUT' : s.slice(0, 3).toUpperCase()
  return <span className={cx('rounded-full px-1.5 py-px text-[10px] font-semibold', color)}>{label}</span>
}

export function Delta({ v, digits = 1, suffix = '', invert = false, className }: { v: number; digits?: number; suffix?: string; invert?: boolean; className?: string }) {
  const good = invert ? v < 0 : v > 0
  const zero = Math.abs(v) < Math.pow(10, -digits) / 2
  return (
    <span className={cx('font-semibold tabular-nums', zero ? 'text-ink-400' : good ? 'text-good' : 'text-bad', className)}>
      {zero ? '±' : v > 0 ? '+' : '−'}
      {fmt(Math.abs(v), digits)}
      {suffix}
    </span>
  )
}

export function ValueBar({ value, max = 10000, className, dim }: { value: number; max?: number; className?: string; dim?: boolean }) {
  return (
    <div className={cx('h-1 w-full overflow-hidden rounded-full bg-white/[0.08]', className)}>
      <div className={cx('h-full rounded-full', dim ? 'bar-dim' : 'bar-fill')} style={{ width: `${Math.max(2, Math.min(100, (value / max) * 100))}%` }} />
    </div>
  )
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 text-sm text-ink-300">
      <div className="h-5 w-5 animate-spin rounded-full border-2 border-ink-700 border-t-ink-300" />
      {label}
    </div>
  )
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none">
      <defs>
        <linearGradient id="lg" x1="0" y1="0" x2="0" y2="32"><stop stopColor="#ff9a3c" /><stop offset="1" stopColor="#ff3d5f" /></linearGradient>
      </defs>
      <rect width="32" height="32" rx="7.5" fill="url(#lg)" />
      <circle cx="16" cy="16" r="9.5" stroke="#fff" strokeWidth="1.6" />
      <path d="M6.5 16h19M16 6.5v19M10 9.2c2.6 2.8 2.6 10.8 0 13.6M22 9.2c-2.6 2.8-2.6 10.8 0 13.6" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

/** Live pixel width of an element, so charts can draw at 1:1 instead of scaling text down on phones. */
export function useWidth<T extends HTMLElement>(fallback = 640) {
  const ref = useRef<T>(null)
  const [w, setW] = useState(fallback)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)))
    ro.observe(el)
    setW(Math.round(el.getBoundingClientRect().width))
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

/** Week-over-week value change: ▲ +312 / ▼ −210. */
export function Trend({ v, className }: { v: number; className?: string }) {
  if (Math.abs(v) < 25) return <span className={cx('text-[11px] tabular-nums text-ink-400', className)} title="About the same as a week ago">–</span>
  const up = v > 0
  return (
    <span className={cx('inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums', up ? 'text-good' : 'text-bad', className)} title={`${up ? 'Up' : 'Down'} ${Math.abs(Math.round(v)).toLocaleString()} in value over the last 7 days`}>
      <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">{up ? <path d="M4 1 7 6H1Z" fill="currentColor" /> : <path d="M4 7 1 2h6Z" fill="currentColor" />}</svg>
      {Math.abs(Math.round(v)).toLocaleString()}
    </span>
  )
}

/** Hot / cold tag from recent form (fantasy pts per game vs season). */
export function FormTag({ form }: { form: number }) {
  if (form >= 3) return <span className="rounded-full bg-[#ff9a3c]/15 px-1.5 py-px text-[10px] font-semibold text-[#ffb060]" title={`+${form.toFixed(1)} fp/g over his last 6 games`}>HOT</span>
  if (form <= -3) return <span className="rounded-full bg-[#64b5ff]/15 px-1.5 py-px text-[10px] font-semibold text-[#8cc8ff]" title={`${form.toFixed(1)} fp/g over his last 6 games`}>COLD</span>
  return null
}
