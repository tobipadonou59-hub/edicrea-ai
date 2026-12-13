// Télécommande : le téléphone pilote la Vitrine 3D affichée sur l'ordinateur.
// Liaison directe WebRTC (PeerJS, serveur de mise en relation public et gratuit) +
// BroadcastChannel pour deux onglets du même navigateur. Aucune donnée du projet ne transite :
// seuls des ordres (« ouvrir », « page suivante »…) et un état minimal (titre, page…).

import type { DataConnection, Peer as PeerT, PeerOptions } from 'peerjs'

export type RemoteCmd =
  | { t: 'cmd'; a: 'open' | 'close' | 'next' | 'prev' | 'light' | 'motor' | 'launch' | 'reset' | 'zoomIn' | 'zoomOut' }
  | { t: 'spin'; v: number } // vitesse du plateau demandée (°/s), 0 = relâché
  | { t: 'rot'; dx: number; dy: number } // glisser pour orienter
  | { t: 'hello' }

export interface ShowState {
  kind: 'book' | 'poster'
  title: string
  status: string // « Fermé. », « Ouvert. »…
  open: boolean
  page: string // « 12–13 / 240 »
  light: string // nom de l'ambiance
  lightOn: boolean
  motor: boolean
  speed: number // °/s affichés
  launching: boolean
}

export type RemoteMsg = RemoteCmd | { t: 'state'; s: ShowState } | { t: 'bye' }

const PREFIX = 'edicrea-vitrine-'
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => ALPHA[b % ALPHA.length]).join('')
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
export const remoteUrl = (code: string) => `${location.origin}${location.pathname}?remote=${code}`

/** Options PeerJS facultatives (serveur de mise en relation personnel) : localStorage « edicrea.peer ». */
function peerOptions(): PeerOptions {
  try { return { debug: 0, ...(JSON.parse(localStorage.getItem('edicrea.peer') || '{}') as PeerOptions) } } catch { return { debug: 0 } }
}

async function makePeer(id?: string): Promise<PeerT> {
  const { Peer } = await import('peerjs')
  return id ? new Peer(id, peerOptions()) : new Peer(peerOptions())
}

export type LinkStatus = 'waiting' | 'connected' | 'offline' | 'error'

/** Côté ordinateur : attend les télécommandes et leur diffuse l'état. */
export class RemoteHost {
  private peer: PeerT | null = null
  private conns = new Set<DataConnection>()
  private bc: BroadcastChannel | null = null
  private bcPeers = 0
  private closed = false
  private retry = 0
  lastState: ShowState | null = null

  readonly code: string
  private onCmd: (c: RemoteCmd) => void
  private onStatus: (s: LinkStatus, n: number, info?: string) => void

  constructor(code: string, onCmd: (c: RemoteCmd) => void, onStatus: (s: LinkStatus, n: number, info?: string) => void) {
    this.code = code; this.onCmd = onCmd; this.onStatus = onStatus
    try {
      this.bc = new BroadcastChannel(PREFIX + code)
      this.bc.onmessage = (e) => {
        const m = e.data as RemoteMsg
        if (m.t === 'hello') { this.bcPeers = 1; this.emit(); if (this.lastState) this.bc?.postMessage({ t: 'state', s: this.lastState }) }
        else if (m.t === 'bye') { this.bcPeers = 0; this.emit() }
        else if (m.t !== 'state') this.onCmd(m)
      }
    } catch { /* navigateur sans BroadcastChannel */ }
    void this.open()
  }

  private count() { return [...this.conns].filter((c) => c.open).length + this.bcPeers }
  private emit(info?: string) { const n = this.count(); this.onStatus(n ? 'connected' : this.peer?.open ? 'waiting' : 'offline', n, info) }

