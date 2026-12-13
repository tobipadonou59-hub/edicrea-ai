import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import QRCode from 'qrcode'
import { X, Smartphone, BookOpen, BookX, ChevronLeft, ChevronRight, Lightbulb, RotateCw, Play, Square, Copy, RefreshCcw, ZoomIn, ZoomOut, Crosshair, QrCode } from 'lucide-react'
import { useStore } from '../../lib/store'
import type { Project } from '../../lib/types'
import { useLayout } from '../book/useLayout'
import { PageView } from '../book/PageView'
import { renderDesign } from '../../graphics/render'
import { RemoteHost, newCode, remoteUrl, type LinkStatus, type RemoteCmd, type ShowState } from '../../lib/remote'

/* ─────────── Ambiances lumineuses ─────────── */
const LIGHTS = [
  { name: 'Studio', bg: 'radial-gradient(ellipse at 50% 38%, #3a3d44 0%, #1b1d22 45%, #0b0c0f 100%)', spot: 'rgba(255,255,255,.22)', tint: 'rgba(255,255,255,0)', glow: 'rgba(255,255,255,.10)' },
  { name: 'Chaud', bg: 'radial-gradient(ellipse at 50% 38%, #5a3d22 0%, #2a1a10 45%, #0e0805 100%)', spot: 'rgba(255,196,120,.30)', tint: 'rgba(255,170,80,.10)', glow: 'rgba(255,170,80,.22)' },
  { name: 'Nuit', bg: 'radial-gradient(ellipse at 50% 38%, #1c2a4a 0%, #0d1428 45%, #04060d 100%)', spot: 'rgba(120,170,255,.26)', tint: 'rgba(60,110,255,.12)', glow: 'rgba(80,140,255,.35)' },
  { name: 'Galerie', bg: 'radial-gradient(ellipse at 50% 38%, #f6f3ec 0%, #e4dfd3 55%, #cfc8b8 100%)', spot: 'rgba(255,255,255,.35)', tint: 'rgba(255,255,255,0)', glow: 'rgba(0,0,0,.05)' },
]
const IDLE_SPEED = 24 // °/s, plateau au ralenti
const MAX_SPEED = 360

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const norm = (a: number) => ((a % 360) + 540) % 360 - 180

interface Faces { front: string; back: string; spine: string }

/** Images des faces de la couverture (ou de l'affiche) à partir du document Fabric. */
function useFaces(project: Project): Faces | null {
  const [faces, setFaces] = useState<Faces | null>(null)
  const d = project.book ? project.book.cover.design : project.poster?.design
  useEffect(() => {
    let cancel = false
    void (async () => {
      if (!d?.json) { setFaces(null); return }
      const mult = Math.min(1.4, 1400 / Math.max(d.width, d.height))
      if (project.book && d.coverGuides) {
        const g = d.coverGuides, top = g.bleed, h = d.height - 2 * g.bleed, f = g.flap || 0
        const [back, spine, front] = await Promise.all([
          renderDesign(d.json, d.width, d.height, mult * 1.6, { left: g.bleed + f, top, width: g.back, height: h }),
          renderDesign(d.json, d.width, d.height, mult * 1.6, { left: g.bleed + f + g.back, top, width: Math.max(1, g.spine), height: h }),
          renderDesign(d.json, d.width, d.height, mult * 1.6, { left: g.bleed + f + g.back + g.spine, top, width: g.front, height: h }),
        ])
        if (!cancel) setFaces({ front, back, spine })
      } else {
        const b = (d.bleedMm || 0) * (d.unitsPerMm || 0)
        const front = await renderDesign(d.json, d.width, d.height, mult * 1.6, { left: b, top: b, width: d.width - 2 * b, height: d.height - 2 * b })
        if (!cancel) setFaces({ front, back: '', spine: '' })
      }
    })().catch(() => { if (!cancel) setFaces(null) })
    return () => { cancel = true }
  }, [d]) // eslint-disable-line react-hooks/exhaustive-deps
  return faces
}

