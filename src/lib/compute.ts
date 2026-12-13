import { useEffect, useState } from 'react'
import type { League } from './model'
import type { Job } from './worker'

// One worker per job kind; a newer request for the same kind replaces (terminates) the older one.
const workers = new Map<string, { w: Worker; busy: boolean }>()
let seq = 0

function run<T>(league: League, job: Job): { promise: Promise<T>; cancel: () => void } {
  let slot = workers.get(job.kind)
  if (slot?.busy) {
    slot.w.terminate()
    slot = undefined
  }
  if (!slot) {
    slot = { w: new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }), busy: false }
    workers.set(job.kind, slot)
  }
  const s = slot
  const id = ++seq
  s.busy = true
  let cancelled = false
  const promise = new Promise<T>((resolve, reject) => {
    s.w.onmessage = (e: MessageEvent<{ id: number; result: T }>) => {
      if (e.data.id !== id) return
      s.busy = false
      if (!cancelled) resolve(e.data.result)
    }
    s.w.onerror = (err) => {
      s.busy = false
      workers.delete(job.kind)
      reject(err)
    }
    s.w.postMessage({ id, league, job }) // structured clone; League is plain data
  })
  return { promise, cancel: () => { cancelled = true } }
}


/** Run a job off the main thread and re-run when `deps` change. Returns null while computing. */
export function useWorker<T>(league: League, job: Job, deps: unknown[]): T | null {
  const [res, setRes] = useState<T | null>(null)
  useEffect(() => {
    setRes(null)
    const t = run<T>(league, job)
    t.promise.then(setRes).catch(() => setRes(null))
    return t.cancel
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  return res
}