  private async open() {
    if (this.closed) return
    try {
      const peer = await makePeer(PREFIX + this.code)
      if (this.closed) { peer.destroy(); return }
      this.peer = peer
      peer.on('open', () => { this.retry = 0; this.emit('') })
      peer.on('connection', (c) => {
        c.on('open', () => { this.conns.add(c); this.emit(); if (this.lastState) void c.send({ t: 'state', s: this.lastState }) })
        c.on('data', (d) => { const m = d as RemoteMsg; if (m.t !== 'state' && m.t !== 'bye' && m.t !== 'hello') this.onCmd(m) })
        const gone = () => { this.conns.delete(c); this.emit() }
        c.on('close', gone); c.on('error', gone)
      })
      peer.on('disconnected', () => { if (!this.closed) { this.emit(); setTimeout(() => { try { peer.reconnect() } catch { /* */ } }, 1500) } })
      peer.on('error', (e) => {
        const type = (e as { type?: string }).type
        if (type === 'unavailable-id') {
          // l'identifiant peut encore être tenu par une session précédente qui se ferme : on réessaie un peu
          try { peer.destroy() } catch { /* */ }
          if (this.retry < 5) { this.retry++; setTimeout(() => void this.open(), 1500); this.emit('Réservation du code…'); return }
          this.onStatus('error', this.count(), 'Ce code est déjà utilisé : générez-en un nouveau.'); return
        }
        this.emit('Serveur de mise en relation injoignable — nouvel essai…')
        if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(type || '') && this.retry < 6) {
          this.retry++
          try { peer.destroy() } catch { /* */ }
          setTimeout(() => void this.open(), 2000 * this.retry)
        }
      })
    } catch (e) { this.onStatus('offline', this.count(), (e as Error).message) }
  }

  broadcast(s: ShowState) {
    this.lastState = s
    const m: RemoteMsg = { t: 'state', s }
    this.conns.forEach((c) => { if (c.open) void c.send(m) })
    this.bc?.postMessage(m)
  }

  close() {
    this.closed = true
    this.conns.forEach((c) => { try { void c.send({ t: 'bye' }); c.close() } catch { /* */ } })
    try { this.peer?.destroy() } catch { /* */ }
    this.bc?.close()
  }
}

/** Côté téléphone : se connecte à l'ordinateur et envoie les ordres. */
export class RemoteClient {
  private peer: PeerT | null = null
  private conn: DataConnection | null = null
  private bc: BroadcastChannel | null = null
  private closed = false
  private viaBc = false
  private tries = 0

  readonly code: string
  private onState: (s: ShowState) => void
  private onStatus: (s: LinkStatus, info?: string) => void

  constructor(code: string, onState: (s: ShowState) => void, onStatus: (s: LinkStatus, info?: string) => void) {
    this.code = code; this.onState = onState; this.onStatus = onStatus
    try {
      this.bc = new BroadcastChannel(PREFIX + code)
      this.bc.onmessage = (e) => {
        const m = e.data as RemoteMsg
        if (m.t === 'state') { this.viaBc = true; this.onState(m.s); this.onStatus('connected') }
      }
      this.bc.postMessage({ t: 'hello' })
    } catch { /* */ }
    void this.open()
  }

  private async open() {
    if (this.closed) return
    this.onStatus('waiting')
    try {
      if (!this.peer || this.peer.destroyed) {
        const p = await makePeer()
        if (this.closed) { p.destroy(); return }
        this.peer = p
        this.peer.on('error', (e) => {
          const type = (e as { type?: string }).type
          if (this.viaBc) return
          this.onStatus('error', type === 'peer-unavailable' ? 'Vitrine introuvable : vérifiez le code et que la Vitrine 3D est ouverte sur l’ordinateur.' : 'Connexion impossible — nouvel essai…')
          this.later()
        })
      }
      const go = () => {
        const c = this.peer!.connect(PREFIX + this.code, { reliable: true })
        this.conn = c
        c.on('open', () => { this.tries = 0; this.onStatus('connected') })
        c.on('data', (d) => { const m = d as RemoteMsg; if (m.t === 'state') this.onState(m.s); else if (m.t === 'bye') { this.onStatus('offline', 'La Vitrine 3D a été fermée sur l’ordinateur.') } })
        c.on('close', () => { if (!this.closed && !this.viaBc) { this.onStatus('offline', 'Connexion perdue — reconnexion…'); this.later() } })
      }
      if (this.peer.open) go(); else this.peer.on('open', go)
    } catch (e) { if (!this.viaBc) this.onStatus('error', (e as Error).message) }
  }

  private later() {
    if (this.closed || this.tries > 8) return
    this.tries++
    setTimeout(() => { if (!this.conn?.open) void this.open() }, 1500 + this.tries * 800)
  }

  retryNow() { this.tries = 0; try { this.conn?.close() } catch { /* */ } void this.open() }

  send(c: RemoteCmd) {
    if (this.conn?.open) void this.conn.send(c)
    else this.bc?.postMessage(c)
  }

  close() {
    this.closed = true
    this.bc?.postMessage({ t: 'bye' })
    this.bc?.close()
    try { this.conn?.close(); this.peer?.destroy() } catch { /* */ }
  }
}
