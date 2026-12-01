/* Écran de retrait (au-dessus du comptoir) : numéros en préparation / prêts, appel plein écran quand un numéro passe prêt. */
import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { LOGO } from '@/lib/menu'
import { useLive, useSettings } from '../hooks'
import { chime, keepAwake, numLabel, unlockAudio } from '../orders'
import { todayISO } from '../store'
import '../pos.css'

const vertical = new URLSearchParams(location.search).get('v') === '1'

function App() {
  const s = useSettings()
  const { rows, ready: loaded } = useLive('orders')
  const day = todayISO()
  const orders = rows.filter(o => o.day === day)
  const prep = orders.filter(o => o.status === 'recue' || o.status === 'preparation').sort((a, b) => a.num - b.num)
  const ready = orders.filter(o => o.status === 'prete').sort((a, b) => (b.ready_at || 0) - (a.ready_at || 0))
  const [call, setCall] = useState<number | null>(null)
  const [started, setStarted] = useState(false)
  const known = useRef<Record<string, number> | null>(null)
  useEffect(() => {
    if (!loaded) return
    const cur: Record<string, number> = {}
    ready.forEach(o => { cur[o.id] = o.notified || 0 })
    if (known.current) {
      const n = ready.find(o => known.current![o.id] !== (o.notified || 0))
      if (n) { setCall(n.num); chime('ready'); setTimeout(() => setCall(null), 6000) }
    }
    known.current = cur
  }, [ready, loaded])
  return (
    <div className={`pos pick${vertical ? ' pick--v' : ''}`}>
      <header className="pick__top">
        <img src={LOGO} alt="Les Lumières" />
        <div><h1>Vos commandes</h1><span className="p-script">on vous appelle par votre numéro</span></div>
      </header>
      <div className="pick__cols">
        <section className="pick__col"><h2>En préparation</h2><div className="pick__nums">{prep.map(o => <span key={o.id}>{numLabel(o.num)}</span>)}</div></section>
        <section className="pick__col ready"><h2>C'est prêt ✨</h2><div className="pick__nums">{ready.map(o => <span key={o.id} className={Date.now() - (o.ready_at || 0) < 60000 ? 'fresh' : ''}>{numLabel(o.num)}</span>)}</div></section>
      </div>
      <p className="pick__foot">{s.pickup_message} · Commandez depuis votre table en scannant le QR code</p>
      {call !== null && <div className="pick__call"><span>Commande</span><b>{numLabel(call)}</b><span style={{ color: 'var(--p-or)' }}>C'est prêt !</span></div>}
      {!started && <div className="pos-start"><img src={LOGO} alt="" style={{ height: 90 }} /><p>Touchez une fois pour activer le son et garder l'écran allumé.</p><button className="p-btn p-btn--gold" onClick={() => { unlockAudio(); keepAwake(); document.documentElement.requestFullscreen?.().catch(() => {}); setStarted(true) }}>Lancer l'écran</button></div>}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
