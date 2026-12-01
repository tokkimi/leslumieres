import { list, patch, todayISO, uid, upsert } from './store'
import type { Order, OrderStatus } from './types'
import type { Line } from '@/lib/menu'

export async function todayOrders(): Promise<Order[]> {
  const d = todayISO()
  return (await list('orders')).filter(o => o.day === d).sort((a, b) => a.created_at - b.created_at)
}

export async function createOrder(p: { table: string; name: string; phone: string; note: string; lines: Line[] }): Promise<Order> {
  const day = todayISO()
  const nums = (await list('orders')).filter(o => o.day === day).map(o => o.num)
  const o: Order = {
    id: uid(), num: (nums.length ? Math.max(...nums) : 0) + 1, day,
    table: p.table, name: p.name.trim(), phone: p.phone.replace(/\s+/g, ''), note: p.note.trim(),
    lines: p.lines, total: Math.round(p.lines.reduce((s, l) => s + l.unit * l.qty, 0) * 100) / 100,
    status: 'recue', created_at: Date.now(),
  }
  await upsert('orders', o)
  return o
}

export async function setStatus(o: Order, status: OrderStatus) {
  const t = Date.now()
  const extra: Partial<Order> = { status }
  if (status === 'preparation' && !o.started_at) extra.started_at = t
  if (status === 'prete') { extra.ready_at = t; extra.notified = t }
  if (status === 'remise') extra.done_at = t
  await patch('orders', o.id, extra)
  if (status === 'prete') notifyReady({ ...o, ...extra })
}

/** Prévient le client : SMS si le service est branché (fonction serveur), sinon la page de suivi s'en charge en direct. */
async function notifyReady(o: Order) {
  const fn = import.meta.env.VITE_NOTIFY_URL as string | undefined
  if (!fn) return
  try { await fetch(fn, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: o.phone, num: o.num, name: o.name }) }) } catch { /* SMS indisponible : la page de suivi prévient quand même */ }
}

export const numLabel = (n: number) => String(n).padStart(3, '0')
export const mins = (ms: number) => Math.max(0, Math.floor(ms / 60000))
export const phoneOk = (p: string) => /^(?:(?:\+|00)33\s?|0)[67](?:[\s.-]?\d{2}){4}$/.test(p.trim())

/* petit carillon (sans fichier audio) */
let ac: AudioContext | null = null
export function chime(kind: 'new' | 'ready' = 'new') {
  try {
    ac ||= new AudioContext()
    const notes = kind === 'ready' ? [659, 880, 1175] : [880, 660]
    notes.forEach((f, i) => {
      const o = ac!.createOscillator(), g = ac!.createGain(), t = ac!.currentTime + i * 0.16
      o.type = 'sine'; o.frequency.value = f
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.22, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5)
      o.connect(g).connect(ac!.destination); o.start(t); o.stop(t + 0.55)
    })
  } catch { /* son bloqué tant que l'écran n'a pas été touché */ }
}
export function unlockAudio() { try { ac ||= new AudioContext(); ac.resume() } catch { /* */ } }

/* garder l'écran allumé (cuisine, retrait, télés) */
export async function keepAwake() {
  try {
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<unknown> } }
    if (!nav.wakeLock) return
    const lock = () => nav.wakeLock!.request('screen').catch(() => {})
    await lock(); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') lock() })
  } catch { /* */ }
}
