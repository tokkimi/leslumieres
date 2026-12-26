/* Vidéos des écrans quand internet tombe.
   Écran avec `local` activé : la télé lit en permanence la copie de son disque. Sans cela, une télé LG retélécharge
   la vidéo entière à chaque tour (45 Mo toutes les 77 s : plus de 250 Go par jour pour 6 écrans).
   Si elle lit mal sa copie, elle revient seule à la lecture en direct pour la journée (voir badCopy).
   Sinon : tant que le réseau marche, rien ne change : la télé lit la vidéo en direct.
   En arrière-plan, elle en garde une copie sur son disque ; si le réseau ne répond plus, elle lit cette copie,
   puis revient à la lecture en direct quand la connexion est rétablie. */
import { useEffect, useState } from 'react'

const STORE = 'll-video-v1'
const NET = { down: false, fails: 0, oks: 0 }
const subs = new Set<() => void>()
const tell = () => subs.forEach(f => f())
const wanted = new Set<string>()
const blobs: Record<string, string> = {}
const abs = (u: string) => { try { return new URL(u, location.href).href } catch { return u } }
const can = () => typeof caches !== 'undefined' && typeof fetch !== 'undefined'

/* témoin renvoyé à l'admin : la télé a-t-elle sa copie de secours, et a-t-elle servi à la dernière coupure ? */
const COPY: Record<string, string> = {}
/* copies que cette télé n'arrive pas à lire correctement : lecture en direct pendant 20 h, puis nouvel essai */
const BAD_KEY = 'll_badcopy'
const bads = (): Record<string, { at: number; why: string }> => { try { return JSON.parse(localStorage.getItem(BAD_KEY) || '{}') } catch { return {} } }
const isBad = (u: string) => { const b = bads()[u]; return !!b && Date.now() - b.at < 72000000 }
/** La copie locale est mal lue par cette télé : retour immédiat à la lecture en direct. */
export function badCopy(blobUrl: string, why: string) {
  const u = Object.keys(blobs).find(k => blobs[k] === blobUrl); if (!u) return
  try { localStorage.setItem(BAD_KEY, JSON.stringify({ ...bads(), [u]: { at: Date.now(), why } })) } catch { /* */ }
  try { URL.revokeObjectURL(blobUrl) } catch { /* */ }
  delete blobs[u]; tell()
}
const OUT_KEY = 'll_outage'
let out: { from: number; used: boolean } | null = null
const hm = (t: number) => { const d = new Date(t); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) }
function outage(down: boolean) {
  try {
    if (down) { out = { from: Date.now(), used: false }; localStorage.setItem(OUT_KEY, JSON.stringify({ from: out.from, to: 0, used: false })) }
    else if (out) { localStorage.setItem(OUT_KEY, JSON.stringify({ from: out.from, to: Date.now(), used: out.used })); out = null }
  } catch { /* */ }
}
function usedCopy() { if (out && !out.used) { out.used = true; try { localStorage.setItem(OUT_KEY, JSON.stringify({ from: out.from, to: 0, used: true })) } catch { /* */ } } }
async function checkCopy(u: string) {
  try { const hit = await (await caches.open(STORE)).match(u); if (hit) { const n = Number(hit.headers.get('content-length')) || 0; COPY[u] = 'ok' + (n ? ' ' + Math.round(n / 1048576) + ' Mo' : '') } else if (!COPY[u]) COPY[u] = 'pas encore' } catch (e) { COPY[u] = 'illisible' }
}
let PAGE = '?'
let PAGE_ERR = ''
/** La page d'affichage signale ici un refus d'installation de sa copie locale. */
export function pageError(e: unknown) {
  const m = String((e as Error)?.message || e)
  PAGE_ERR = /SSL certificate/i.test(m) ? '(certificat du site refusé par la télé)' : (String((e as Error)?.name || '') + ' ' + m.replace(/^.*\): /, '')).slice(0, 80)
}
async function checkPage() {
  try {
    if (!navigator.serviceWorker) { PAGE = 'non pris en charge'; return }
    const reg = await navigator.serviceWorker.getRegistration('/diffusion')
    const c = await caches.open('ll-ecran-v1')
    const hit = await c.match(location.href, { ignoreSearch: true })
    const n = (await c.keys()).length
    const ctl = navigator.serviceWorker.controller ? '' : ' sans contrôle'
    PAGE = !reg ? 'non installée' + (PAGE_ERR ? ' ' + PAGE_ERR : '') : !reg.active ? 'en installation' : hit ? `ok ${n} fichiers${ctl}` : `sans copie ${n} fichiers${ctl}`
  } catch (e) { PAGE = 'erreur ' + ((e as Error)?.name || '') }
}
/** Résumé court pour le signal de présence. */
export function offlineState() {
  if (!can()) return 'secours : non pris en charge'
  checkPage()
  const page = PAGE
  const u = wanted.values().next().value as string | undefined
  let last = ''
  try { const o = JSON.parse(localStorage.getItem(OUT_KEY) || 'null'); if (o) last = ` · dernière coupure ${hm(o.from)}${o.to ? '→' + hm(o.to) : ' (en cours ou télé éteinte)'} ${o.used ? 'copie lue' : 'copie non lue'}` } catch { /* */ }
  const b = u ? bads()[u] : undefined
  return `${u && blobs[u] ? 'lit sa copie · ' : b && u && isBad(u) ? `copie abandonnée (${b.why}) · ` : ''}secours : page ${page} · copie ${u ? COPY[u] || '?' : '—'}${NET.down ? ' · RÉSEAU COUPÉ' : ''}${last}`
}

