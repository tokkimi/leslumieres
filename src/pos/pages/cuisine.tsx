/* Écran cuisine : les commandes arrivent en direct, on les lance, on clique « Prêt » → le client est prévenu. */
import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { LOGO, lower } from '@/lib/menu'
import { useLive, useNow, useSettings } from '../hooks'
import { chime, keepAwake, mins, numLabel, setStatus, unlockAudio } from '../orders'
import { patch, todayISO } from '../store'
import type { Order, OrderStatus } from '../types'
import '../pos.css'

function App() {
  const s = useSettings()
  const now = useNow(5000)
  const { rows } = useLive('orders')
  const orders = rows.filter(o => o.day === todayISO()).sort((a, b) => a.created_at - b.created_at)
  const [started, setStarted] = useState(false)
  const [fresh, setFresh] = useState<string[]>([])
  const seen = useRef<Set<string> | null>(null)
  const [done, setDone] = useState<Record<string, number[]>>({})

  useEffect(() => {
    const ids = new Set(orders.map(o => o.id))
    if (seen.current) {
      const nw = orders.filter(o => !seen.current!.has(o.id) && o.status === 'recue').map(o => o.id)
      if (nw.length) { chime('new'); setFresh(f => [...f, ...nw]); setTimeout(() => setFresh(f => f.filter(x => !nw.includes(x))), 4000) }
    }
    seen.current = ids
  }, [orders])

  const col = (st: OrderStatus) => orders.filter(o => o.status === st)
  const late = (o: Order) => (now - o.created_at) / 60000 > s.prep_minutes
  const go = (o: Order, st: OrderStatus) => setStatus(o, st)
  const avg = (() => { const r = orders.filter(o => o.ready_at && o.started_at); return r.length ? Math.round(r.reduce((x, o) => x + (o.ready_at! - o.created_at), 0) / r.length / 60000) : 0 })()
  const ticket = (o: Order) => {
    const m = mins(now - o.created_at)
    const cls = m >= s.prep_minutes ? 'bad' : m >= s.prep_minutes * 0.7 ? 'warn' : ''
    const strike = done[o.id] || []
    return (
      <article key={o.id} className={`ticket ${o.status}${late(o) && o.status !== 'prete' ? ' late' : ''}${fresh.includes(o.id) ? ' is-new' : ''}`}>
        <div className="ticket__head">
          <span className="ticket__num">{numLabel(o.num)}</span>
          <span className="ticket__who">{o.table === 'Comptoir' ? 'Comptoir' : 'Table ' + o.table}<small>{o.name}</small></span>
          <span className={`ticket__time ${o.status === 'prete' ? '' : cls}`}>{o.status === 'prete' ? `✓ ${mins(now - (o.ready_at || now))} min` : `${m} min`}</span>
        </div>
        <ul>
          {o.lines.map((l, i) => (
            <li key={i} onClick={() => setDone(d => ({ ...d, [o.id]: strike.includes(i) ? strike.filter(x => x !== i) : [...strike, i] }))} style={{ cursor: 'pointer', opacity: strike.includes(i) ? .35 : 1, textDecoration: strike.includes(i) ? 'line-through' : 'none' }}>
              <b>{l.qty}×</b>
              <span>{l.n}{l.opts.map((x, k) => <small key={k} className={x.rm ? 'rm' : ''}>{x.rm ? '✕ sans ' : '+ '}{lower(x.n)}</small>)}{l.note && <small style={{ color: 'var(--p-warn)' }}>« {l.note} »</small>}</span>
            </li>
          ))}
        </ul>
        {o.note && <p className="ticket__note">⚠ {o.note}</p>}
        <div className="ticket__act">
          {o.status === 'recue' && <><button className="p-btn p-btn--ghost p-btn--sm p-btn--danger" style={{ flex: '0 0 auto', height: 48 }} onClick={() => confirm(`Annuler la commande ${numLabel(o.num)} ?`) && go(o, 'annulee')}>Annuler</button><button className="p-btn p-btn--gold" onClick={() => go(o, 'preparation')}>Lancer</button></>}
          {o.status === 'preparation' && <><button className="p-btn p-btn--ghost p-btn--sm" style={{ flex: '0 0 auto', height: 48 }} onClick={() => go(o, 'recue')}>↺</button><button className="p-btn p-btn--ok" onClick={() => go(o, 'prete')}>Prêt · prévenir</button></>}
          {o.status === 'prete' && <><button className="p-btn p-btn--ghost p-btn--sm" style={{ flex: '0 0 auto', height: 48 }} title="Prévenir à nouveau le client" onClick={() => patch('orders', o.id, { notified: Date.now() })}>🔔</button><button className="p-btn" onClick={() => go(o, 'remise')}>Remise au client</button></>}
        </div>
      </article>
    )
  }
  const cols: [OrderStatus, string, string][] = [['recue', 'Nouvelles', 'var(--p-blue)'], ['preparation', 'En préparation', 'var(--p-warn)'], ['prete', 'Prêtes · à remettre', 'var(--p-ok)']]
  return (
    <div className="pos kds">
      <header className="kds__top">
        <img className="p-logo" src={LOGO} alt="" style={{ height: 34 }} />
        <h1>Cuisine</h1>
        <span className="kds__stat" style={{ marginLeft: 'auto' }}>Aujourd'hui <b>{orders.filter(o => o.status !== 'annulee').length}</b></span>
        <span className="kds__stat">Temps moyen <b>{avg}</b> min</span>
        <span className="kds__stat">{new Date(now).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
        <button className="p-btn p-btn--sm p-btn--ghost" onClick={() => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {})}>Plein écran</button>
      </header>
      <div className="kds__cols">
        {cols.map(([st, label, c]) => (
          <section key={st} className="kds__col">
            <div className="kds__colhead" style={{ color: c }}>{label}<span>{col(st).length}</span></div>
            <div className="kds__list">{col(st).length ? col(st).map(ticket) : <p className="p-empty">{st === 'recue' ? 'En attente de commandes…' : '—'}</p>}</div>
          </section>
        ))}
      </div>
      {!started && (
        <div className="pos-start">
          <img src={LOGO} alt="" style={{ height: 90 }} />
          <p className="p-eyebrow">Écran cuisine</p>
          <p>Touchez pour activer le son des nouvelles commandes et garder l'écran allumé.</p>
          <button className="p-btn p-btn--gold" onClick={() => { unlockAudio(); chime('new'); keepAwake(); setStarted(true) }}>Démarrer le service</button>
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
