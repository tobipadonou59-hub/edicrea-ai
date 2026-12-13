import { useEffect, useRef, useState } from 'react'
import { BookOpen, BookX, ChevronLeft, ChevronRight, Lightbulb, Square, ZoomIn, ZoomOut, Crosshair, Move } from 'lucide-react'
import { RemoteClient, cleanCode, type LinkStatus, type RemoteCmd, type ShowState } from '../../lib/remote'

const buzz = (ms = 12) => { try { navigator.vibrate?.(ms) } catch { /* */ } }
const HOLD_MS = 800

/** Écran télécommande (téléphone), ouvert via ?remote=CODE. Aucun compte requis. */
export default function RemoteApp({ initialCode }: { initialCode: string }) {
  const [code, setCode] = useState(cleanCode(initialCode))
  const [typed, setTyped] = useState('')
  const [st, setSt] = useState<ShowState | null>(null)
  const [link, setLink] = useState<{ s: LinkStatus; info?: string }>({ s: 'waiting' })
  const client = useRef<RemoteClient | null>(null)

  useEffect(() => {
    document.title = 'Télécommande · EDICREA'
    document.getElementById('splash')?.remove()
  }, [])
  useEffect(() => {
    if (code.length !== 6) return
    const c = new RemoteClient(code, setSt, (s, info) => setLink({ s, info }))
    client.current = c
    const url = new URL(location.href); url.searchParams.set('remote', code); history.replaceState(null, '', url)
    return () => { c.close(); client.current = null }
  }, [code])

  const send = (c: RemoteCmd) => { buzz(); client.current?.send(c) }

  if (code.length !== 6) return (
    <Shell>
      <div className="flex flex-1 flex-col justify-center">
        <div className="text-[12px] uppercase tracking-[.25em] text-white/50">EDICREA · Télécommande</div>
        <h1 className="mt-3 text-[40px] font-light leading-tight">Appairer.</h1>
        <p className="mt-2 text-[14px] text-white/60">Ouvrez la Vitrine 3D sur l’ordinateur et saisissez le code affiché, ou scannez son QR code.</p>
        <input autoFocus inputMode="text" autoCapitalize="characters" value={typed} onChange={(e) => setTyped(cleanCode(e.target.value))} placeholder="ABC123"
          className="mt-8 w-full rounded-2xl border border-white/15 bg-white/5 px-4 py-4 text-center font-mono text-[30px] tracking-[.35em] text-white outline-none placeholder:text-white/20 focus:border-white/40" />
        <button disabled={typed.length !== 6} onClick={() => setCode(typed)} className="mt-4 w-full rounded-2xl bg-white py-4 text-[15px] font-semibold text-black disabled:opacity-30">Connecter</button>
      </div>
    </Shell>
  )

  const connected = link.s === 'connected' && !!st
  const book = st?.kind !== 'poster'
  const live = st?.motor
  const head = !st ? 'Connexion…' : live ? null : st.status

  return (
    <Shell>
      {/* en-tête */}
      <div className="flex items-center justify-between text-[12px]">
        <span className="truncate font-semibold uppercase tracking-[.12em] text-white/80">{st?.title || 'EDICREA'}</span>
        <span className="flex shrink-0 items-center gap-1.5 text-white/60">
          <span className="h-2 w-2 rounded-full" style={{ background: connected ? '#3ddc84' : link.s === 'waiting' ? '#f5b740' : '#e5484d', boxShadow: connected ? '0 0 8px #3ddc84' : 'none' }} />
          {connected ? 'Connecté' : link.s === 'waiting' ? 'Connexion…' : 'Déconnecté'}
        </span>
      </div>

      {/* grand état */}
      <div className="mt-5 flex min-h-[64px] items-end gap-2">
        {head !== null ? <h1 className="text-[46px] font-light leading-none tracking-tight">{head?.replace(/\.$/, '')}</h1>
          : <><span className="text-[54px] font-light tabular-nums leading-none">{(st?.speed || 0).toLocaleString('fr-FR')}</span><span className="mb-2 text-[12px] text-white/50">°/s</span></>}
      </div>
      <div className="mt-1 h-5 text-[13px] text-white/50">{st?.page ? `Pages ${st.page}` : st ? `Lumière : ${st.light}` : ''}</div>

      {/* boutons ronds */}
      <div className="mt-6 grid grid-cols-4 gap-2">
        {book ? <>
          <Round icon={BookOpen} label="Ouvrir" on={!!st?.open} onClick={() => send({ t: 'cmd', a: 'open' })} />
          <Round icon={BookX} label="Fermer" on={st ? !st.open : false} onClick={() => send({ t: 'cmd', a: 'close' })} />
          <Round icon={ChevronRight} label="Page" onClick={() => send({ t: 'cmd', a: 'next' })} />
        </> : <>
          <Round icon={Square} label="Cadre" on={!!st?.open} onClick={() => send({ t: 'cmd', a: st?.open ? 'close' : 'open' })} />
          <Round icon={ZoomOut} label="Zoom −" onClick={() => send({ t: 'cmd', a: 'zoomOut' })} />
          <Round icon={ZoomIn} label="Zoom +" onClick={() => send({ t: 'cmd', a: 'zoomIn' })} />
        </>}
        <Round icon={Lightbulb} label="Lumières" on={!!st?.lightOn} onClick={() => send({ t: 'cmd', a: 'light' })} />
      </div>

      {/* plateau + accélérateur */}
      <div className="mt-6 grid grid-cols-[auto_1fr] gap-3">
        <EngineButton on={!!st?.motor} onToggle={() => { buzz(40); client.current?.send({ t: 'cmd', a: 'motor' }) }} />
        <Throttle enabled={!!st?.motor} onSpeed={(v) => client.current?.send({ t: 'spin', v })} />
      </div>

      {/* pages / orientation */}
      {book && (
        <div className="mt-3 grid grid-cols-[52px_1fr_52px] gap-2">
          <button className="flex h-12 items-center justify-center rounded-2xl border border-white/12 bg-white/[.04] active:bg-white/15" onClick={() => send({ t: 'cmd', a: 'prev' })}><ChevronLeft size={20} /></button>
          <TouchPad onRot={(dx, dy) => client.current?.send({ t: 'rot', dx, dy })} />
          <button className="flex h-12 items-center justify-center rounded-2xl border border-white/12 bg-white/[.04] active:bg-white/15" onClick={() => send({ t: 'cmd', a: 'next' })}><ChevronRight size={20} /></button>
        </div>
      )}
      {!book && <div className="mt-3"><TouchPad onRot={(dx, dy) => client.current?.send({ t: 'rot', dx, dy })} /></div>}

      {/* présentation */}
      <button onClick={() => send({ t: 'cmd', a: 'launch' })}
        className={'mt-4 w-full rounded-2xl border py-4 text-[15px] font-semibold transition ' + (st?.launching ? 'border-[#e5484d] bg-[#e5484d] text-white' : 'border-white/25 bg-white text-black active:scale-[.99]')}>
        {st?.launching ? 'Arrêter la présentation' : 'Présentation'}
      </button>
      <div className="mt-3 flex items-center justify-between text-[13px] text-white/55">
        <span>{!connected ? (link.info || 'Recherche de la Vitrine 3D…') : st?.launching ? 'Présentation en cours.' : st?.motor ? 'Maintenez l’accélérateur. Puis lancez.' : 'Maintenez PLATEAU pour démarrer.'}</span>
        <button className="ml-2 shrink-0 rounded-full p-2 text-white/60 active:bg-white/10" title="Recentrer" onClick={() => send({ t: 'cmd', a: 'reset' })}><Crosshair size={18} /></button>
      </div>
      {link.s !== 'connected' && link.s !== 'waiting' && <button className="mt-2 text-left text-[13px] text-white underline underline-offset-4" onClick={() => client.current?.retryNow()}>Réessayer</button>}
      <button className="mt-auto pt-6 text-center text-[11px] text-white/30" onClick={() => { setSt(null); setTyped(''); setCode('') }}>Code {code} · changer de vitrine</button>
    </Shell>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[100dvh] select-none flex-col bg-[radial-gradient(ellipse_at_top,#1a1f2e,#0a0c12_70%)] px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-[max(18px,env(safe-area-inset-top))] text-white" style={{ touchAction: 'manipulation', WebkitUserSelect: 'none' }}>
      <div className="mx-auto flex w-full max-w-[420px] flex-1 flex-col">{children}</div>
    </div>
  )
}

function Round({ icon: Icon, label, on, onClick }: { icon: typeof Square; label: string; on?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex flex-col items-center gap-1.5">
      <span className={'flex h-14 w-14 items-center justify-center rounded-full border transition active:scale-95 ' + (on ? 'border-white bg-white text-black shadow-[0_0_18px_rgba(255,255,255,.35)]' : 'border-white/20 bg-white/[.04] text-white')}><Icon size={19} /></span>
      <span className="text-[11px] text-white/70">{label}</span>
    </button>
  )
}

/** Bouton « PLATEAU » : maintenir pour démarrer / arrêter (l'anneau se remplit). */
function EngineButton({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  const [p, setP] = useState(0)
  const t = useRef<{ start: number; raf: number } | null>(null)
  const down = (e: React.PointerEvent) => {
    e.preventDefault(); buzz(8)
    const start = performance.now()
    const tick = () => {
      const k = Math.min(1, (performance.now() - start) / HOLD_MS)
      setP(k)
      if (k >= 1) { t.current = null; setP(0); onToggle(); return }
      t.current = { start, raf: requestAnimationFrame(tick) }
    }
    t.current = { start, raf: requestAnimationFrame(tick) }
  }
  const up = () => { if (t.current) cancelAnimationFrame(t.current.raf); t.current = null; setP(0) }
  const R = 52, C = 2 * Math.PI * R
  return (
    <button onPointerDown={down} onPointerUp={up} onPointerLeave={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()} className="relative h-[124px] w-[124px] rounded-full" style={{ touchAction: 'none' }}>
      <svg viewBox="0 0 124 124" className="absolute inset-0 -rotate-90">
        <circle cx="62" cy="62" r={R} fill="rgba(255,255,255,.03)" stroke={on ? '#e5484d' : 'rgba(255,255,255,.22)'} strokeWidth={on ? 3 : 1.5} style={{ filter: on ? 'drop-shadow(0 0 6px #e5484d)' : undefined }} />
        {p > 0 && <circle cx="62" cy="62" r={R} fill="none" stroke={on ? '#ffffff' : '#e5484d'} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${p * C} ${C}`} />}
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center leading-tight">
        <span className="text-[12px] font-bold tracking-[.12em]">PLATEAU</span>
        <span className="text-[9.5px] tracking-[.1em] text-white/60">{on ? 'MAINTENIR · STOP' : 'MAINTENIR · START'}</span>
      </span>
    </button>
  )
}

/** Accélérateur : maintenir pour faire tourner, glisser vers le haut pour accélérer. */
function Throttle({ enabled, onSpeed }: { enabled: boolean; onSpeed: (v: number) => void }) {
  const [v, setV] = useState(0)
  const start = useRef<number | null>(null)
  const last = useRef(0)
  const emit = (n: number) => { const r = Math.round(n / 10) * 10; if (r !== last.current) { last.current = r; onSpeed(r); setV(r) } }
  const down = (e: React.PointerEvent) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); start.current = e.clientY; buzz(10); emit(90) }
  const move = (e: React.PointerEvent) => { if (start.current === null) return; const up = Math.max(0, start.current - e.clientY); emit(Math.min(360, 90 + up * 2.2)) }
  const up = () => { start.current = null; emit(0) }
  return (
    <div onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()}
      className={'relative overflow-hidden rounded-2xl border p-3 transition ' + (v ? 'border-white/40 bg-white/10' : 'border-white/15 bg-white/[.03]') + (enabled ? '' : ' opacity-60')} style={{ touchAction: 'none' }}>
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#e5484d]/45 to-transparent transition-[height]" style={{ height: `${(v / 360) * 100}%` }} />
      <div className="relative text-[14px] font-semibold">Rotation</div>
      <div className="relative mt-1 text-[12px] leading-snug text-white/60">Maintenez. Glissez vers le haut pour accélérer.</div>
      <div className="relative mt-2 text-[12px] tabular-nums text-white/80">{v ? `${v} °/s` : ''}</div>
    </div>
  )
}

/** Pavé tactile : glisser pour orienter ; balayage rapide horizontal = tourner la page. */
function TouchPad({ onRot, onSwipe }: { onRot: (dx: number, dy: number) => void; onSwipe?: (dir: number) => void }) {
  const p = useRef<{ x: number; y: number; x0: number; t: number; acc: { dx: number; dy: number }; raf: number } | null>(null)
  const down = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    p.current = { x: e.clientX, y: e.clientY, x0: e.clientX, t: performance.now(), acc: { dx: 0, dy: 0 }, raf: 0 }
  }
  const move = (e: React.PointerEvent) => {
    const s = p.current; if (!s) return
    s.acc.dx += (e.clientX - s.x) * 1.6; s.acc.dy += (e.clientY - s.y) * 1.6; s.x = e.clientX; s.y = e.clientY
    if (!s.raf) s.raf = requestAnimationFrame(() => { if (!p.current) return; const { dx, dy } = p.current.acc; p.current.acc = { dx: 0, dy: 0 }; p.current.raf = 0; if (dx || dy) onRot(dx, dy) })
  }
  const up = (e: React.PointerEvent) => {
    const s = p.current; p.current = null
    if (s && onSwipe) { const dx = e.clientX - s.x0, dt = performance.now() - s.t; if (Math.abs(dx) > 70 && dt < 260) onSwipe(dx) }
  }
  return (
    <div onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { p.current = null }}
      className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-dashed border-white/20 text-[12px] text-white/50" style={{ touchAction: 'none' }}>
      <Move size={14} /> Glissez pour orienter
    </div>
  )
}