/** Le réseau répond-il ? (on interroge le serveur de la vidéo elle-même, sans rien télécharger) */
async function ping(url: string) {
  const c = typeof AbortController !== 'undefined' ? new AbortController() : null
  const t = setTimeout(() => c?.abort(), 7000)
  try { await fetch(url, { method: 'HEAD', mode: 'no-cors', cache: 'no-store', signal: c?.signal }); return true } catch { return false } finally { clearTimeout(t) }
}

let probing = false
async function probe(urgent = false) {
  if (probing) return
  const url = wanted.values().next().value as string | undefined
  if (!url) return
  probing = true
  const ok = await ping(url)
  probing = false
  if (ok) { NET.fails = 0; NET.oks++; if (NET.down && NET.oks >= 3) { NET.down = false; outage(false); tell() } } // retour seulement quand la connexion tient depuis un moment
  else { NET.oks = 0; NET.fails++; if (!NET.down && (urgent || NET.fails >= 2)) { NET.down = true; outage(true); tell() } }
}
let started = false
function start() {
  if (started) return; started = true
  setInterval(() => probe(), 15000)
  addEventListener('offline', () => probe(true))
  addEventListener('online', () => probe())
}

/** La vidéo signale une erreur ou un blocage : on vérifie tout de suite si c'est le réseau. */
export function suspectNetwork() { if (started) probe(true) }
export const netDown = () => NET.down

/** Garde une copie de la vidéo sur le disque de la télé (une seule fois ; refaite si le fichier a changé). */
async function store(url: string) {
  if (!can()) return
  try {
    const c = await caches.open(STORE), hit = await c.match(url)
    if (hit) {
      // même adresse mais fichier remplacé : la taille change → on refait la copie
      const r = await fetch(url, { method: 'HEAD', cache: 'no-store' }).catch(() => null)
      const a = r?.ok ? r.headers.get('content-length') : null, b = hit.headers.get('content-length')
      if (!a || !b || a === b) return
      delete blobs[url]
      try { const l = bads(); delete l[url]; localStorage.setItem(BAD_KEY, JSON.stringify(l)) } catch { /* */ }
    }
    COPY[url] = 'en cours'
    const r = await fetch(url, { cache: 'no-store' })
    if (r.ok && r.status === 200) { await c.put(url, r); await checkCopy(url) } else COPY[url] = 'refusée ' + r.status
  } catch (e) { COPY[url] = 'échec ' + String((e as Error)?.name || e).slice(0, 30) /* disque plein ou réseau coupé : on réessaiera au prochain démarrage */ }
}
let queue: Promise<void> = Promise.resolve()
async function localUrl(url: string, always = false) {
  if (always && isBad(url)) return undefined
  if (blobs[url]) return blobs[url]
  if (!can()) return undefined
  try { const hit = await (await caches.open(STORE)).match(url); if (!hit) return undefined; return (blobs[url] = URL.createObjectURL(await hit.blob())) } catch { return undefined }
}
/** Supprime les copies des vidéos qui ne sont plus dans la médiathèque (le disque des télés est petit). */
export async function pruneCopies(keep: string[]) {
  if (!can() || !keep.length) return
  try { const ok = new Set(keep.map(abs)), c = await caches.open(STORE); for (const k of await c.keys()) if (!ok.has(k.url)) await c.delete(k) } catch { /* */ }
}

/** Adresse à lire : la vidéo en direct, ou sa copie locale quand le réseau ne répond plus. */
export function useOfflineCopy(url: string | undefined, on: boolean, always = false) {
  const [local, setLocal] = useState<string | undefined>(undefined)
  const [, bump] = useState(0)
  useEffect(() => {
    if (!on || !url || url.startsWith('blob:') || !can()) return
    const u = abs(url)
    wanted.add(u); start(); checkCopy(u)
    let live = true
    const sync = () => { bump(n => n + 1); const cut = NET.down; if (cut || always) localUrl(u, !cut).then(l => { if (live) { setLocal(l); if (l && cut) usedCopy() } }) }
    subs.add(sync); sync()
    // la copie se fait une minute après le démarrage, une vidéo à la fois, pour ne pas gêner la lecture
    const t = setTimeout(() => { queue = queue.then(() => store(u)).then(() => { if (live && always) sync() }) }, 60000)
    return () => { live = false; subs.delete(sync); wanted.delete(u); clearTimeout(t) }
  }, [url, on, always])
  return on && (NET.down || always) && local ? local : url
}