/** Couverture de remplacement quand aucune n'a encore été conçue. */
function PlainCover({ title, author, w, h, back }: { title: string; author: string; w: number; h: number; back?: boolean }) {
  return (
    <div style={{ width: w, height: h, background: 'linear-gradient(160deg,#1f3b57,#0f1d2c)', color: '#f4efe4' }} className="flex flex-col items-center justify-center p-6 text-center">
      {!back && <><div style={{ fontFamily: 'var(--font-display)', fontSize: Math.max(18, w / 11), lineHeight: 1.1 }}>{title || 'Sans titre'}</div><div className="mt-3 h-px w-12 bg-[#b8893a]" /><div className="mt-3 text-[12px] uppercase tracking-[.2em] opacity-80">{author}</div></>}
      {back && <div className="text-[11px] opacity-60">EDICREA AI</div>}
    </div>
  )
}

const paperEdge = (dir: 'v' | 'h') => `repeating-linear-gradient(${dir === 'v' ? '90deg' : '0deg'}, #f6f2e8 0px, #f6f2e8 1.2px, #ddd5c4 1.6px, #f3eee2 2.2px)`

export default function Showroom({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project)!
  const kind: 'book' | 'poster' = project.book ? 'book' : 'poster'
  const book = project.book
  const info = book?.cover.info
  const title = info?.title || project.name
  const faces = useFaces(project)
  const { res } = useLayout(book || null)
  const pages = kind === 'book' ? res?.pages || [] : []
  const L = book?.layout

  /* ─── dimensions ─── */
  const [vw, setVw] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))
  useEffect(() => { const f = () => setVw({ w: window.innerWidth, h: window.innerHeight }); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f) }, [])
  const dim = useMemo(() => {
    let wmm = 148, hmm = 210
    if (L) { wmm = L.width; hmm = L.height }
    else if (project.poster?.design) { const d = project.poster.design; const b = (d.bleedMm || 0) * (d.unitsPerMm || 0); wmm = d.width - 2 * b; hmm = d.height - 2 * b }
    const maxH = Math.min(vw.h * 0.56, 520), maxW = Math.min(vw.w * (kind === 'book' ? 0.34 : 0.5), 420)
    const s = Math.min(maxW / wmm, maxH / hmm)
    const sheets = Math.max(pages.length, 40) / 2
    const T = kind === 'book' ? Math.max(8, Math.min(64, sheets * (info?.paperThickness || 0.1) * s)) : 14
    return { s, W: wmm * s, H: hmm * s, T }
  }, [L, project.poster?.design, vw, kind, pages.length, info?.paperThickness])
  const { s, W, H, T } = dim

  /* ─── état de la scène ─── */
  const [open, setOpen] = useState(false)
  const [turned, setTurned] = useState(0) // feuilles tournées
  const [lightIdx, setLightIdx] = useState(0)
  const [lightOn, setLightOn] = useState(true)
  const [frame, setFrame] = useState(true)
  const [zoom, setZoom] = useState(1)
  const [motor, setMotor] = useState(false)
  const [launching, setLaunching] = useState(false)
  const [smooth, setSmooth] = useState(true)
  const [hint, setHint] = useState('')
  const ang = useRef({ yaw: -28, pitch: -6 })
  const [, force] = useState(0)
  const redraw = () => force((n) => n + 1)
  const speed = useRef({ cur: 0, target: 0 })
  const [shownSpeed, setShownSpeed] = useState(0)
  const runId = useRef(0)
  const leaves = Math.ceil(pages.length / 2)

  const setAngles = (yaw: number, pitch: number, anim = true) => { setSmooth(anim); ang.current = { yaw, pitch: Math.max(-40, Math.min(30, pitch)) }; redraw() }

  /* ─── plateau tournant (boucle d'animation) ─── */
  useEffect(() => {
    let raf = 0, last = performance.now(), lastShown = -1
    const loop = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000); last = t
      const sp = speed.current
      const target = motor ? Math.max(IDLE_SPEED, sp.target) : 0
      sp.cur += (target - sp.cur) * Math.min(1, dt * (target > sp.cur ? 2.2 : 1.6))
      if (Math.abs(sp.cur) > 0.3) { ang.current.yaw = norm(ang.current.yaw + sp.cur * dt); setSmooth(false); redraw() }
      const shown = Math.round(sp.cur)
      if (shown !== lastShown && (Math.abs(shown - lastShown) >= 2 || shown === 0)) { lastShown = shown; setShownSpeed(shown) }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [motor])

  /* ─── actions ─── */
  const doOpen = useCallback(() => { if (kind === 'poster') { setFrame(true); return } if (!open) { setOpen(true); setTurned(0); if (!motor) setAngles(-12, -4) } }, [kind, open, motor])
  const doClose = useCallback(() => { if (kind === 'poster') { setFrame(false); return } setTurned(0); setTimeout(() => setOpen(false), turned ? 450 : 0) }, [kind, turned])
  const next = useCallback(() => { if (kind === 'poster') { setZoom((z) => Math.min(1.8, z + 0.15)); return } if (!open) { doOpen(); return } setTurned((t) => Math.min(leaves - 1, t + 1)) }, [kind, open, leaves, doOpen])
  const prev = useCallback(() => { if (kind === 'poster') { setZoom((z) => Math.max(0.6, z - 0.15)); return } if (!open) return; if (turned === 0) doClose(); else setTurned((t) => Math.max(0, t - 1)) }, [kind, open, turned, doClose])
  const light = useCallback(() => {
    if (!lightOn) { setLightOn(true); setLightIdx(0) }
    else if (lightIdx < LIGHTS.length - 1) setLightIdx(lightIdx + 1)
    else setLightOn(false)
  }, [lightOn, lightIdx])
  const toggleMotor = useCallback(() => { runId.current++; setLaunching(false); setMotor((m) => { if (m) speed.current.target = 0; return !m }) }, [])
  const reset = useCallback(() => { runId.current++; setLaunching(false); setMotor(false); speed.current = { cur: 0, target: 0 }; setZoom(1); setAngles(-28, -6) }, [])

  const launch = useCallback(async () => {
    if (launching) { runId.current++; setLaunching(false); return }
    const id = ++runId.current
    const alive = () => runId.current === id
    setLaunching(true); setMotor(false); speed.current = { cur: 0, target: 0 }
    setLightOn(true); setZoom(1)
    const step = async (fn: () => void, ms: number) => { if (!alive()) throw new Error('stop'); fn(); await sleep(ms) }
    try {
      if (kind === 'book') {
        await step(() => { setTurned(0); setOpen(false); setAngles(-28, -6) }, 700)
        await step(() => setAngles(-160, -8), 1500)
        await step(() => setAngles(-250, -4), 1400)
        await step(() => setAngles(-350, -10), 1400)
        await step(() => { ang.current.yaw = norm(ang.current.yaw); setAngles(-8, -4, false) }, 60)
        await step(() => setOpen(true), 1300)
        for (let i = 1; i <= Math.min(4, leaves - 1); i++) await step(() => setTurned(i), 1100)
        await step(() => setTurned(0), 900)
        await step(() => setOpen(false), 1100)
        await step(() => { setLightIdx(2); setAngles(-30, -8) }, 900)
      } else {
        await step(() => { setFrame(true); setAngles(-40, -6) }, 900)
        await step(() => setAngles(35, -10), 1600)
        await step(() => { setZoom(1.35); setAngles(0, 0) }, 1600)
        await step(() => { setZoom(1); setLightIdx(1); setAngles(-22, -6) }, 1400)
      }
    } catch { /* interrompu */ }
    if (alive()) setLaunching(false)
  }, [launching, kind, leaves])

  const handle = useCallback((c: RemoteCmd) => {
    if (c.t === 'cmd') {
      navigator.vibrate?.(0)
      if (c.a === 'open') doOpen(); else if (c.a === 'close') doClose(); else if (c.a === 'next') next(); else if (c.a === 'prev') prev()
      else if (c.a === 'light') light(); else if (c.a === 'motor') toggleMotor(); else if (c.a === 'launch') void launch(); else if (c.a === 'reset') reset()
      else if (c.a === 'zoomIn') setZoom((z) => Math.min(1.8, z + 0.15)); else if (c.a === 'zoomOut') setZoom((z) => Math.max(0.6, z - 0.15))
    } else if (c.t === 'spin') {
      if (!motor) { setHint(c.v > 0 ? 'Démarrez d’abord le plateau (bouton PLATEAU).' : ''); return }
      setHint(''); speed.current.target = Math.max(0, Math.min(MAX_SPEED, c.v))
    } else if (c.t === 'rot') {
      if (launching) return
      setAngles(norm(ang.current.yaw + c.dx * 0.5), ang.current.pitch - c.dy * 0.3, false)
    }
  }, [doOpen, doClose, next, prev, light, toggleMotor, launch, reset, motor, launching])
  const handleRef = useRef(handle)
  handleRef.current = handle

  /* ─── télécommande ─── */
  const [code, setCode] = useState(() => newCode())
  const [link, setLink] = useState<{ s: LinkStatus; n: number; info?: string }>({ s: 'waiting', n: 0 })
  const [qr, setQr] = useState('')
  const [showPair, setShowPair] = useState(true)
  const host = useRef<RemoteHost | null>(null)
  useEffect(() => {
    const h = new RemoteHost(code, (c) => handleRef.current(c), (st, n, info) => setLink({ s: st, n, info }))
    host.current = h
    void QRCode.toDataURL(remoteUrl(code), { margin: 1, width: 320, color: { dark: '#0b0c0f', light: '#ffffff' } }).then(setQr)
    return () => { h.close(); host.current = null }
  }, [code])
  useEffect(() => { if (link.n > 0) setShowPair(false) }, [link.n])

  const pageLabel = kind === 'book' && open && pages.length
    ? `${[pages[turned * 2 - 1]?.label, pages[turned * 2]?.label].filter(Boolean).join('–')} / ${pages.length}`
    : ''
  const status = launching ? 'Présentation.' : motor ? (shownSpeed > IDLE_SPEED + 10 ? 'En piste.' : 'Plateau en marche.') : kind === 'book' ? (open ? (turned ? 'Lecture.' : 'Ouvert.') : 'Fermé.') : (frame ? 'Encadrée.' : 'Sans cadre.')
  const state: ShowState = { kind, title, status, open: kind === 'book' ? open : frame, page: pageLabel, light: lightOn ? LIGHTS[lightIdx].name : 'Éteintes', lightOn, motor, speed: Math.max(0, shownSpeed), launching }
  const stateKey = JSON.stringify(state)
  useEffect(() => { host.current?.broadcast(state) }, [stateKey, code]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ─── clavier et souris ─── */
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input,textarea')) return
      if (e.key === 'Escape') onClose()
      else if (e.key === ' ') { e.preventDefault(); if (kind === 'book') { if (open) doClose(); else doOpen() } else setFrame((f) => !f) }
      else if (e.key === 'ArrowRight') next(); else if (e.key === 'ArrowLeft') prev()
      else if (e.key.toLowerCase() === 'l') light(); else if (e.key.toLowerCase() === 'm') toggleMotor()
      else if (e.key.toLowerCase() === 'p') void launch(); else if (e.key.toLowerCase() === 'r') reset()
      else if (e.key === '+') setZoom((z) => Math.min(1.8, z + 0.15)); else if (e.key === '-') setZoom((z) => Math.max(0.6, z - 0.15))
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose, kind, open, doOpen, doClose, next, prev, light, toggleMotor, launch, reset])
  const drag = useRef<{ x: number; y: number } | null>(null)
  const onDown = (e: React.PointerEvent) => { if ((e.target as HTMLElement).closest('button,[data-ui]')) return; drag.current = { x: e.clientX, y: e.clientY }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) }
  const onMove = (e: React.PointerEvent) => { const d = drag.current; if (!d) return; handle({ t: 'rot', dx: e.clientX - d.x, dy: e.clientY - d.y }); drag.current = { x: e.clientX, y: e.clientY } }
  const onUp = () => { drag.current = null }
  const onWheel = (e: React.WheelEvent) => setZoom((z) => Math.max(0.6, Math.min(1.8, z - e.deltaY * 0.0012)))

  /* ─── rendu 3D ─── */
  const Lt = LIGHTS[lightIdx]
  const { yaw, pitch } = ang.current
  const rad = (yaw * Math.PI) / 180
  const shadeFront = 0.5 * (1 - Math.max(0, Math.cos(rad)))
  const shadeSide = 0.15 + 0.5 * (1 - Math.abs(Math.sin(rad)))
  const shift = kind === 'book' && open ? W / 2 : 0
  const trans = smooth ? 'transform 1.25s cubic-bezier(.22,.8,.25,1)' : 'none'
  const dark = lightIdx !== 3 || !lightOn
  const leafWin = open ? [turned - 2, turned - 1, turned, turned + 1].filter((i) => i >= 0 && i < leaves) : []
  const paper = '#fbf8f1'

  const coverFront = faces?.front ? <img src={faces.front} draggable={false} style={{ width: W, height: H }} /> : <PlainCover title={title} author={info?.author || ''} w={W} h={H} />
  const coverBack = faces?.back ? <img src={faces.back} draggable={false} style={{ width: W, height: H }} /> : <PlainCover title={title} author="" w={W} h={H} back />

  const face = (style: React.CSSProperties, children?: React.ReactNode, shade = 0) => (
    <div className="absolute" style={{ backfaceVisibility: 'hidden', ...style }}>{children}{shade > 0 && <div className="pointer-events-none absolute inset-0" style={{ background: `rgba(0,0,0,${shade})` }} />}</div>
  )

  return createPortal(
    <div className="fixed inset-0 z-[200] select-none overflow-hidden text-white" style={{ background: lightOn ? Lt.bg : '#050506', transition: 'background .8s' }} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onWheel={onWheel}>
      {/* faisceau du projecteur */}
      <div className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2" style={{ width: Math.max(W * 3.2, 700), height: '85%', background: `radial-gradient(ellipse 50% 100% at 50% 0%, ${lightOn ? Lt.spot : 'transparent'} 0%, transparent 70%)`, transition: 'background .8s', clipPath: 'polygon(38% 0, 62% 0, 100% 100%, 0 100%)', filter: 'blur(6px)' }} />
      {/* sol */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[34%]" style={{ background: `linear-gradient(to bottom, transparent, ${dark ? 'rgba(0,0,0,.55)' : 'rgba(0,0,0,.08)'})` }} />

      {/* en-tête */}
      <div data-ui className="absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-3 px-5 py-4" style={{ color: dark ? '#fff' : '#16181b' }}>
        <div className="min-w-0">
          <div className="text-[11px] uppercase tracking-[.25em] opacity-60">EDICREA · Vitrine 3D</div>
          <div className="truncate text-[15px] font-semibold">{title}</div>
        </div>
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px]" style={{ background: dark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.06)' }}>
            <span className="h-2 w-2 rounded-full" style={{ background: link.n ? '#3ddc84' : link.s === 'waiting' ? '#f5b740' : '#e5484d', boxShadow: link.n ? '0 0 8px #3ddc84' : 'none' }} />
            {link.n ? `${link.n} télécommande${link.n > 1 ? 's' : ''}` : link.s === 'waiting' ? 'Prête à appairer' : 'Hors ligne'}
          </span>
          <button className="rounded-full p-2 hover:bg-white/10" title="Appairer un téléphone" onClick={() => setShowPair((v) => !v)}><QrCode size={18} /></button>
          <button className="rounded-full p-2 hover:bg-white/10" title="Fermer (Échap)" onClick={onClose}><X size={20} /></button>
        </div>
      </div>

      {/* scène */}
      <div className="absolute inset-0 flex items-center justify-center" style={{ perspective: 2000, perspectiveOrigin: '50% 40%' }}>
        <div style={{ transform: `scale(${zoom})`, transition: 'transform .5s', transformStyle: 'preserve-3d' }}>
          <div style={{ width: W, height: H, transformStyle: 'preserve-3d', transform: `rotateX(${pitch}deg) rotateY(${yaw}deg)`, transition: trans }}
            className="relative">
            <div style={{ position: 'absolute', inset: 0, transformStyle: 'preserve-3d', transform: `translateX(${shift}px)`, transition: 'transform 1.1s cubic-bezier(.22,.8,.25,1)' }} className="absolute">
              {kind === 'book' ? (<>
                {/* 4e de couverture */}
                {face({ width: W, height: H, transform: `translateZ(${-T / 2}px) rotateY(180deg)`, boxShadow: '0 0 0 .5px rgba(0,0,0,.4)' }, coverBack, 0.5 * (1 - Math.max(0, -Math.cos(rad))))}
                {/* dos */}
                {face({ left: -T / 2, width: T, height: H, transform: 'rotateY(-90deg)' }, faces?.spine ? <img src={faces.spine} draggable={false} style={{ width: T, height: H }} /> : <div style={{ width: T, height: H, background: '#13283d' }} />, Math.max(0, shadeSide - 0.15) * (Math.sin(rad) < 0 ? 0.4 : 1))}
                {/* tranche (gouttière) */}
                {face({ left: W - T / 2 - 2, top: 3, width: T - 2, height: H - 6, transform: 'rotateY(90deg)', background: paperEdge('v') }, null, Math.max(0, shadeSide - 0.1))}
                {/* tête et pied */}
                {face({ top: -T / 2 + 3, left: 1, width: W - 4, height: T - 2, transform: 'rotateX(90deg)', background: paperEdge('h') }, null, 0.12)}
                {face({ top: H - T / 2 - 3, left: 1, width: W - 4, height: T - 2, transform: 'rotateX(-90deg)', background: paperEdge('h') }, null, 0.35)}
                {/* bloc de pages (fond) */}
                {face({ width: W - 3, height: H - 6, top: 3, transform: `translateZ(${T / 2 - 1.5}px)`, background: paper })}
                {/* feuilles */}
                {leafWin.map((i) => {
                  const isT = i < turned
                  const z = isT ? T / 2 + 0.6 + (i - (turned - 3)) * 0.35 : T / 2 - 0.6 - (i - turned) * 0.35
                  const pf = pages[i * 2], pb = pages[i * 2 + 1]
                  return (
                    <div key={i} className="absolute" style={{ width: W - 3, height: H - 6, top: 3, transformStyle: 'preserve-3d', transformOrigin: 'left center', transform: `translateZ(${z}px) rotateY(${isT ? -179.4 : 0}deg)`, transition: 'transform 1s cubic-bezier(.45,.05,.25,1)' }}>
                      <div className="absolute inset-0 overflow-hidden" style={{ backfaceVisibility: 'hidden', background: paper }}>
                        {pf && L && <div style={{ transform: `scale(${(W - 3) / W}, ${(H - 6) / H})`, transformOrigin: '0 0' }}><PageView page={pf} L={L} scale={s} guides={false} /></div>}
                        <div className="pointer-events-none absolute inset-y-0 left-0 w-8" style={{ background: 'linear-gradient(to right, rgba(0,0,0,.18), transparent)' }} />
                      </div>
                      <div className="absolute inset-0 overflow-hidden" style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)', background: paper }}>
                        {pb && L && <div style={{ transform: `scale(${(W - 3) / W}, ${(H - 6) / H})`, transformOrigin: '0 0' }}><PageView page={pb} L={L} scale={s} guides={false} /></div>}
                        <div className="pointer-events-none absolute inset-y-0 right-0 w-8" style={{ background: 'linear-gradient(to left, rgba(0,0,0,.18), transparent)' }} />
                      </div>
                    </div>
                  )
                })}
                {/* 1re de couverture (s'ouvre sur sa charnière) */}
                <div className="absolute" style={{ width: W, height: H, transformStyle: 'preserve-3d', transformOrigin: 'left center', transform: `translateZ(${T / 2 + (open ? 0.3 : 0)}px) rotateY(${open ? -178 : 0}deg)`, transition: 'transform 1.2s cubic-bezier(.45,.05,.2,1)' }}>
                  <div className="absolute inset-0" style={{ backfaceVisibility: 'hidden' }}>
                    {coverFront}
                    <div className="pointer-events-none absolute inset-y-0 left-0 w-[4%]" style={{ background: 'linear-gradient(to right, rgba(0,0,0,.35), rgba(255,255,255,.08), transparent)' }} />
                    <div className="pointer-events-none absolute inset-0" style={{ background: `linear-gradient(115deg, rgba(255,255,255,${lightOn ? 0.16 : 0.04}) 0%, transparent 38%), rgba(0,0,0,${shadeFront})` }} />
                  </div>
                  <div className="absolute inset-0" style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)', background: '#f1ece1', boxShadow: 'inset -10px 0 18px rgba(0,0,0,.12)' }} />
                </div>
              </>) : (<>
                {/* affiche encadrée */}
                {face({ width: W, height: H, transform: `translateZ(${-T / 2}px) rotateY(180deg)`, background: '#2a2622' })}
                {frame && <>
                  {face({ left: -T / 2, width: T, height: H, transform: 'rotateY(-90deg)', background: '#151515' }, null, shadeSide * 0.6)}
                  {face({ left: W - T / 2, width: T, height: H, transform: 'rotateY(90deg)', background: '#151515' }, null, shadeSide * 0.6)}
                  {face({ top: -T / 2, width: W, height: T, transform: 'rotateX(90deg)', background: '#222' })}
                  {face({ top: H - T / 2, width: W, height: T, transform: 'rotateX(-90deg)', background: '#0d0d0d' })}
                </>}
                {face({ width: W, height: H, transform: `translateZ(${T / 2}px)`, ...(frame ? { boxShadow: 'inset 0 0 0 10px #151515, inset 0 0 0 11px #333' } : {}) },
                  <div style={{ width: W, height: H, padding: frame ? 10 : 0 }}>
                    <div className="relative h-full w-full overflow-hidden" style={{ boxShadow: frame ? 'inset 0 2px 8px rgba(0,0,0,.5)' : undefined }}>
                      {faces?.front ? <img src={faces.front} draggable={false} className="h-full w-full" /> : <PlainCover title={title} author="" w={W} h={H} />}
                      <div className="pointer-events-none absolute inset-0" style={{ background: `linear-gradient(115deg, rgba(255,255,255,${lightOn ? 0.18 : 0.04}) 0%, transparent 40%), rgba(0,0,0,${shadeFront})` }} />
                    </div>
                  </div>)}
              </>)}
            </div>
          </div>
          {/* ombre portée + reflet lumineux */}
          <div className="pointer-events-none absolute left-1/2 -translate-x-1/2" style={{ top: H + 28, width: (open ? W * 2.2 : W * 1.4), height: 46, borderRadius: '50%', background: 'radial-gradient(closest-side, rgba(0,0,0,.6), transparent)', transition: 'width 1s', filter: 'blur(4px)' }} />
          {lightOn && <div className="pointer-events-none absolute left-1/2 -translate-x-1/2" style={{ top: H + 16, width: W * 2.6, height: 90, borderRadius: '50%', background: `radial-gradient(closest-side, ${Lt.glow}, transparent)`, filter: 'blur(10px)' }} />}
        </div>
      </div>
      {lightOn && <div className="pointer-events-none absolute inset-0" style={{ background: Lt.tint, mixBlendMode: 'soft-light' }} />}

      {/* textes façon tableau de bord */}
      <div data-ui className="pointer-events-none absolute bottom-24 left-6 md:left-10" style={{ color: dark ? '#fff' : '#16181b' }}>
        <div className="text-[44px] font-light leading-none tracking-tight md:text-[64px]">{status}</div>
        <div className="mt-3 max-w-sm text-[13px] opacity-70">
          {hint || (kind === 'book'
            ? open ? `Pages ${pageLabel}. Tournez les pages depuis le téléphone ou avec les flèches.` : 'Ouvrez le livre, faites-le tourner, changez la lumière : tout se pilote depuis votre téléphone.'
            : 'Encadrez, éclairez et faites pivoter l’affiche depuis votre téléphone.')}
        </div>
        <div className="mt-2 text-[12px] opacity-50">Lumière : {lightOn ? Lt.name : 'éteinte'}</div>
      </div>
      <div data-ui className="pointer-events-none absolute bottom-24 right-6 text-right md:right-10" style={{ color: dark ? '#fff' : '#16181b' }}>
        <div className="text-[44px] font-light tabular-nums leading-none md:text-[56px]" style={{ color: motor ? undefined : 'currentColor', opacity: motor ? 1 : 0.35 }}>{Math.max(0, shownSpeed).toLocaleString('fr-FR')}</div>
        <div className="text-[11px] uppercase tracking-[.2em] opacity-60">°/s · plateau</div>
      </div>

      {/* barre de commandes (souris) */}
      <div data-ui className="absolute inset-x-0 bottom-5 z-10 flex justify-center px-3">
        <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-white/10 bg-black/55 p-1.5 backdrop-blur-md">
          {kind === 'book' ? <>
            <Ctl icon={open ? BookX : BookOpen} label={open ? 'Fermer' : 'Ouvrir'} onClick={() => (open ? doClose() : doOpen())} />
            <Ctl icon={ChevronLeft} label="Page préc." onClick={prev} disabled={!open} />
            <Ctl icon={ChevronRight} label="Page suiv." onClick={next} />
          </> : <>
            <Ctl icon={Square} label={frame ? 'Sans cadre' : 'Cadre'} onClick={() => setFrame((f) => !f)} />
            <Ctl icon={ZoomOut} label="Zoom −" onClick={() => setZoom((z) => Math.max(0.6, z - 0.15))} />
            <Ctl icon={ZoomIn} label="Zoom +" onClick={() => setZoom((z) => Math.min(1.8, z + 0.15))} />
          </>}
          <Ctl icon={Lightbulb} label={lightOn ? Lt.name : 'Éteint'} onClick={light} active={lightOn} />
          <Ctl icon={RotateCw} label={motor ? 'Arrêter' : 'Plateau'} onClick={toggleMotor} active={motor} />
          <Ctl icon={Crosshair} label="Recentrer" onClick={reset} />
          <Ctl icon={launching ? Square : Play} label={launching ? 'Stop' : 'Présentation'} onClick={() => void launch()} active={launching} />
          <Ctl icon={Smartphone} label="Téléphone" onClick={() => setShowPair(true)} />
        </div>
      </div>

      {/* appairage */}
      {showPair && (
        <div data-ui className="absolute right-4 top-16 z-20 w-[300px] rounded-2xl border border-white/10 bg-[#111317]/95 p-5 text-white shadow-2xl backdrop-blur-md">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-[14px] font-semibold">Pilotez depuis votre téléphone</div>
              <div className="mt-1 text-[12px] text-white/60">Scannez le code avec l’appareil photo.</div>
            </div>
            <button className="rounded-full p-1 hover:bg-white/10" onClick={() => setShowPair(false)}><X size={16} /></button>
          </div>
          <div className="mt-4 flex justify-center">{qr ? <img src={qr} className="h-48 w-48 rounded-xl bg-white p-2" /> : <div className="h-48 w-48 rounded-xl bg-white/10" />}</div>
          <div className="mt-4 text-center">
            <div className="text-[11px] uppercase tracking-[.2em] text-white/50">ou saisissez le code</div>
            <div className="mt-1 font-mono text-[28px] font-semibold tracking-[.3em]">{code}</div>
          </div>
          <div className="mt-3 flex gap-2">
            <button className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-white/10 py-2 text-[12px] hover:bg-white/15" onClick={() => void navigator.clipboard?.writeText(remoteUrl(code))}><Copy size={13} /> Copier le lien</button>
            <button className="flex items-center justify-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-[12px] hover:bg-white/15" title="Nouveau code" onClick={() => setCode(newCode())}><RefreshCcw size={13} /></button>
          </div>
          <div className="mt-3 flex items-center gap-2 text-[12px]">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: link.n ? '#3ddc84' : link.s === 'waiting' ? '#f5b740' : '#e5484d' }} />
            <span className="text-white/70">{link.info || (link.n ? 'Téléphone connecté.' : link.s === 'waiting' ? 'En attente du téléphone…' : 'Connexion au serveur de mise en relation…')}</span>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-white/40">Liaison directe et chiffrée entre vos deux appareils (WebRTC). Seules les commandes transitent, jamais votre manuscrit. Aucun compte n’est nécessaire sur le téléphone.</p>
        </div>
      )}
    </div>,
    document.body,
  )
}

function Ctl({ icon: Icon, label, onClick, active, disabled }: { icon: typeof X; label: string; onClick: () => void; active?: boolean; disabled?: boolean }) {
  return (
    <button disabled={disabled} onClick={onClick} className={'flex min-w-[64px] flex-col items-center gap-0.5 rounded-full px-3 py-1.5 text-[10.5px] text-white/80 transition hover:bg-white/10 disabled:opacity-30 ' + (active ? '!bg-white !text-black' : '')}>
      <Icon size={16} /> <span className="whitespace-nowrap">{label}</span>
    </button>
  )
}

