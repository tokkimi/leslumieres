/* Admin Les Lumières : commandes, carte, QR des tables, écrans du restaurant (playlists, transitions, synchro). */
import { StrictMode, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import QRCode from 'qrcode'
import { BarChart3, ChefHat, Clapperboard, ExternalLink, Image as ImageIcon, ListOrdered, Monitor, QrCode, Settings as Cog, UtensilsCrossed, Lock } from 'lucide-react'
import { CATS, LOGO, eur, img, lower } from '@/lib/menu'
import { useLive, useNow, useSettings, useToast } from '../hooks'
import { numLabel, setStatus } from '../orders'
import { ONLINE, addMediaFile, mediaSrc, patch, remove, removeMedia, saveSettings, todayISO, uid, upsert } from '../store'
import { DAYS, asleep, ensureBuiltins, fmtDur, itemSeconds } from '../signage'
import { Player } from '../Player'
import { STATUS_LABEL, TRANSITIONS, type Media, type Order, type OrderStatus, type PlayItem, type Playlist, type Screen, type Settings } from '../types'
import '../pos.css'

type Tab = 'dash' | 'orders' | 'menu' | 'qr' | 'screens' | 'playlists' | 'media' | 'settings'
const TABS: { id: Tab; label: string; icon: React.ReactNode; group: string }[] = [
  { id: 'dash', label: 'Tableau de bord', icon: <BarChart3 size={17} />, group: 'Commandes' },
  { id: 'orders', label: 'Commandes', icon: <ListOrdered size={17} />, group: 'Commandes' },
  { id: 'menu', label: 'Carte & ruptures', icon: <UtensilsCrossed size={17} />, group: 'Commandes' },
  { id: 'qr', label: 'Tables & QR codes', icon: <QrCode size={17} />, group: 'Commandes' },
  { id: 'screens', label: 'Écrans', icon: <Monitor size={17} />, group: 'Écrans' },
  { id: 'playlists', label: 'Playlists', icon: <Clapperboard size={17} />, group: 'Écrans' },
  { id: 'media', label: 'Médiathèque', icon: <ImageIcon size={17} />, group: 'Écrans' },
  { id: 'settings', label: 'Réglages', icon: <Cog size={17} />, group: 'Réglages' },
]
const origin = location.origin

function App() {
  const s = useSettings()
  const [ok, setOk] = useState(() => sessionStorage.getItem('ll_admin') === '1')
  const [tab, setTab] = useState<Tab>(() => (location.hash.slice(1) as Tab) || 'dash')
  const [toast, setToast] = useToast()
  useEffect(() => { history.replaceState(null, '', '#' + tab) }, [tab])
  useEffect(() => { if (ok) ensureBuiltins() }, [ok])
  if (!ok) return <Pin pin={s.admin_pin} onOk={() => { sessionStorage.setItem('ll_admin', '1'); setOk(true) }} />
  let g = ''
  return (
    <div className="pos adm">
      <nav className="adm__nav">
        <img src={LOGO} alt="Les Lumières" />
        {TABS.map(t => <span key={t.id} style={{ display: 'contents' }}>{t.group !== g && (g = t.group) && <small>{t.group}</small>}<button aria-current={tab === t.id} onClick={() => setTab(t.id)}>{t.icon}{t.label}</button></span>)}
        <hr />
        <small>Ouvrir</small>
        <a href="/cuisine.html" target="_blank"><ChefHat size={17} />Écran cuisine</a>
        <a href="/retrait.html" target="_blank"><ExternalLink size={17} />Écran retrait</a>
        <a href="/commande.html?t=1" target="_blank"><ExternalLink size={17} />Commande (table 1)</a>
        <button onClick={() => { sessionStorage.removeItem('ll_admin'); setOk(false) }}><Lock size={17} />Verrouiller</button>
      </nav>
      <main className="adm__main">
        {tab === 'dash' && <Dash />}
        {tab === 'orders' && <Orders />}
        {tab === 'menu' && <MenuTab s={s} />}
        {tab === 'qr' && <QrTab s={s} />}
        {tab === 'screens' && <Screens toast={setToast} go={setTab} />}
        {tab === 'playlists' && <Playlists toast={setToast} />}
        {tab === 'media' && <Library toast={setToast} />}
        {tab === 'settings' && <SettingsTab s={s} toast={setToast} />}
      </main>
      {toast && <div className="p-toast">{toast}</div>}
    </div>
  )
}

function Pin({ pin, onOk }: { pin: string; onOk: () => void }) {
  const [v, setV] = useState(''); const [bad, setBad] = useState(false)
  useEffect(() => { if (v.length >= pin.length) { if (v === pin) onOk(); else { setBad(true); setTimeout(() => { setV(''); setBad(false) }, 600) } } }, [v, pin, onOk])
  return (
    <div className="pos pin">
      <img src={LOGO} alt="Les Lumières" style={{ height: 110 }} />
      <p className="p-eyebrow">Administration</p>
      <input autoFocus type="password" inputMode="numeric" value={v} onChange={e => setV(e.target.value.replace(/\D/g, ''))} placeholder="Code" style={bad ? { borderColor: 'var(--p-bad)' } : undefined} aria-label="Code d'accès" />
      <p style={{ color: 'var(--p-mut)', fontSize: 13, margin: 0 }}>Code par défaut : 2020 (à changer dans Réglages)</p>
    </div>
  )
}

function Head({ eyebrow, title, sub, children }: { eyebrow: string; title: string; sub?: string; children?: React.ReactNode }) {
  return <header className="adm__h"><div><p className="p-eyebrow">{eyebrow}</p><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{children}</header>
}
const Sw = ({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }) => <button className="sw" role="switch" aria-checked={on} aria-label={label} onClick={() => set(!on)} />

/* ---------------- Tableau de bord ---------------- */
function Dash() {
  const { rows } = useLive('orders')
  const now = useNow(30000)
  const day = todayISO()
  const valid = rows.filter(o => o.status !== 'annulee')
  const today = valid.filter(o => o.day === day)
  const ca = today.reduce((x, o) => x + o.total, 0)
  const timed = today.filter(o => o.ready_at)
  const avg = timed.length ? Math.round(timed.reduce((x, o) => x + o.ready_at! - o.created_at, 0) / timed.length / 60000) : 0
  const live = today.filter(o => o.status === 'recue' || o.status === 'preparation').length
  const hours = Array.from({ length: 14 }, (_, i) => i + 10).map(h => ({ h, n: today.filter(o => new Date(o.created_at).getHours() === h).length }))
  const maxH = Math.max(1, ...hours.map(x => x.n))
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(now - (6 - i) * 864e5); const k = todayISO(d); return { k, l: DAYS[d.getDay()], v: valid.filter(o => o.day === k).reduce((x, o) => x + o.total, 0) } })
  const maxD = Math.max(1, ...days.map(x => x.v))
  const top = useMemo(() => {
    const m: Record<string, { n: string; q: number; v: number }> = {}
    valid.filter(o => o.day >= days[0].k).forEach(o => o.lines.forEach(l => { (m[l.id] ||= { n: l.n, q: 0, v: 0 }); m[l.id].q += l.qty; m[l.id].v += l.qty * l.unit }))
    return Object.entries(m).sort((a, b) => b[1].q - a[1].q).slice(0, 8)
  }, [valid, days])
  const tables = useMemo(() => { const m: Record<string, number> = {}; today.forEach(o => { m[o.table] = (m[o.table] || 0) + 1 }); return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 6) }, [today])
  return <>
    <Head eyebrow={new Date(now).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })} title="Tableau de bord" sub="Ce que diffusent les télés et les commandes à table, en direct." />
    <LiveWall />
    <div className="kpis">
      <div className="p-card kpi"><span>Chiffre du jour</span><b>{eur(ca)}</b><small>commandes à table</small></div>
      <div className="p-card kpi"><span>Commandes</span><b>{today.length}</b><small>{live} en cours</small></div>
      <div className="p-card kpi"><span>Panier moyen</span><b>{eur(today.length ? ca / today.length : 0)}</b></div>
      <div className="p-card kpi"><span>Temps de préparation</span><b>{avg} min</b><small>moyenne commande → prête</small></div>
    </div>
    <div className="g2">
      <section className="p-card panel"><h2>Commandes par heure · aujourd'hui</h2><div className="bars">{hours.map(x => <div key={x.h}><em>{x.n || ''}</em><i style={{ height: `${x.n / maxH * 100}%` }} />{x.h}h</div>)}</div></section>
      <section className="p-card panel"><h2>Chiffre · 7 derniers jours</h2><div className="bars">{days.map(x => <div key={x.k}><em>{x.v ? Math.round(x.v) + '€' : ''}</em><i style={{ height: `${x.v / maxD * 100}%` }} />{x.l}</div>)}</div></section>
      <section className="p-card panel"><h2>Plats les plus commandés · 7 jours</h2>{top.length ? <table className="tbl"><tbody>{top.map(([id, x], i) => <tr key={id}><td className="mono" style={{ color: 'var(--p-or)', width: 30 }}>{i + 1}</td><td><img src={img(id)} alt="" style={{ width: 34, height: 34, objectFit: 'contain', verticalAlign: 'middle', marginRight: 10 }} />{x.n}</td><td className="mono">{x.q}×</td><td className="mono">{eur(x.v)}</td></tr>)}</tbody></table> : <p className="p-empty">Pas encore de commande.</p>}</section>
      <section className="p-card panel"><h2>Tables les plus actives · aujourd'hui</h2>{tables.length ? <table className="tbl"><tbody>{tables.map(([t, n]) => <tr key={t}><td>{t === 'Comptoir' ? 'Comptoir' : 'Table ' + t}</td><td className="mono">{n} commande{n > 1 ? 's' : ''}</td></tr>)}</tbody></table> : <p className="p-empty">—</p>}</section>
    </div>
  </>
}

