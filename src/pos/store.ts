/* Stockage des données de la caisse et des écrans.
   - Si VITE_SUPABASE_URL / VITE_SUPABASE_KEY sont définies : base Supabase partagée, temps réel entre tous les appareils
     (téléphones des clients, cuisine, écran de retrait, télés, admin).
   - Sinon : mode démonstration local (ce navigateur) — synchronisé entre les onglets ouverts. */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { DEFAULT_SETTINGS, type Media, type Settings, type TableName, type Tables } from './types'

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY_ = import.meta.env.VITE_SUPABASE_KEY as string | undefined
export const ONLINE = !!(URL_ && KEY_)
const sb: SupabaseClient | null = ONLINE ? createClient(URL_!, KEY_!, { auth: { persistSession: false } }) : null

type Row<T extends TableName> = Tables[T]
type Listener = () => void
const listeners: Record<string, Set<Listener>> = {}
const emit = (t: string) => listeners[t]?.forEach(f => f())

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
export const todayISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/* ---------------- mode local ---------------- */
const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('ll-pos') : null
bc?.addEventListener('message', e => emit(String(e.data)))
addEventListener('storage', e => { if (e.key?.startsWith('llpos_')) emit(e.key.slice(6)) })
const lsGet = <T,>(t: string): T[] => { try { return JSON.parse(localStorage.getItem('llpos_' + t) || '[]') } catch { return [] } }
const lsSet = (t: string, rows: unknown[]) => { localStorage.setItem('llpos_' + t, JSON.stringify(rows)); emit(t); bc?.postMessage(t) }

/* fichiers des médias en local : IndexedDB */
const idb = (): Promise<IDBDatabase> => new Promise((res, rej) => {
  const r = indexedDB.open('ll-media', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('files')
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
})
async function idbPut(id: string, blob: Blob) { const db = await idb(); await new Promise((res, rej) => { const tx = db.transaction('files', 'readwrite'); tx.objectStore('files').put(blob, id); tx.oncomplete = res; tx.onerror = () => rej(tx.error) }) }
async function idbGet(id: string): Promise<Blob | undefined> { const db = await idb(); return new Promise(res => { const r = db.transaction('files').objectStore('files').get(id); r.onsuccess = () => res(r.result); r.onerror = () => res(undefined) }) }
async function idbDel(id: string) { const db = await idb(); db.transaction('files', 'readwrite').objectStore('files').delete(id) }
const blobUrls: Record<string, string> = {}

/* ---------------- API ---------------- */
export async function list<T extends TableName>(t: T): Promise<Row<T>[]> {
  if (sb) {
    const { data, error } = await sb.from('ll_' + t).select('data')
    if (error) throw error
    return (data || []).map(r => r.data as Row<T>)
  }
  return lsGet<Row<T>>(t)
}
/* copie locale des dernières données connues : les télés continuent d'afficher si internet tombe (ou redémarrent sans réseau) */
export function cacheRows(t: string, rows: unknown[]) { try { localStorage.setItem('llc_' + t, JSON.stringify(rows)) } catch { /* */ } }
export function cachedRows<T>(t: string): T[] | null { try { const v = localStorage.getItem('llc_' + t); return v ? JSON.parse(v) as T[] : null } catch { return null } }
export async function upsert<T extends TableName>(t: T, row: Row<T>) {
  if (sb) {
    const { error } = await sb.from('ll_' + t).upsert({ id: (row as { id: string }).id, data: row, updated_at: new Date().toISOString() })
    if (error) throw error
    emit(t); return
  }
  const rows = lsGet<Row<T>>(t); const i = rows.findIndex(r => (r as { id: string }).id === (row as { id: string }).id)
  if (i >= 0) rows[i] = row; else rows.push(row)
  lsSet(t, rows)
}
export async function patch<T extends TableName>(t: T, id: string, p: Partial<Row<T>>) {
  const cur = (await list(t)).find(r => (r as { id: string }).id === id)
  if (!cur) return
  await upsert(t, { ...cur, ...p })
}
export async function remove(t: TableName, id: string) {
  if (sb) { await sb.from('ll_' + t).delete().eq('id', id); emit(t); return }
  lsSet(t, lsGet<{ id: string }>(t).filter(r => r.id !== id))
}
/** Écoute en temps réel une table ; renvoie la fonction pour arrêter. */
export function subscribe(t: TableName, fn: Listener) {
  (listeners[t] ||= new Set()).add(fn)
  let ch: ReturnType<SupabaseClient['channel']> | null = null
  if (sb) ch = sb.channel('ll-' + t + '-' + uid()).on('postgres_changes', { event: '*', schema: 'public', table: 'll_' + t }, () => fn()).subscribe()
  // filet de sécurité si le temps réel décroche (Wi-Fi)
  const iv = setInterval(fn, sb ? 20000 : 60000)
  return () => { listeners[t].delete(fn); ch?.unsubscribe(); clearInterval(iv) }
}

export async function getSettings(): Promise<Settings> {
  const s = (await list('settings'))[0]
  return { ...DEFAULT_SETTINGS, ...(s || {}) }
}
export const saveSettings = (s: Settings) => upsert('settings', s)

/* ---------------- médias ---------------- */
export async function addMediaFile(file: File): Promise<Media> {
  const id = uid(); const kind = file.type.startsWith('video') ? 'video' : 'image'
  const meta = await probe(file, kind)
  let url: string
  if (sb) {
    const path = `${id}-${file.name.replace(/[^a-z0-9.]+/gi, '-')}`
    const { error } = await sb.storage.from('ll-media').upload(path, file, { contentType: file.type, upsert: false })
    if (error) throw error
    url = sb.storage.from('ll-media').getPublicUrl(path).data.publicUrl
  } else { await idbPut(id, file); url = 'idb:' + id }
  const m: Media = { id, name: file.name.replace(/\.[^.]+$/, ''), kind, url, created_at: Date.now(), ...meta }
  await upsert('media', m)
  return m
}
export async function removeMedia(m: Media) {
  if (!m.builtin && !sb && m.url.startsWith('idb:')) await idbDel(m.id)
  await remove('media', m.id)
}
/** URL affichable d'un média (résout les fichiers locaux). */
export async function mediaSrc(m: Media): Promise<string> {
  if (!m.url.startsWith('idb:')) return m.url
  const id = m.url.slice(4)
  if (blobUrls[id]) return blobUrls[id]
  const b = await idbGet(id); if (!b) return ''
  return (blobUrls[id] = URL.createObjectURL(b))
}
function probe(file: File, kind: 'image' | 'video'): Promise<Partial<Media>> {
  return new Promise(res => {
    const u = URL.createObjectURL(file)
    const done = (w: number, h: number, d?: number) => { URL.revokeObjectURL(u); res({ orientation: w > h * 1.05 ? 'horizontal' : h > w * 1.05 ? 'vertical' : 'carre', duration: d ? Math.round(d * 10) / 10 : undefined }) }
    if (kind === 'image') { const i = new Image(); i.onload = () => done(i.naturalWidth, i.naturalHeight); i.onerror = () => res({}); i.src = u }
    else { const v = document.createElement('video'); v.preload = 'metadata'; v.onloadedmetadata = () => done(v.videoWidth, v.videoHeight, v.duration); v.onerror = () => res({}); v.src = u }
  })
}
