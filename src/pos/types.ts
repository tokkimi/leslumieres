import type { Line } from '@/lib/menu'

/* ---------- Commandes à table ---------- */
export type OrderStatus = 'recue' | 'preparation' | 'prete' | 'remise' | 'annulee'
export const STATUS_LABEL: Record<OrderStatus, string> = {
  recue: 'Reçue', preparation: 'En préparation', prete: 'Prête', remise: 'Remise', annulee: 'Annulée',
}
export type Order = {
  id: string
  num: number            // numéro d'appel du jour (001, 002…)
  day: string            // AAAA-MM-JJ
  table: string          // « 12 », « Comptoir »…
  name: string
  phone: string
  note: string
  lines: Line[]
  total: number
  status: OrderStatus
  created_at: number
  started_at?: number
  ready_at?: number
  done_at?: number
  notified?: number      // dernier envoi de notification
}

/* ---------- Écrans (affichage dynamique) ---------- */
export type Transition = 'fondu' | 'glisse-gauche' | 'glisse-droite' | 'glisse-haut' | 'zoom' | 'flou' | 'rideau' | 'lumiere' | 'aucune'
export const TRANSITIONS: { id: Transition; label: string }[] = [
  { id: 'fondu', label: 'Fondu enchaîné' },
  { id: 'lumiere', label: 'Éclat de lumière' },
  { id: 'glisse-gauche', label: 'Glissé vers la gauche' },
  { id: 'glisse-droite', label: 'Glissé vers la droite' },
  { id: 'glisse-haut', label: 'Glissé vers le haut' },
  { id: 'zoom', label: 'Zoom doux' },
  { id: 'flou', label: 'Flou' },
  { id: 'rideau', label: 'Rideau' },
  { id: 'aucune', label: 'Coupe franche' },
]
export type MediaKind = 'image' | 'video'
export type Media = {
  id: string
  name: string
  kind: MediaKind
  url: string            // URL publique (ou blob: en mode local)
  orientation?: 'horizontal' | 'vertical' | 'carre'
  duration?: number      // durée naturelle d'une vidéo (s)
  builtin?: boolean      // visuel fourni avec le site
  url_r270?: string      // copie déjà tournée d'un quart de tour (télés LG accrochées debout : la vidéo n'a rien à pivoter)
  created_at: number
}
export type PlayItem = {
  id: string
  media_id: string
  duration: number       // secondes ; 0 = durée de la vidéo
  transition: Transition
  transition_ms: number
  fit: 'cover' | 'contain'
  days?: number[]        // 0 = dimanche … 6 = samedi ; vide = tous les jours
  from?: string          // 'HH:MM'
  to?: string
}
export type Playlist = { id: string; name: string; items: PlayItem[]; updated_at: number }
export type Screen = {
  id: string
  name: string
  orientation: 'horizontal' | 'vertical'
  rotate: 0 | 90 | 180 | 270   // si la télé est posée sur le côté mais sort une image paysage
  playlist_id: string | null
  sync: boolean                // tous les écrans synchronisés changent de visuel ensemble
  last_seen?: number
  local?: boolean               // la télé lit la copie gardée sur son disque au lieu de retélécharger la vidéo à chaque tour
  precise?: boolean             // nouveau correcteur de synchro (activé écran par écran)
  device?: string               // appareil qui affiche l'écran (diagnostic)
  command?: { kind: 'reload' | 'identify'; at: number }
  created_at: number
}

/* ---------- Réglages ---------- */
export type Settings = {
  id: 'main'
  ordering_open: boolean
  prep_minutes: number
  tables: number
  pickup_message: string
  admin_pin: string
  sms_enabled: boolean
  unavailable: string[]      // identifiants des plats en rupture
  sleep_enabled: boolean     // veille des écrans (écran noir, vidéos arrêtées)
  sleep_from: string         // 'HH:MM', heure française
  sleep_to: string
  sleep_after?: number       // la veille ne s'applique qu'à partir de cet instant
}
export const DEFAULT_SETTINGS: Settings = {
  id: 'main', ordering_open: true, prep_minutes: 15, tables: 20,
  pickup_message: 'Votre commande vous attend au comptoir.',
  admin_pin: '2020', sms_enabled: false, unavailable: [],
  sleep_enabled: true, sleep_from: '00:00', sleep_to: '09:00',
}

export type Tables = { orders: Order; screens: Screen; playlists: Playlist; media: Media; settings: Settings }
export type TableName = keyof Tables