/* ---------------- Écrans en direct : ce que montrent les télés, à la même seconde ---------------- */
function LiveWall() {
  const screens = useLive('screens'), playlists = useLive('playlists'), media = useLive('media')
  const s = useSettings()
  const now = useNow(5000)
  const [on, setOn] = useState(true)
  const list = [...screens.rows].sort((a, b) => a.created_at - b.created_at)
  const groups = [list.filter(x => x.orientation === 'vertical'), list.filter(x => x.orientation !== 'vertical')].filter(g => g.length)
  const sleeping = asleep(s, now)
  const info = (sc: Screen) => {
    const dev = sc.device || ''
    const ecart = dev.match(/écart=(-?[\d.]+)s/)?.[1]
    const online = !!sc.last_seen && now - sc.last_seen < 120000
    const paused = / pause /.test(dev)
    return { online, ecart: ecart ? Math.abs(parseFloat(ecart)) : null, paused }
  }
  return (
    <section className="p-card panel" style={{ marginBottom: 18 }}>
      <div className="scr__row" style={{ marginBottom: 14 }}>
        <h2 style={{ margin: 0, flex: 1 }}>Écrans en direct</h2>
        {sleeping && <span className="p-badge" style={{ color: 'var(--p-blue)' }}><i className="p-dot" />Veille jusqu'à {s.sleep_to}</span>}
        <button className="p-btn p-btn--sm p-btn--ghost" onClick={() => setOn(v => !v)}>{on ? 'Masquer les vidéos' : 'Afficher les vidéos'}</button>
      </div>
      {!list.length && <p className="p-empty">Aucun écran déclaré.</p>}
      {groups.map((g, gi) => (
        <div key={gi} className="live-row" style={{ marginBottom: gi < groups.length - 1 ? 18 : 0 }}>
          {g.map(sc => {
            const pl = playlists.rows.find(p => p.id === sc.playlist_id) || null
            const st = info(sc)
            return (
              <div key={sc.id} className={`live-tv${sc.orientation === 'vertical' ? ' v' : ''}`}>
                <div className="live-tv__screen">
                  {!on ? null : sleeping ? <div className="live-tv__sleep">Veille</div> : <Player playlist={pl} media={media.rows} sync={sc.sync} orientation={sc.orientation} preview />}
                </div>
                <div className="live-tv__meta">
                  <b>{sc.name}</b>
                  <span style={{ color: st.online ? 'var(--p-ok)' : 'var(--p-bad)' }}><i className="p-dot" /> {st.online ? (st.paused ? 'se recale' : 'en ligne') : 'hors ligne'}</span>
                  {st.online && st.ecart !== null && <span style={{ color: st.ecart < 0.35 ? 'var(--p-ok)' : st.ecart < 1 ? 'var(--p-warn)' : 'var(--p-bad)' }}>synchro {st.ecart < 0.35 ? 'OK' : '± ' + st.ecart.toFixed(1) + ' s'}</span>}
                </div>
              </div>
            )
          })}
        </div>
      ))}
      <p style={{ margin: '12px 0 0', fontSize: 12, color: 'var(--p-mut)' }}>Chaque vignette passe la même vidéo, à la même seconde que la télé. L'état (en ligne, synchro) est mis à jour par les télés toutes les 45 s.</p>
    </section>
  )
}

/* ---------------- Commandes ---------------- */
function Orders() {
  const { rows } = useLive('orders')
  const now = useNow(15000)
  const [day, setDay] = useState(todayISO())
  const [st, setSt] = useState<OrderStatus | 'all'>('all')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Order | null>(null)
  const list = rows.filter(o => o.day === day && (st === 'all' || o.status === st) && (!q || (o.name + o.phone + o.table + numLabel(o.num)).toLowerCase().includes(q.toLowerCase()))).sort((a, b) => b.created_at - a.created_at)
  const csv = () => {
    const r = [['N°', 'Date', 'Heure', 'Table', 'Prénom', 'Téléphone', 'Statut', 'Total', 'Détail']].concat(rows.filter(o => o.day === day).map(o => [numLabel(o.num), o.day, new Date(o.created_at).toLocaleTimeString('fr-FR'), o.table, o.name, o.phone, STATUS_LABEL[o.status], o.total.toFixed(2).replace('.', ','), o.lines.map(l => `${l.qty}x ${l.n}`).join(' + ')]))
    const b = new Blob(['﻿' + r.map(x => x.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n')], { type: 'text/csv' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `commandes-${day}.csv`; a.click()
  }
  return <>
    <Head eyebrow="Suivi" title="Commandes" sub="Toutes les commandes passées depuis les tables, avec leur statut en direct.">
      <input type="date" value={day} onChange={e => setDay(e.target.value)} style={{ width: 170 }} />
      <button className="p-btn p-btn--ghost" onClick={csv}>Exporter (Excel)</button>
    </Head>
    <div className="scr__row" style={{ marginBottom: 14 }}>
      <div className="chips">{(['all', 'recue', 'preparation', 'prete', 'remise', 'annulee'] as const).map(k => <button key={k} className="chip" aria-pressed={st === k} onClick={() => setSt(k)}>{k === 'all' ? 'Toutes' : STATUS_LABEL[k]} · {rows.filter(o => o.day === day && (k === 'all' || o.status === k)).length}</button>)}</div>
      <input placeholder="Rechercher (prénom, tél., table, n°)" value={q} onChange={e => setQ(e.target.value)} style={{ maxWidth: 300, marginLeft: 'auto' }} />
    </div>
    <div className="p-card" style={{ overflowX: 'auto' }}>
      {list.length ? <table className="tbl">
        <thead><tr><th>N°</th><th>Heure</th><th>Table</th><th>Client</th><th>Articles</th><th>Total</th><th>Statut</th><th>Attente</th><th /></tr></thead>
        <tbody>{list.map(o => <tr key={o.id} style={{ cursor: 'pointer' }} onClick={() => setOpen(o)}>
          <td className="mono" style={{ color: 'var(--p-or)', fontSize: 16 }}>{numLabel(o.num)}</td>
          <td className="mono">{new Date(o.created_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</td>
          <td>{o.table}</td><td>{o.name}<br /><small style={{ color: 'var(--p-mut)' }}>{o.phone}</small></td>
          <td style={{ maxWidth: 280 }}>{o.lines.map(l => `${l.qty}× ${lower(l.n)}`).join(', ')}</td>
          <td className="mono">{eur(o.total)}</td>
          <td><span className={`p-badge ${o.status}`}><i className="p-dot" />{STATUS_LABEL[o.status]}</span></td>
          <td className="mono">{Math.round(((o.ready_at || (o.status === 'recue' || o.status === 'preparation' ? now : o.created_at)) - o.created_at) / 60000)} min</td>
          <td>›</td>
        </tr>)}</tbody></table> : <p className="p-empty">Aucune commande pour ce filtre.</p>}
    </div>
    {open && <OrderModal o={rows.find(x => x.id === open.id) || open} onClose={() => setOpen(null)} />}
  </>
}
function OrderModal({ o, onClose }: { o: Order; onClose: () => void }) {
  const t = (n?: number) => n ? new Date(n).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '—'
  return (
    <div className="modal-ov" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="p-card modal">
        <div className="scr__row"><span className="mono" style={{ fontSize: 40, color: 'var(--p-or)' }}>{numLabel(o.num)}</span><div style={{ flex: 1 }}><b>{o.name}</b> · {o.table === 'Comptoir' ? 'Comptoir' : 'Table ' + o.table}<br /><a href={`tel:${o.phone}`} style={{ color: 'var(--p-mut)' }}>{o.phone}</a></div><span className={`p-badge ${o.status}`}><i className="p-dot" />{STATUS_LABEL[o.status]}</span></div>
        <table className="tbl" style={{ margin: '16px 0' }}><tbody>{o.lines.map((l, i) => <tr key={i}><td className="mono">{l.qty}×</td><td>{l.n}{l.opts.length > 0 && <><br /><small style={{ color: 'var(--p-mut)' }}>{l.opts.map(x => (x.rm ? 'sans ' : '+ ') + lower(x.n)).join(' · ')}</small></>}{l.note && <><br /><small style={{ color: 'var(--p-warn)' }}>« {l.note} »</small></>}</td><td className="mono">{eur(l.unit * l.qty)}</td></tr>)}</tbody></table>
        {o.note && <p className="ticket__note">⚠ {o.note}</p>}
        <p style={{ color: 'var(--p-mut)', fontSize: 13 }}>Reçue {t(o.created_at)} · lancée {t(o.started_at)} · prête {t(o.ready_at)} · remise {t(o.done_at)}</p>
        <div className="cart-total"><span>Total</span><b>{eur(o.total)}</b></div>
        <div className="scr__row">
          {(['recue', 'preparation', 'prete', 'remise'] as OrderStatus[]).map(k => <button key={k} className={`p-btn p-btn--sm${o.status === k ? ' p-btn--gold' : ''}`} onClick={() => setStatus(o, k)}>{STATUS_LABEL[k]}</button>)}
          <button className="p-btn p-btn--sm p-btn--ghost p-btn--danger" onClick={() => setStatus(o, 'annulee')}>Annuler</button>
          <button className="p-btn p-btn--sm p-btn--ghost p-btn--danger" style={{ marginLeft: 'auto' }} onClick={() => { if (confirm('Supprimer définitivement cette commande ?')) { remove('orders', o.id); onClose() } }}>Supprimer</button>
          <button className="p-btn p-btn--sm" onClick={onClose}>Fermer</button>
        </div>
      </div>
    </div>
  )
}

/* ---------------- Carte ---------------- */
function MenuTab({ s }: { s: Settings }) {
  const [q, setQ] = useState('')
  const off = new Set(s.unavailable)
  const toggle = (id: string) => saveSettings({ ...s, unavailable: off.has(id) ? s.unavailable.filter(x => x !== id) : [...s.unavailable, id] })
  return <>
    <Head eyebrow="Carte" title="Carte & ruptures" sub="Un plat en rupture apparaît « Épuisé » sur les téléphones des clients, immédiatement.">
      <input placeholder="Rechercher un plat" value={q} onChange={e => setQ(e.target.value)} style={{ width: 260 }} />
      {s.unavailable.length > 0 && <button className="p-btn p-btn--ghost" onClick={() => saveSettings({ ...s, unavailable: [] })}>Tout remettre en vente ({s.unavailable.length})</button>}
    </Head>
    <div className="g2">
      {CATS.map(c => {
        const items = c.sections.flatMap(x => x.items).filter(p => !q || p.n.toLowerCase().includes(q.toLowerCase()))
        if (!items.length) return null
        return <section key={c.id} className="p-card panel"><h2>{c.name} <span style={{ color: 'var(--p-mut)', fontWeight: 600 }}>· {items.filter(p => off.has(p.id)).length} en rupture</span></h2>
          {items.map(p => <div key={p.id} className={`prod${off.has(p.id) ? ' off' : ''}`}><img src={img(p.id)} alt="" loading="lazy" /><span style={{ fontSize: 13, fontWeight: 700 }}>{p.n}</span><span className="mono" style={{ color: 'var(--p-or)' }}>{eur(p.p)}</span><Sw on={!off.has(p.id)} set={() => toggle(p.id)} label={`${p.n} disponible`} /></div>)}
        </section>
      })}
    </div>
  </>
}

/* ---------------- QR codes ---------------- */
function QrImg({ url, className }: { url: string; className?: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => { QRCode.toDataURL(url, { margin: 1, width: 480, color: { dark: '#17120d', light: '#f5efe5' }, errorCorrectionLevel: 'M' }).then(setSrc) }, [url])
  return src ? <img className={className} src={src} alt={url} /> : <div className={className} />
}
function QrTab({ s }: { s: Settings }) {
  const tables = ['Comptoir', ...Array.from({ length: s.tables }, (_, i) => String(i + 1))]
  return <>
    <Head eyebrow="Tables" title="Tables & QR codes" sub={`${s.tables} tables. Imprimez les chevalets et posez-les sur les tables : le client scanne et commande.`}>
      <label className="f" style={{ width: 130 }}>Nombre de tables<input type="number" min={1} max={200} value={s.tables} onChange={e => saveSettings({ ...s, tables: Math.max(1, Math.min(200, +e.target.value || 1)) })} /></label>
      <button className="p-btn p-btn--gold" onClick={() => print()}>Imprimer les chevalets</button>
    </Head>
    <div className="qrs">
      {tables.map(t => {
        const url = `${origin}/commande.html${t === 'Comptoir' ? '' : '?t=' + t}`
        return <div key={t} className="qr-card">
          <img className="lg" src={LOGO} alt="" />
          <p>Commandez depuis votre table</p>
          <QrImg className="qr" url={url} />
          <b>{t === 'Comptoir' ? 'Comptoir' : 'Table ' + t}</b>
          <small>Scannez · choisissez · on vous prévient quand c'est prêt</small>
          <a className="no-print" href={url} target="_blank" rel="noreferrer" style={{ fontSize: 11, color: '#8a6a3a' }}>Ouvrir le lien</a>
        </div>
      })}
    </div>
  </>
}

/* ---------------- Écrans ---------------- */
function Screens({ toast, go }: { toast: (m: string) => void; go: (t: Tab) => void }) {
  const screens = useLive('screens'), playlists = useLive('playlists'), media = useLive('media')
  const now = useNow(10000)
  const [edit, setEdit] = useState<Screen | null>(null)
  const add = () => setEdit({ id: uid().slice(-6), name: `Écran ${screens.rows.length + 1}`, orientation: 'horizontal', rotate: 0, playlist_id: playlists.rows[0]?.id ?? null, sync: true, created_at: Date.now() })
  const cmd = (sc: Screen, kind: 'reload' | 'identify') => { patch('screens', sc.id, { command: { kind, at: Date.now() } }); toast(kind === 'reload' ? 'Rechargement envoyé' : 'Le nom s\'affiche sur la télé') }
  const list = [...screens.rows].sort((a, b) => a.created_at - b.created_at)
  return <>
    <Head eyebrow="Affichage dynamique" title="Écrans" sub="Ajoutez autant de télés que vous voulez, choisissez ce qu'elles diffusent. Les changements arrivent en direct, sans toucher aux télés.">
      <button className="p-btn p-btn--ghost" onClick={() => list.forEach(sc => cmd(sc, 'reload'))} disabled={!list.length}>Recharger tous</button>
      <button className="p-btn p-btn--gold" onClick={add}>+ Ajouter un écran</button>
    </Head>
    {!list.length && <div className="p-card panel"><p className="p-empty">Aucun écran. Cliquez sur « Ajouter un écran », puis ouvrez son lien sur la télé (navigateur de la smart TV, clé Fire TV / Chromecast, ou mini-PC).</p></div>}
    <div className="scr">
      {list.map(sc => {
        const pl = playlists.rows.find(p => p.id === sc.playlist_id) || null
        const on = sc.last_seen && now - sc.last_seen < 120000
        const url = `${origin}/diffusion.html?e=${sc.id}`
        return <article key={sc.id} className="p-card scr__card">
          <div className="scr__row"><b style={{ flex: 1, fontSize: 16, textTransform: 'uppercase', letterSpacing: '.06em' }}>{sc.name}</b><span className="online" style={{ color: on ? 'var(--p-ok)' : 'var(--p-mut)' }}><i className="p-dot" />{on ? 'En ligne' : sc.last_seen ? 'Hors ligne' : 'Jamais connecté'}</span></div>
          <div className={`scr__view${sc.orientation === 'vertical' ? ' v' : ''}`}><Player playlist={pl} media={media.rows} sync={sc.sync} orientation={sc.orientation} preview /></div>
          <div className="scr__row" style={{ fontSize: 12.5, color: 'var(--p-mut)' }}>{sc.orientation === 'vertical' ? 'Vertical' : 'Horizontal'}{sc.rotate ? ` · rotation ${sc.rotate}°` : ''} · {pl ? pl.name : 'aucune playlist'} · {sc.sync ? 'synchronisé' : 'indépendant'}</div>
          <div className="scr__row"><QrImg url={url} className="" /></div>
          <input readOnly value={url} onFocus={e => e.target.select()} style={{ fontSize: 12, padding: '8px 10px' }} />
          <div className="scr__row">
            <button className="p-btn p-btn--sm" onClick={() => setEdit(sc)}>Modifier</button>
            <button className="p-btn p-btn--sm p-btn--gold" onClick={() => { const v = sc.orientation === 'vertical'; const next = (v ? (sc.rotate === 90 ? 0 : 90) : (sc.rotate === 180 ? 0 : 180)) as Screen['rotate']; patch('screens', sc.id, { rotate: next }); toast('Image retournée sur « ' + sc.name + ' »') }}>↻ Retourner l'image</button>
            <button className="p-btn p-btn--sm p-btn--ghost" onClick={() => cmd(sc, 'identify')}>Identifier</button>
            <button className="p-btn p-btn--sm p-btn--ghost" onClick={() => cmd(sc, 'reload')}>Recharger</button>
            <a className="p-btn p-btn--sm p-btn--ghost" href={url} target="_blank" rel="noreferrer">Ouvrir</a>
          </div>
        </article>
      })}
    </div>
    {edit && <ScreenModal sc={edit} playlists={playlists.rows} onClose={() => setEdit(null)} toast={toast} go={go} isNew={!screens.rows.some(x => x.id === edit.id)} />}
    <style>{'.scr__row img:not([src=""]){width:110px;height:110px;border-radius:10px}'}</style>
  </>
}
function ScreenModal({ sc, playlists, onClose, toast, go, isNew }: { sc: Screen; playlists: Playlist[]; onClose: () => void; toast: (m: string) => void; go: (t: Tab) => void; isNew: boolean }) {
  const [f, setF] = useState(sc)
  const set = (p: Partial<Screen>) => setF(x => ({ ...x, ...p }))
  return (
    <div className="modal-ov" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="p-card modal" style={{ display: 'grid', gap: 16 }}>
        <h2 style={{ margin: 0, textTransform: 'uppercase', fontSize: 18 }}>{isNew ? 'Nouvel écran' : 'Modifier l’écran'}</h2>
        <label className="f">Nom<input value={f.name} onChange={e => set({ name: e.target.value })} placeholder="Ex. Comptoir gauche" /></label>
        <div className="f">Format de l'écran<div className="chips">{(['horizontal', 'vertical'] as const).map(o => <button key={o} className="chip" aria-pressed={f.orientation === o} onClick={() => set({ orientation: o })}>{o === 'horizontal' ? '▭ Horizontal (paysage)' : '▯ Vertical (portrait)'}</button>)}</div></div>
        <div className="f">Rotation de l'image<div className="chips">{([0, 90, 180, 270] as const).map(r => <button key={r} className="chip" aria-pressed={f.rotate === r} onClick={() => set({ rotate: r })}>{r}°</button>)}</div><span style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 500 }}>Télé accrochée debout : laissez 0°, l'image pivote toute seule. Si elle est à l'envers, choisissez 90°.</span></div>
        <label className="f">Playlist diffusée<select value={f.playlist_id ?? ''} onChange={e => set({ playlist_id: e.target.value || null })}><option value="">— Aucune (logo) —</option>{playlists.map(p => <option key={p.id} value={p.id}>{p.name} · {p.items.length} visuels</option>)}</select></label>
        {!playlists.length && <button className="p-btn p-btn--sm p-btn--ghost" onClick={() => { onClose(); go('playlists') }}>Créer d'abord une playlist</button>}
        <div className="scr__row"><Sw on={f.sync} set={v => set({ sync: v })} label="Synchronisé" /><span style={{ fontSize: 13 }}><b>Synchronisé</b> : les écrans qui diffusent la même playlist changent de visuel exactement en même temps (mur d'écrans, comptoir).</span></div>
        <div className="scr__row">
          {!isNew && <button className="p-btn p-btn--ghost p-btn--danger" onClick={() => { if (confirm(`Supprimer « ${sc.name} » ?`)) { remove('screens', sc.id); onClose() } }}>Supprimer</button>}
          <span style={{ flex: 1 }} />
          <button className="p-btn p-btn--ghost" onClick={onClose}>Annuler</button>
          <button className="p-btn p-btn--gold" onClick={async () => { await upsert('screens', { ...f, name: f.name.trim() || 'Écran' }); toast('Écran enregistré'); onClose() }}>Enregistrer</button>
        </div>
      </div>
    </div>
  )
}

/* ---------------- Playlists ---------------- */
function Thumb({ m }: { m?: Media }) {
  const [src, setSrc] = useState('')
  useEffect(() => { if (m) mediaSrc(m).then(setSrc) }, [m])
  if (!m || !src) return <div style={{ width: '100%', height: '100%', background: '#111' }} />
  return m.kind === 'video' ? <video src={src + '#t=1'} muted preload="metadata" playsInline /> : <img src={src} alt="" loading="lazy" />
}
function Playlists({ toast }: { toast: (m: string) => void }) {
  const playlists = useLive('playlists'), media = useLive('media'), screens = useLive('screens')
  const [sel, setSel] = useState<string | null>(null)
  const pl = playlists.rows.find(p => p.id === sel) || null
  const create = async () => { const p: Playlist = { id: uid(), name: `Playlist ${playlists.rows.length + 1}`, items: [], updated_at: Date.now() }; await upsert('playlists', p); setSel(p.id) }
  if (pl) return <PlaylistEditor pl={pl} media={media.rows} used={screens.rows.filter(s => s.playlist_id === pl.id)} onBack={() => setSel(null)} toast={toast} />
  return <>
    <Head eyebrow="Affichage dynamique" title="Playlists" sub="Une playlist = une boucle de visuels (photos, vidéos) avec leur durée, leur transition et leurs horaires de diffusion.">
      <button className="p-btn p-btn--gold" onClick={create}>+ Nouvelle playlist</button>
    </Head>
    {!playlists.rows.length && <div className="p-card panel"><p className="p-empty">Aucune playlist. Créez-en une, ajoutez vos visuels, puis attribuez-la à un écran.</p></div>}
    <div className="lib">
      {playlists.rows.map(p => {
        const byId = Object.fromEntries(media.rows.map(m => [m.id, m]))
        const tot = p.items.reduce((x, i) => x + itemSeconds(i, byId[i.media_id]), 0)
        return <button key={p.id} className="p-card lib__it" onClick={() => setSel(p.id)}>
          <div className="th"><Thumb m={byId[p.items[0]?.media_id]} /><span className="tag">{p.items.length} visuels</span></div>
          <div className="meta"><b>{p.name}</b><small>Boucle de {fmtDur(tot)} · {screens.rows.filter(s => s.playlist_id === p.id).length} écran(s)</small></div>
        </button>
      })}
    </div>
  </>
}
function PlaylistEditor({ pl, media, used, onBack, toast }: { pl: Playlist; media: Media[]; used: Screen[]; onBack: () => void; toast: (m: string) => void }) {
  const byId = useMemo(() => Object.fromEntries(media.map(m => [m.id, m])), [media])
  const [p, setP] = useState(pl)
  const [dirty, setDirty] = useState(false)
  const [pick, setPick] = useState(false)
  const [orient, setOrient] = useState<'horizontal' | 'vertical'>(used[0]?.orientation || 'horizontal')
  const [drag, setDrag] = useState<number | null>(null)
  useEffect(() => { if (!dirty) setP(pl) }, [pl, dirty])
  const upd = (np: Playlist) => { setP(np); setDirty(true) }
  const setIt = (i: number, x: Partial<PlayItem>) => upd({ ...p, items: p.items.map((it, k) => k === i ? { ...it, ...x } : it) })
  const move = (from: number, to: number) => { if (to < 0 || to >= p.items.length) return; const a = [...p.items]; const [x] = a.splice(from, 1); a.splice(to, 0, x); upd({ ...p, items: a }) }
  const save = async () => { await upsert('playlists', { ...p, updated_at: Date.now() }); setDirty(false); toast('Playlist enregistrée · les écrans se mettent à jour') }
  const tot = p.items.reduce((x, i) => x + itemSeconds(i, byId[i.media_id]), 0)
  const allTr = (t: PlayItem['transition']) => upd({ ...p, items: p.items.map(i => ({ ...i, transition: t })) })
  return <>
    <Head eyebrow="Playlist" title={p.name} sub={`${p.items.length} visuels · boucle de ${fmtDur(tot)} · diffusée sur ${used.length ? used.map(s => s.name).join(', ') : 'aucun écran'}`}>
      <button className="p-btn p-btn--ghost" onClick={() => { if (!dirty || confirm('Quitter sans enregistrer ?')) onBack() }}>← Retour</button>
      <button className="p-btn p-btn--gold" onClick={save} disabled={!dirty}>{dirty ? 'Enregistrer' : 'Enregistré ✓'}</button>
    </Head>
    <div className="pl-ed">
      <div className="pl-items">
        <div className="p-card panel scr__row" style={{ marginBottom: 0 }}>
          <label className="f" style={{ flex: 1, minWidth: 200 }}>Nom<input value={p.name} onChange={e => upd({ ...p, name: e.target.value })} /></label>
          <label className="f" style={{ width: 220 }}>Même transition partout<select value="" onChange={e => e.target.value && allTr(e.target.value as PlayItem['transition'])}><option value="">Choisir…</option>{TRANSITIONS.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
        </div>
        {p.items.map((it, i) => {
          const m = byId[it.media_id]
          return <div key={it.id} className={`p-card pl-it${drag === i ? ' drag' : ''}`} draggable onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)} onDragOver={e => { e.preventDefault(); if (drag !== null && drag !== i) { move(drag, i); setDrag(i) } }}>
            <div className="grip" title="Glisser pour réordonner">⋮⋮<div className="pl-num">{i + 1}</div></div>
            <div className="th"><Thumb m={m} /></div>
            <div style={{ minWidth: 0 }}>
              <b style={{ fontSize: 13 }}>{m?.name || 'Média supprimé'}</b> <small style={{ color: 'var(--p-mut)' }}>{m?.kind === 'video' ? `vidéo ${m.duration ? fmtDur(m.duration) : ''}` : 'image'}{m?.orientation ? ' · ' + m.orientation : ''}</small>
              {m?.orientation && m.orientation !== 'carre' && m.orientation !== orient && <small style={{ display: 'block', color: 'var(--p-warn)' }}>Format {m.orientation} sur un écran {orient}  : affiché en entier, sans être coupé</small>}
              <div className="pl-fields">
                <label>Durée (s){m?.kind === 'video' ? ' · 0 = vidéo entière' : ''}<input type="number" min={0} step={0.5} value={it.duration} onChange={e => setIt(i, { duration: Math.max(0, +e.target.value) })} /></label>
                <label>Transition d'entrée<select value={it.transition} onChange={e => setIt(i, { transition: e.target.value as PlayItem['transition'] })}>{TRANSITIONS.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
                <label>Durée transition<select value={it.transition_ms} onChange={e => setIt(i, { transition_ms: +e.target.value })}>{[300, 600, 900, 1200, 1800, 2500].map(v => <option key={v} value={v}>{v / 1000} s</option>)}</select></label>
                <label>Cadrage<select value={it.fit} onChange={e => setIt(i, { fit: e.target.value as 'cover' | 'contain' })}><option value="cover">Plein écran</option><option value="contain">Visuel entier</option></select></label>
                <label>De<input type="time" value={it.from || ''} onChange={e => setIt(i, { from: e.target.value || undefined })} /></label>
                <label>À<input type="time" value={it.to || ''} onChange={e => setIt(i, { to: e.target.value || undefined })} /></label>
              </div>
              <div className="chips" style={{ marginTop: 8 }}>{DAYS.map((d, k) => { const on = !it.days?.length || it.days.includes(k); return <button key={k} className="chip" style={{ padding: '5px 9px' }} aria-pressed={on} onClick={() => { const cur = it.days?.length ? it.days : [0, 1, 2, 3, 4, 5, 6]; const nx = on ? cur.filter(x => x !== k) : [...cur, k]; setIt(i, { days: nx.length === 7 ? [] : nx.sort() }) }}>{d}</button> })}</div>
            </div>
            <div className="acts" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <button className="p-btn p-btn--sm p-btn--ghost" onClick={() => move(i, i - 1)} aria-label="Monter">↑</button>
              <button className="p-btn p-btn--sm p-btn--ghost" onClick={() => move(i, i + 1)} aria-label="Descendre">↓</button>
              <button className="p-btn p-btn--sm p-btn--ghost" onClick={() => upd({ ...p, items: [...p.items.slice(0, i + 1), { ...it, id: uid() }, ...p.items.slice(i + 1)] })} aria-label="Dupliquer">⧉</button>
              <button className="p-btn p-btn--sm p-btn--ghost p-btn--danger" onClick={() => upd({ ...p, items: p.items.filter((_, k) => k !== i) })} aria-label="Retirer">✕</button>
            </div>
          </div>
        })}
        <button className="p-btn" style={{ height: 56 }} onClick={() => setPick(true)}>+ Ajouter des visuels</button>
        <button className="p-btn p-btn--ghost p-btn--sm p-btn--danger" style={{ justifySelf: 'start' }} onClick={() => { if (confirm('Supprimer cette playlist ?')) { remove('playlists', p.id); used.forEach(s => patch('screens', s.id, { playlist_id: null })); onBack() } }}>Supprimer la playlist</button>
      </div>
      <aside className="pl-side">
        <div className="p-card panel" style={{ marginBottom: 0 }}>
          <h2>Aperçu en direct</h2>
          <div className="chips" style={{ marginBottom: 12 }}>{(['horizontal', 'vertical'] as const).map(o => <button key={o} className="chip" aria-pressed={orient === o} onClick={() => setOrient(o)}>{o === 'horizontal' ? 'Paysage' : 'Portrait'}</button>)}</div>
          <div className={`scr__view${orient === 'vertical' ? ' v' : ''}`}><Player playlist={p} media={media} sync={false} orientation={orient} preview /></div>
          <p style={{ fontSize: 12, color: 'var(--p-mut)', margin: '10px 0 0' }}>L'aperçu montre les modifications avant enregistrement. Les visuels hors de leur créneau horaire n'apparaissent pas.</p>
        </div>
      </aside>
    </div>
    {pick && <Picker media={media} onClose={() => setPick(false)} onPick={ids => { upd({ ...p, items: [...p.items, ...ids.map(id => ({ id: uid(), media_id: id, duration: byId[id]?.kind === 'video' ? 0 : 8, transition: 'fondu' as const, transition_ms: 900, fit: 'cover' as const }))] }); setPick(false) }} />}
  </>
}
function Picker({ media, onClose, onPick }: { media: Media[]; onClose: () => void; onPick: (ids: string[]) => void }) {
  const [sel, setSel] = useState<string[]>([])
  return (
    <div className="modal-ov" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="p-card modal" style={{ width: 'min(980px, 100%)' }}>
        <div className="scr__row" style={{ marginBottom: 14 }}><h2 style={{ margin: 0, flex: 1, fontSize: 18, textTransform: 'uppercase' }}>Choisir des visuels</h2><Upload compact /></div>
        <div className="lib">{[...media].sort((a, b) => b.created_at - a.created_at).map(m => <button key={m.id} className={`p-card lib__it${sel.includes(m.id) ? ' sel' : ''}`} onClick={() => setSel(s => s.includes(m.id) ? s.filter(x => x !== m.id) : [...s, m.id])}><div className="th"><Thumb m={m} /><span className="tag">{sel.includes(m.id) ? '✓ ' + (sel.indexOf(m.id) + 1) : m.kind === 'video' ? 'Vidéo' : 'Image'}</span></div><div className="meta"><b>{m.name}</b></div></button>)}</div>
        <div className="scr__row" style={{ marginTop: 16 }}><span style={{ flex: 1 }} /><button className="p-btn p-btn--ghost" onClick={onClose}>Annuler</button><button className="p-btn p-btn--gold" disabled={!sel.length} onClick={() => onPick(sel)}>Ajouter {sel.length || ''}</button></div>
      </div>
    </div>
  )
}

/* ---------------- Médiathèque ---------------- */
function Upload({ compact }: { compact?: boolean }) {
  const inp = useRef<HTMLInputElement>(null)
  const [on, setOn] = useState(false), [busy, setBusy] = useState(0), [err, setErr] = useState('')
  const go = async (files: FileList | null) => {
    if (!files) return
    const arr = [...files].filter(f => /^(image|video)\//.test(f.type)); setBusy(arr.length); setErr('')
    for (const f of arr) { try { await addMediaFile(f) } catch (e) { setErr(`« ${f.name} » : ${(e as Error).message || 'envoi impossible'}`) } setBusy(b => b - 1) }
  }
  const input = <input ref={inp} type="file" accept="image/*,video/*" multiple hidden onChange={e => { go(e.target.files); e.target.value = '' }} />
  if (compact) return <>{input}<button className="p-btn p-btn--sm" onClick={() => inp.current?.click()}>{busy ? `Envoi… (${busy})` : '+ Importer'}</button></>
  return <div className={`drop${on ? ' on' : ''}`} onClick={() => inp.current?.click()} onDragOver={e => { e.preventDefault(); setOn(true) }} onDragLeave={() => setOn(false)} onDrop={e => { e.preventDefault(); setOn(false); go(e.dataTransfer.files) }}>
    {input}<b style={{ color: 'var(--p-txt)' }}>{busy ? `Envoi en cours… (${busy} restant${busy > 1 ? 's' : ''})` : 'Glissez vos photos et vidéos ici'}</b><span style={{ fontSize: 13 }}>ou cliquez pour choisir · JPG, PNG, WEBP, MP4 · format et durée détectés automatiquement</span>{err && <span style={{ color: 'var(--p-bad)' }}>{err}</span>}
  </div>
}
function Library({ toast }: { toast: (m: string) => void }) {
  const media = useLive('media'), playlists = useLive('playlists')
  const [f, setF] = useState<'all' | 'image' | 'video' | 'horizontal' | 'vertical'>('all')
  const [prev, setPrev] = useState<Media | null>(null)
  const list = [...media.rows].filter(m => f === 'all' || m.kind === f || m.orientation === f).sort((a, b) => b.created_at - a.created_at)
  const del = (m: Media) => {
    const n = playlists.rows.filter(p => p.items.some(i => i.media_id === m.id))
    if (!confirm(n.length ? `Ce visuel est utilisé dans ${n.map(p => p.name).join(', ')}. Le retirer partout et le supprimer ?` : `Supprimer « ${m.name} » ?`)) return
    n.forEach(p => upsert('playlists', { ...p, items: p.items.filter(i => i.media_id !== m.id), updated_at: Date.now() }))
    removeMedia(m); toast('Visuel supprimé')
  }
  return <>
    <Head eyebrow="Affichage dynamique" title="Médiathèque" sub="Tous vos visuels pour les écrans. Les vidéos tournent en boucle sans son. 50 Mo maximum par fichier." />
    <Upload />
    <div className="chips" style={{ margin: '18px 0' }}>{([['all', 'Tout'], ['image', 'Images'], ['video', 'Vidéos'], ['horizontal', 'Paysage'], ['vertical', 'Portrait']] as const).map(([k, l]) => <button key={k} className="chip" aria-pressed={f === k} onClick={() => setF(k)}>{l}</button>)}</div>
    <div className="lib">{list.map(m => <div key={m.id} className="p-card lib__it">
      <button className="th" style={{ display: 'block', width: '100%', padding: 0 }} onClick={() => setPrev(m)}><Thumb m={m} /><span className="tag">{m.kind === 'video' ? `▶ ${m.duration ? fmtDur(m.duration) : 'vidéo'}` : 'Image'}</span></button>
      <div className="meta"><input defaultValue={m.name} onBlur={e => e.target.value !== m.name && patch('media', m.id, { name: e.target.value })} style={{ padding: '4px 6px', fontSize: 12.5, fontWeight: 700, background: 'transparent', boxShadow: 'none', border: '1px solid transparent' }} /><small>{m.orientation || '—'}{m.builtin ? ' · fourni' : ''} · utilisé {playlists.rows.filter(p => p.items.some(i => i.media_id === m.id)).length}×</small>{!m.builtin && <button className="p-btn p-btn--sm p-btn--ghost p-btn--danger" style={{ marginTop: 6 }} onClick={() => del(m)}>Supprimer</button>}</div>
    </div>)}</div>
    {prev && <div className="modal-ov" onClick={() => setPrev(null)}><div style={{ width: 'min(1100px, 100%)', aspectRatio: prev.orientation === 'vertical' ? '9/16' : '16/9', maxHeight: '86dvh', position: 'relative', borderRadius: 14, overflow: 'hidden' }}><Player playlist={{ id: 'p', name: '', updated_at: 0, items: [{ id: 'x', media_id: prev.id, duration: 0, transition: 'aucune', transition_ms: 0, fit: 'contain' }] }} media={[prev]} sync={false} preview /></div></div>}
  </>
}

/* ---------------- Réglages ---------------- */
function SettingsTab({ s, toast }: { s: Settings; toast: (m: string) => void }) {
  const [f, setF] = useState(s)
  useEffect(() => setF(s), [s])
  const set = (p: Partial<Settings>) => setF(x => ({ ...x, ...p }))
  return <>
    <Head eyebrow="Réglages" title="Réglages"><button className="p-btn p-btn--gold" onClick={async () => { await saveSettings(f); toast('Réglages enregistrés') }}>Enregistrer</button></Head>
    <div className="g2">
      <section className="p-card panel" style={{ display: 'grid', gap: 16 }}>
        <h2>Commande à table</h2>
        <div className="scr__row"><Sw on={f.ordering_open} set={v => set({ ordering_open: v })} label="Commande ouverte" /><span><b>Commande à table {f.ordering_open ? 'ouverte' : 'fermée'}</b><br /><small style={{ color: 'var(--p-mut)' }}>Fermée : les clients voient « Petite pause, commandez au comptoir ».</small></span></div>
        <label className="f">Temps de préparation annoncé (min)<input type="number" min={1} max={90} value={f.prep_minutes} onChange={e => set({ prep_minutes: +e.target.value || 15 })} /></label>
        <label className="f">Message quand c'est prêt<input value={f.pickup_message} onChange={e => set({ pickup_message: e.target.value })} /></label>
        <label className="f">Nombre de tables<input type="number" min={1} max={200} value={f.tables} onChange={e => set({ tables: +e.target.value || 1 })} /></label>
      </section>
      <section className="p-card panel" style={{ display: 'grid', gap: 16 }}>
        <h2>Veille des écrans</h2>
        <div className="scr__row"><Sw on={f.sleep_enabled} set={v => set({ sleep_enabled: v })} label="Veille des écrans" /><span><b>Veille {f.sleep_enabled ? 'activée' : 'désactivée'}</b><br /><small style={{ color: 'var(--p-mut)' }}>Pendant la veille, toutes les télés passent en écran noir et les vidéos s'arrêtent. Elles reprennent seules à l'heure prévue, synchronisées. Heure française.</small></span></div>
        <div className="scr__row">
          <label className="f" style={{ flex: 1, minWidth: 130 }}>Mise en veille à<input type="time" value={f.sleep_from} onChange={e => set({ sleep_from: e.target.value })} disabled={!f.sleep_enabled} /></label>
          <label className="f" style={{ flex: 1, minWidth: 130 }}>Reprise à<input type="time" value={f.sleep_to} onChange={e => set({ sleep_to: e.target.value })} disabled={!f.sleep_enabled} /></label>
        </div>
        <small style={{ color: 'var(--p-mut)' }}>Pensez à enregistrer. Le changement arrive sur les télés en quelques secondes.</small>
      </section>
      <section className="p-card panel" style={{ display: 'grid', gap: 16 }}>
        <h2>Accès & prévenir le client</h2>
        <label className="f">Code de l'admin<input value={f.admin_pin} onChange={e => set({ admin_pin: e.target.value.replace(/\D/g, '').slice(0, 8) })} inputMode="numeric" /></label>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--p-mut)', lineHeight: 1.5 }}><b style={{ color: 'var(--p-txt)' }}>Prévenir le client</b> : gratuit, sans SMS. Sa page de suivi sonne, vibre et passe en plein écran « C'est prêt », et l'écran de retrait affiche son numéro.</p>
        <div className="p-card" style={{ padding: 14, boxShadow: 'var(--p-in)' }}>
          <b style={{ color: ONLINE ? 'var(--p-ok)' : 'var(--p-warn)' }}>{ONLINE ? '● Base en ligne connectée' : '● Mode démonstration'}</b>
          <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--p-mut)', lineHeight: 1.5 }}>{ONLINE ? 'Commandes, écrans et visuels sont partagés en temps réel entre tous les appareils.' : 'Les données restent dans ce navigateur (synchronisées entre ses onglets). Pour relier les téléphones des clients, la cuisine et les télés, il faut brancher la base en ligne.'}</p>
        </div>
      </section>
    </div>
  </>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
