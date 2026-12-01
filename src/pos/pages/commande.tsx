/* Commande à table : le client scanne le QR code posé sur sa table, commande, et suit sa commande jusqu'au « C'est prêt ». */
import { StrictMode, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ProductSheet } from '@/components/Overlays'
import { CATS, LOGO, eur, img, lower, store, type Chosen, type Line, type ProductRef } from '@/lib/menu'
import { useLive, useSettings, useToast } from '../hooks'
import { chime, createOrder, numLabel, phoneOk, unlockAudio } from '../orders'
import type { Order } from '../types'
import '@/index.css'
import '../pos.css'

const table = (new URLSearchParams(location.search).get('t') || '').slice(0, 12)

function App() {
  const s = useSettings()
  const [cart, setCart] = useState<Line[]>(() => store.get('pos_cart', []))
  const [product, setProduct] = useState<ProductRef | null>(null)
  const [panel, setPanel] = useState<null | 'cart' | 'form'>(null)
  const [mine, setMine] = useState<string[]>(() => store.get('pos_mine', []))
  const [view, setView] = useState<string | null>(() => store.get<string[]>('pos_mine', []).slice(-1)[0] ?? null)
  const [toast, setToast] = useToast()
  const [cat, setCat] = useState(CATS[0].id)
  useEffect(() => store.set('pos_cart', cart), [cart])
  useEffect(() => store.set('pos_mine', mine.slice(-10)), [mine])

  const { rows: orders } = useLive('orders')
  const tracked = orders.find(o => o.id === view)
  // si la commande suivie est terminée depuis longtemps, retour à la carte
  useEffect(() => { if (tracked && tracked.status === 'remise' && Date.now() - (tracked.done_at || 0) > 30 * 60000) setView(null) }, [tracked])

  const off = new Set(s.unavailable)
  const count = cart.reduce((n, l) => n + l.qty, 0)
  const total = cart.reduce((n, l) => n + l.qty * l.unit, 0)

  const add = (p: ProductRef, opts: Chosen[], note: string, qty: number) => {
    const key = p.id + '|' + opts.map(o => o.n).join(',') + '|' + note
    const unit = p.p + opts.reduce((x, o) => x + o.p, 0)
    setCart(c => {
      const i = c.findIndex(l => l.key === key)
      if (i >= 0) return c.map((l, k) => k === i ? { ...l, qty: l.qty + qty } : l)
      return [...c, { key, id: p.id, n: p.n, sec: p.sec.t, opts, note, unit, qty }]
    })
    setToast(`${qty} × ${lower(p.n)} ajouté`)
  }
  const pick = (p: ProductRef) => { unlockAudio(); if (p.o?.length) setProduct(p); else add(p, [], '', 1) }
  const qty = (i: number, d: number) => setCart(c => c.flatMap((l, k) => k !== i ? [l] : l.qty + d <= 0 ? [] : [{ ...l, qty: l.qty + d }]))

  // catégorie active selon le défilement
  useEffect(() => {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) setCat(e.target.id.slice(4)) }), { rootMargin: '-130px 0px -65% 0px' })
    document.querySelectorAll('.cmd__sec').forEach(el => io.observe(el))
    return () => io.disconnect()
  }, [])
  // recentre la pastille active dans la barre, sans jamais faire bouger la page
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>('.cmd__cats'), chip = nav?.querySelector<HTMLElement>(`[data-cat="${cat}"]`)
    if (nav && chip) nav.scrollTo({ left: chip.offsetLeft - (nav.clientWidth - chip.offsetWidth) / 2, behavior: 'smooth' })
  }, [cat])

  if (tracked) return <Track o={tracked} orders={orders} prep={s.prep_minutes} msg={s.pickup_message} onBack={() => setView(null)} />

  return (
    <div className="pos cmd">
      <header className="cmd__top">
        <img className="p-logo" src={LOGO} alt="Les Lumières" />
        <div className="cmd__table">{table ? <><span>Table</span><b>{table}</b></> : <><span>Commande</span><b>Au comptoir</b></>}</div>
      </header>
      <section className="cmd__hero">
        <p className="p-eyebrow">Commande à table</p>
        <h1>Commandez,<br />on vous appelle.</h1>
        <p>Choisissez vos plats, laissez votre numéro : vous recevez une alerte dès que c'est prêt, il ne reste qu'à venir le chercher au comptoir.</p>
        {mine.length > 0 && orders.some(o => mine.includes(o.id) && o.status !== 'remise' && o.status !== 'annulee') && (
          <button className="p-btn p-btn--ghost p-btn--sm" style={{ marginTop: 14 }} onClick={() => setView(orders.filter(o => mine.includes(o.id) && o.status !== 'remise').slice(-1)[0].id)}>Suivre ma commande en cours</button>
        )}
      </section>
      {!s.ordering_open ? (
        <div className="p-card cmd__closed"><p className="p-script" style={{ fontSize: 30, margin: 0 }}>Petite pause</p><p style={{ color: 'var(--p-mut)' }}>La commande à table est fermée pour le moment. Passez commande au comptoir, on s'occupe de vous.</p></div>
      ) : <>
        <nav className="cmd__cats" aria-label="Catégories">
          {CATS.map(c => <button key={c.id} data-cat={c.id} className="cmd__cat" aria-current={cat === c.id} onClick={() => { const el = document.getElementById('cat-' + c.id); if (el) scrollTo({ top: el.getBoundingClientRect().top + scrollY - 118, behavior: 'smooth' }) }}>{c.name}</button>)}
        </nav>
        {CATS.map(c => (
          <section key={c.id} id={'cat-' + c.id} className="cmd__sec">
            <h2>{c.name}{c.tag && <small>{c.tag}</small>}</h2>
            {c.sections.map(sec => (
              <div key={sec.id} style={{ marginBottom: 16 }}>
                {sec.t && sec.t !== c.name && <p className="p-eyebrow" style={{ margin: '4px 0 10px' }}>{sec.t}</p>}
                <div className="cmd__grid">
                  {sec.items.map(p => {
                    const n = cart.filter(l => l.id === p.id).reduce((x, l) => x + l.qty, 0)
                    return (
                      <button key={p.id} className={`cmd__item${off.has(p.id) ? ' is-off' : ''}`} onClick={() => pick({ ...p, cat: c, sec })}>
                        <img src={img(p.id)} alt="" loading="lazy" />
                        <b>{p.n}</b><span>{eur(p.p)}</span><i>+</i>{n > 0 && <em>{n}</em>}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </section>
        ))}
      </>}
      {count > 0 && <div className="cmd__bar"><button className="p-btn p-btn--gold" onClick={() => setPanel('cart')}><span>Ma commande · {count}</span><span style={{ fontFamily: 'var(--p-mono)' }}>{eur(total)}</span></button></div>}
      {product && <ProductSheet p={product} toast={setToast} onClose={() => setProduct(null)} onAdd={(o, n, q) => { add(product, o, n, q); setProduct(null) }} />}
      {panel === 'cart' && <CartSheet cart={cart} total={total} onQty={qty} onClose={() => setPanel(null)} onNext={() => setPanel('form')} />}
      {panel === 'form' && <FormSheet total={total} onBack={() => setPanel('cart')} onSend={async f => {
        const o = await createOrder({ table: table || 'Comptoir', ...f, lines: cart })
        setMine(m => [...m, o.id]); setCart([]); setPanel(null); setView(o.id)
        store.set('pos_me', { name: f.name, phone: f.phone })
      }} />}
      {toast && <div className="p-toast" role="status">{toast}</div>}
    </div>
  )
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return <div className="psheet-ov" onMouseDown={e => e.target === e.currentTarget && onClose()}><div className="psheet" role="dialog" aria-label={title}><div style={{ display: 'flex', alignItems: 'center' }}><h3 style={{ flex: 1 }}>{title}</h3><button className="p-btn p-btn--ghost p-btn--sm" onClick={onClose}>Fermer</button></div>{children}</div></div>
}

function CartSheet({ cart, total, onQty, onClose, onNext }: { cart: Line[]; total: number; onQty: (i: number, d: number) => void; onClose: () => void; onNext: () => void }) {
  return (
    <Sheet title="Ma commande" onClose={onClose}>
      {cart.map((l, i) => (
        <div key={l.key} className="cart-line">
          <img src={img(l.id)} alt="" />
          <div><b>{l.n}</b>{l.opts.length > 0 && <small>{l.opts.map(o => (o.rm ? 'sans ' : '') + lower(o.n)).join(' · ')}</small>}{l.note && <small>« {l.note} »</small>}<small style={{ color: 'var(--p-or)' }}>{eur(l.unit * l.qty)}</small></div>
          <div className="pqty"><button onClick={() => onQty(i, -1)} aria-label="Retirer">−</button><b>{l.qty}</b><button onClick={() => onQty(i, 1)} aria-label="Ajouter">+</button></div>
        </div>
      ))}
      <div className="cart-total"><span>Total</span><b>{eur(total)}</b></div>
      <button className="p-btn p-btn--gold" style={{ width: '100%', height: 54 }} onClick={onNext} disabled={!cart.length}>Continuer</button>
    </Sheet>
  )
}

function FormSheet({ total, onBack, onSend }: { total: number; onBack: () => void; onSend: (f: { name: string; phone: string; note: string }) => Promise<void> }) {
  const me = store.get('pos_me', { name: '', phone: '' })
  const [name, setName] = useState(me.name), [phone, setPhone] = useState(me.phone), [note, setNote] = useState('')
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const send = async () => {
    if (name.trim().length < 2) return setErr('Indiquez votre prénom.')
    if (!phoneOk(phone)) return setErr('Numéro de portable invalide (ex. 06 12 34 56 78).')
    setErr(''); setBusy(true)
    try { if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission() } catch { /* */ }
    try { await onSend({ name, phone, note }) } catch { setErr('Envoi impossible, vérifiez votre connexion et réessayez.'); setBusy(false) }
  }
  return (
    <Sheet title="Vos coordonnées" onClose={onBack}>
      <div style={{ display: 'grid', gap: 14 }}>
        <label className="f">Prénom<input value={name} onChange={e => setName(e.target.value)} autoComplete="given-name" placeholder="Ex. Sarah" /></label>
        <label className="f">Téléphone portable<input value={phone} onChange={e => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="06 12 34 56 78" /></label>
        <label className="f">Un mot pour la cuisine<textarea rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="Allergie, on partage, pas trop épicé…" /></label>
        <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: 'var(--p-mut)' }}>Votre numéro sert uniquement à vous prévenir que votre commande est prête. Gardez cette page ouverte : elle sonne et vibre au moment où c'est prêt. Le règlement se fait au comptoir.</p>
        {err && <p style={{ margin: 0, color: 'var(--p-bad)', fontWeight: 700, fontSize: 14 }}>{err}</p>}
        <button className="p-btn p-btn--gold" style={{ height: 56 }} onClick={send} disabled={busy}>{busy ? 'Envoi…' : <>Envoyer en cuisine · {eur(total)}</>}</button>
        <button className="p-btn p-btn--ghost" onClick={onBack}>Retour</button>
      </div>
    </Sheet>
  )
}

/* ---------- Suivi ---------- */
function Track({ o, orders, prep, msg, onBack }: { o: Order; orders: Order[]; prep: number; msg: string; onBack: () => void }) {
  const prev = useRef(o.status)
  const prevN = useRef(o.notified)
  const [alert, setAlert] = useState(o.status === 'prete' && Date.now() - (o.ready_at || 0) < 10 * 60000)
  useEffect(() => {
    if (o.status === 'prete' && (prev.current !== 'prete' || prevN.current !== o.notified)) {
      setAlert(true); chime('ready'); setTimeout(() => chime('ready'), 1600)
      navigator.vibrate?.([400, 150, 400, 150, 600])
      try { if (Notification.permission === 'granted') new Notification('Les Lumières · C\'est prêt !', { body: `Commande n° ${numLabel(o.num)} : ${msg}`, icon: '/assets/img/icon-192.png', tag: o.id }) } catch { /* */ }
      document.title = '✅ C\'est prêt ! · Les Lumières'
    }
    prev.current = o.status; prevN.current = o.notified
  }, [o.status, o.notified, o.num, o.id, msg])
  const ahead = orders.filter(x => x.day === o.day && x.created_at < o.created_at && (x.status === 'recue' || x.status === 'preparation')).length
  const eta = Math.max(3, prep + ahead * 2 - Math.floor((Date.now() - o.created_at) / 60000))
  const steps = [['recue', 'Reçue', '🧾'], ['preparation', 'En cuisine', '🔥'], ['prete', 'Prête', '✨']] as const
  const idx = o.status === 'annulee' ? -1 : o.status === 'remise' ? 3 : steps.findIndex(x => x[0] === o.status)
  const lines = useMemo(() => o.lines, [o.lines])
  return (
    <div className="pos track">
      <img className="p-logo" src={LOGO} alt="Les Lumières" style={{ height: 56 }} />
      <p className="p-eyebrow" style={{ marginTop: 22 }}>Votre numéro</p>
      <div className="track__num">{numLabel(o.num)}</div>
      <p style={{ margin: 0, color: 'var(--p-mut)' }}>{o.name} · {o.table === 'Comptoir' ? 'au comptoir' : 'table ' + o.table}</p>
      {o.status === 'annulee' ? <p className="p-card" style={{ padding: 18, marginTop: 24 }}>Cette commande a été annulée. Passez nous voir au comptoir.</p> : <>
        <div className="track__steps">{steps.map(([k, l, i], n) => <div key={k} className={`track__step${idx >= n ? ' on' : ''}${idx === n ? ' now' : ''}`}><i>{i}</i>{l}</div>)}</div>
        <p style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
          {o.status === 'recue' && <>Commande reçue, la cuisine la lance dans un instant.</>}
          {o.status === 'preparation' && <>En préparation · environ {eta} min</>}
          {o.status === 'prete' && <>C'est prêt ! {msg}</>}
          {o.status === 'remise' && <>Bon appétit !</>}
        </p>
        {o.status !== 'prete' && o.status !== 'remise' && <p style={{ margin: '8px 0 0', fontSize: 13, color: 'var(--p-mut)' }}>Gardez cette page ouverte : elle sonne et vibre dès que c'est prêt.</p>}
      </>}
      <div className="p-card track__recap">
        {lines.map(l => <div key={l.key} style={{ display: 'flex', gap: 10, padding: '6px 0', fontSize: 14 }}><b style={{ color: 'var(--p-or)', fontFamily: 'var(--p-mono)' }}>{l.qty}×</b><span style={{ flex: 1 }}>{lower(l.n)}{l.opts.length > 0 && <small style={{ display: 'block', color: 'var(--p-mut)' }}>{l.opts.map(x => (x.rm ? 'sans ' : '') + lower(x.n)).join(' · ')}</small>}</span><span style={{ fontFamily: 'var(--p-mono)' }}>{eur(l.unit * l.qty)}</span></div>)}
        <div className="cart-total" style={{ paddingBottom: 0 }}><span>À régler au comptoir</span><b style={{ fontSize: 20 }}>{eur(o.total)}</b></div>
      </div>
      <button className="p-btn p-btn--ghost" style={{ marginTop: 18 }} onClick={onBack}>Commander autre chose</button>
      {alert && o.status === 'prete' && (
        <div className="track__ready" onClick={() => setAlert(false)}>
          <p className="p-eyebrow">Les Lumières</p>
          <h2>C'est prêt !</h2>
          <div className="track__num">{numLabel(o.num)}</div>
          <p>{msg} Montrez simplement ce numéro.</p>
          <button className="p-btn p-btn--gold" onClick={() => setAlert(false)}>J'arrive</button>
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
