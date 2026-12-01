import { useCallback, useEffect, useState } from 'react'
import { getSettings, list, subscribe } from './store'
import { DEFAULT_SETTINGS, type Settings, type TableName, type Tables } from './types'

/** Données d'une table, tenues à jour en temps réel. */
export function useLive<T extends TableName>(t: T, filter?: (r: Tables[T]) => boolean) {
  const [rows, setRows] = useState<Tables[T][]>([])
  const [ready, setReady] = useState(false)
  const load = useCallback(() => list(t).then(r => { setRows(filter ? r.filter(filter) : r); setReady(true) }).catch(() => setReady(true)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t])
  useEffect(() => { load(); return subscribe(t, load) }, [t, load])
  return { rows, ready, reload: load }
}

export function useSettings() {
  const [s, setS] = useState<Settings>(DEFAULT_SETTINGS)
  useEffect(() => { const f = () => getSettings().then(setS); f(); return subscribe('settings', f) }, [])
  return s
}

export function useNow(ms = 1000) {
  const [n, setN] = useState(Date.now())
  useEffect(() => { const i = setInterval(() => setN(Date.now()), ms); return () => clearInterval(i) }, [ms])
  return n
}

export function useToast() {
  const [msg, setMsg] = useState('')
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(''), 2600); return () => clearTimeout(t) }, [msg])
  return [msg, setMsg] as const
}
