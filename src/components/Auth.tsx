import { useEffect, useState, type ReactNode } from 'react'
import { get as idbGet } from 'idb-keyval'
import { Cloud, HardDrive, LogIn, UserPlus, ArrowLeft, Check, Eye, EyeOff, Loader2, ShieldCheck, RefreshCw, Copy, Download, Upload, Trash2, KeyRound, User, LogOut, Database, AlertTriangle, RotateCcw, Star } from 'lucide-react'
import { useStore, type ProjectMeta } from '../lib/store'
import { type Account, COLORS, CLOUD_SQL, checkPassword, cloudConfig, cloudFromEnv, cloudResetPassword, cloudSignIn, cloudSignUp, cloudUpdateUser, emailOk, hashPassword, listAccounts, nsOf, passwordProblem, setCloudConfig, upsertAccount } from '../lib/account'
import type { Asset, Project, Template } from '../lib/types'
import { uid } from '../lib/defaults'
import { EmptyState, Field, FileButton, PageHeader, Seg } from './ui'

const Avatar = ({ a, size = 36 }: { a: Pick<Account, 'name' | 'color'>; size?: number }) => (
  <span className="flex shrink-0 items-center justify-center rounded-full font-bold text-white" style={{ width: size, height: size, fontSize: size * 0.4, background: `linear-gradient(135deg, ${a.color}, ${a.color}aa)` }}>{(a.name || '?').slice(0, 1).toUpperCase()}</span>
)

function Pwd({ value, onChange, placeholder, auto }: { value: string; onChange: (v: string) => void; placeholder?: string; auto?: string }) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative">
      <input className="input !pr-9" type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoComplete={auto} />
      <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 text-subtle hover:text-ink" onClick={() => setShow(!show)} aria-label={show ? 'Masquer' : 'Afficher'}>{show ? <EyeOff size={15} /> : <Eye size={15} />}</button>
    </div>
  )
}

const guestCount = async (id?: string | null) => ((await idbGet<ProjectMeta[]>(nsOf(id) + 'projects:index')) || []).length

/** Écran d'accueil : connexion, création de compte ou utilisation sans compte. */
export function AuthScreen() {
  const { enterSpace, moveGuestData, notify } = useStore()
  const cloud = !!cloudConfig()
  const accounts = listAccounts()
  const [tab, setTab] = useState<'login' | 'signup'>(accounts.length ? 'login' : 'signup')
  const [kind, setKind] = useState<'cloud' | 'local'>(cloud ? 'cloud' : 'local')
  const [pick, setPick] = useState<Account | null>(null)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [pwd, setPwd] = useState('')
  const [pwd2, setPwd2] = useState('')
  const [remember, setRemember] = useState(true)
  const [transfer, setTransfer] = useState(true)
  const [guestN, setGuestN] = useState(0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  useEffect(() => { void guestCount().then(setGuestN) }, [])
  useEffect(() => { setErr(''); setInfo('') }, [tab, kind, pick])

  const finish = async (a: Account, isNew: boolean) => {
    await enterSpace(a, remember)
    if (isNew && transfer && guestN) { const n = await moveGuestData(null); notify(`Bienvenue ${a.name} ! ${n} projet(s) de cet appareil transféré(s) dans votre compte.`) }
    else notify(isNew ? `Bienvenue ${a.name} ! Votre compte est prêt.` : `Bon retour, ${a.name} !`)
  }

  const submit = async () => {
    setErr(''); setInfo(''); setBusy(true)
    try {
      if (tab === 'signup') {
        if (!name.trim()) throw new Error('Indiquez votre nom.')
        if ((kind === 'cloud' || email) && !emailOk(email)) throw new Error('Adresse e-mail invalide.')
        const pp = passwordProblem(pwd); if (pp) throw new Error(pp)
        if (pwd !== pwd2) throw new Error('Les deux mots de passe ne correspondent pas.')
        if (kind === 'local') {
          if (accounts.some((a) => a.kind === 'local' && a.name.toLowerCase() === name.trim().toLowerCase())) throw new Error('Un compte porte déjà ce nom sur cet appareil.')
          const h = await hashPassword(pwd)
          const a: Account = { id: 'loc-' + uid(), name: name.trim(), email: email.trim(), kind: 'local', color: COLORS[accounts.length % COLORS.length], createdAt: Date.now(), ...h }
          upsertAccount(a)
          await finish(a, true)
        } else {
          const r = await cloudSignUp(email, pwd, name.trim())
          if (r.needConfirm) { setInfo(`Compte créé ! Ouvrez le lien de confirmation envoyé à ${email.trim()}, puis connectez-vous ici.`); setTab('login'); setPwd(''); setPwd2('') }
          else if (r.account) await finish(r.account, true)
        }
      } else {
        if (pick) {
          if (!(await checkPassword(pick, pwd))) throw new Error('Mot de passe incorrect.')
          await finish(pick, false)
        } else {
          if (!emailOk(email)) throw new Error('Adresse e-mail invalide.')
          const a = await cloudSignIn(email, pwd)
          const isNew = !listAccounts().some((x) => x.id === a.id)
          await finish(a, isNew)
        }
      }
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }

  const reset = async () => {
    if (!emailOk(email)) { setErr('Saisissez d’abord votre adresse e-mail.'); return }
    try { await cloudResetPassword(email); setInfo('Un e-mail de réinitialisation vient de vous être envoyé.') } catch (e) { setErr((e as Error).message) }
  }

  const localAccounts = accounts.filter((a) => a.kind === 'local')
  const cloudKnown = accounts.filter((a) => a.kind === 'cloud')

  return (
    <div className="flex min-h-full items-center justify-center overflow-y-auto bg-bg p-4 py-10">
      <div className="pointer-events-none fixed inset-0 overflow-hidden"><div className="absolute -left-40 -top-40 h-[520px] w-[520px] rounded-full bg-accent/10 blur-3xl" /><div className="absolute -bottom-40 -right-40 h-[480px] w-[480px] rounded-full bg-[#5b8def]/10 blur-3xl" /></div>
      <div className="relative grid w-full max-w-[920px] overflow-hidden rounded-2xl border border-line bg-panel md:grid-cols-[1fr_1.1fr]" style={{ boxShadow: 'var(--shadow-lg, var(--shadow))' }}>
        <div className="relative hidden flex-col justify-between bg-gradient-to-br from-[#1b1f26] to-[#0e1014] p-8 text-white md:flex">
          <div className="flex items-center gap-3"><img src="/brand/logo-05.svg" className="h-11 w-11 rounded-xl" alt="" /><div><div className="text-[17px] font-bold tracking-wide">EDICREA</div><div className="text-[10px] font-semibold tracking-[0.3em] text-[#e0607e]">STUDIO · AI</div></div></div>
          <div className="space-y-5">
            <h1 className="text-[26px] font-semibold leading-tight">Votre atelier d’édition,<br />partout avec vous.</h1>
            <ul className="space-y-3 text-[13.5px] text-white/80">
              <li className="flex gap-3"><Cloud size={17} className="mt-0.5 shrink-0 text-accent" />Compte en ligne : vos livres et affiches synchronisés entre téléphone et ordinateur.</li>
              <li className="flex gap-3"><ShieldCheck size={17} className="mt-0.5 shrink-0 text-accent" />Chaque compte a ses propres projets, modèles, clés et réglages.</li>
              <li className="flex gap-3"><HardDrive size={17} className="mt-0.5 shrink-0 text-accent" />Compte local : tout reste sur cet appareil, protégé par mot de passe.</li>
            </ul>
          </div>
          <div className="text-[11px] text-white/40">by Oluwatobi</div>
        </div>

        <div className="p-6 sm:p-8">
          <div className="mb-5 flex items-center gap-3 md:hidden"><img src="/brand/logo-05.svg" className="h-10 w-10 rounded-xl" alt="" /><div className="text-[16px] font-bold">EDICREA <span className="text-[#e0607e]">AI</span></div></div>
          <Seg className="mb-5 flex w-full" value={tab} onChange={(v) => { setTab(v); setPick(null) }} options={[{ v: 'login', label: <span className="inline-flex items-center gap-1.5"><LogIn size={14} /> Se connecter</span> }, { v: 'signup', label: <span className="inline-flex items-center gap-1.5"><UserPlus size={14} /> Créer un compte</span> }]} />

          {tab === 'login' && !pick && (localAccounts.length > 0 || cloudKnown.length > 0) && (
            <div className="mb-4">
              <span className="label">Comptes sur cet appareil</span>
              <div className="space-y-1.5">
                {[...localAccounts, ...cloudKnown].map((a) => (
                  <button key={a.id} className="flex w-full items-center gap-3 rounded-lg border border-line bg-panel2 p-2.5 text-left hover:border-accent/60" onClick={() => { if (a.kind === 'local') setPick(a); else { setKind('cloud'); setEmail(a.email) } }}>
                    <Avatar a={a} size={32} />
                    <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium">{a.name}</span><span className="block truncate text-[11.5px] text-subtle">{a.kind === 'cloud' ? a.email : 'Compte local'}</span></span>
                    {a.kind === 'cloud' ? <Cloud size={14} className="text-[#5b8def]" /> : <HardDrive size={14} className="text-subtle" />}
                  </button>
                ))}
              </div>
            </div>
          )}

          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit() }}>
            {pick ? (
              <>
                <button type="button" className="flex items-center gap-1.5 text-[12.5px] text-muted hover:text-ink" onClick={() => { setPick(null); setPwd('') }}><ArrowLeft size={14} /> Autre compte</button>
                <div className="flex items-center gap-3 rounded-lg border border-line bg-panel2 p-3"><Avatar a={pick} /><div><div className="font-semibold">{pick.name}</div><div className="text-[11.5px] text-subtle">Compte local sur cet appareil</div></div></div>
                <Field label="Mot de passe"><Pwd value={pwd} onChange={setPwd} auto="current-password" /></Field>
              </>
            ) : (
              <>
                {tab === 'signup' && (
                  <div>
                    <span className="label">Type de compte</span>
                    <div className="grid grid-cols-2 gap-2">
                      {([['cloud', Cloud, 'En ligne', 'Synchronisé sur tous vos appareils'], ['local', HardDrive, 'Sur cet appareil', 'Hors ligne, rien ne quitte l’appareil']] as const).map(([k, I, t, d]) => (
                        <button type="button" key={k} disabled={k === 'cloud' && !cloud} onClick={() => setKind(k)} className={`rounded-lg border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-45 ${kind === k ? 'border-accent bg-accent-soft' : 'border-line bg-panel2 hover:border-line2'}`}>
                          <I size={16} className={kind === k ? 'text-accent' : 'text-muted'} /><div className="mt-1.5 text-[13px] font-semibold">{t}</div><div className="text-[11px] leading-snug text-subtle">{d}</div>
                        </button>
                      ))}
                    </div>
                    {!cloud && <p className="mt-1.5 text-[11px] text-subtle">Le compte en ligne s’active une fois le service gratuit Supabase configuré : entrez sans compte ou avec un compte local, puis Mon compte → Compte en ligne.</p>}
                  </div>
                )}
                {tab === 'login' && !cloud && <p className="rounded-lg border border-line bg-panel2 p-3 text-[12.5px] text-muted">{localAccounts.length ? 'Choisissez un compte ci-dessus.' : 'Aucun compte sur cet appareil : créez-en un.'}</p>}
                {tab === 'signup' && <Field label="Votre nom"><input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Prénom Nom ou nom de la maison d’édition" /></Field>}
                {(tab === 'signup' || cloud) && <Field label={tab === 'signup' && kind === 'local' ? 'E-mail (facultatif)' : 'Adresse e-mail'}><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="vous@exemple.com" /></Field>}
                {(tab === 'signup' || cloud) && <Field label="Mot de passe" hint={tab === 'signup' ? 'Au moins 8 caractères, avec une lettre et un chiffre.' : undefined}><Pwd value={pwd} onChange={setPwd} auto={tab === 'signup' ? 'new-password' : 'current-password'} /></Field>}
                {tab === 'signup' && <Field label="Confirmer le mot de passe"><Pwd value={pwd2} onChange={setPwd2} auto="new-password" /></Field>}
                {tab === 'signup' && guestN > 0 && (
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-line bg-panel2 p-3 text-[12.5px]"><input type="checkbox" className="mt-0.5 accent-[var(--accent)]" checked={transfer} onChange={(e) => setTransfer(e.target.checked)} /><span>Transférer les <b>{guestN} projet(s)</b> déjà créés sur cet appareil dans mon nouveau compte</span></label>
                )}
              </>
            )}
            {(pick || tab === 'signup' || cloud) && (
              <>
                <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-muted"><input type="checkbox" className="accent-[var(--accent)]" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Rester connecté sur cet appareil</label>
                {err && <p className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger/10 p-2.5 text-[12.5px] text-danger"><AlertTriangle size={14} className="mt-0.5 shrink-0" />{err}</p>}
                {info && <p className="flex items-start gap-2 rounded-md border border-ok/30 bg-ok/10 p-2.5 text-[12.5px] text-ok"><Check size={14} className="mt-0.5 shrink-0" />{info}</p>}
                <button className="btn-accent h-10 w-full" disabled={busy}>{busy ? <Loader2 size={16} className="animate-spin" /> : tab === 'signup' ? <><UserPlus size={15} /> Créer mon compte</> : <><LogIn size={15} /> Se connecter</>}</button>
                {tab === 'login' && !pick && cloud && <button type="button" className="w-full text-center text-[12px] text-accent hover:underline" onClick={() => void reset()}>Mot de passe oublié ?</button>}
              </>
            )}
            {err && !(pick || tab === 'signup' || cloud) && <p className="text-[12.5px] text-danger">{err}</p>}
          </form>

          <div className="mt-6 border-t border-line pt-4 text-center">
            <button className="text-[12.5px] text-muted hover:text-ink hover:underline" onClick={() => void enterSpace(null)}>Continuer sans compte{guestN ? ` (${guestN} projet(s) sur cet appareil)` : ''}</button>
          </div>
        </div>
      </div>
    </div>
  )
}

const Card = ({ title, icon: I, children, desc }: { title: string; icon: typeof User; children: ReactNode; desc?: string }) => (
  <section className="card p-5">
    <div className="mb-4 flex items-start gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent"><I size={17} /></span><div><h3 className="font-semibold">{title}</h3>{desc && <p className="mt-0.5 text-[12.5px] text-muted">{desc}</p>}</div></div>
    {children}
  </section>
)
const ago = (t?: number) => { if (!t) return 'jamais'; const d = (Date.now() - t) / 1000; return d < 60 ? 'à l’instant' : d < 3600 ? `il y a ${Math.round(d / 60)} min` : d < 86400 ? `il y a ${Math.round(d / 3600)} h` : new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }

/** Page « Mon compte » : profil, sécurité, synchronisation, sauvegardes et compte en ligne. */
export function AccountPage() {
  const s = useStore()
  const a = s.account
  const [name, setName] = useState(a?.name || s.settings.userName)
  const [email, setEmail] = useState(a?.email || '')
  const [oldP, setOldP] = useState(''), [newP, setNewP] = useState(''), [newP2, setNewP2] = useState('')
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({})
  const [usage, setUsage] = useState('')
  const [cfg, setCfg] = useState(cloudConfig() || { url: '', anonKey: '' })
  const [others, setOthers] = useState<{ a: Account | null; n: number }[]>([])
  useEffect(() => { void navigator.storage?.estimate?.().then((e) => setUsage(`${((e.usage || 0) / 1048576).toFixed(1)} Mo utilisés sur cet appareil`)).catch(() => null) }, [s.index.length])
  useEffect(() => {
    // autres espaces de cet appareil dont on peut rapatrier les projets
    void (async () => {
      const list: { a: Account | null; n: number }[] = []
      const gn = await guestCount(null); if (a && gn) list.push({ a: null, n: gn })
      for (const x of listAccounts()) if (x.id !== a?.id && x.kind === 'local') { const n = await guestCount(x.id); if (n) list.push({ a: x, n }) }
      setOthers(list)
    })()
  }, [a?.id, s.index.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const saveProfile = async () => {
    setMsg({})
    try {
      if (!name.trim()) throw new Error('Le nom ne peut pas être vide.')
      if (email && !emailOk(email)) throw new Error('Adresse e-mail invalide.')
      if (a?.kind === 'cloud') await cloudUpdateUser(a.id, { name: name.trim(), ...(email.trim() !== a.email ? { email: email.trim() } : {}) })
      s.updateAccount({ name: name.trim(), email: email.trim() })
      s.setSettings({ userName: name.trim() })
      setMsg({ ok: a?.kind === 'cloud' && email.trim() !== a.email ? 'Profil enregistré. Confirmez la nouvelle adresse via l’e-mail reçu.' : 'Profil enregistré.' })
    } catch (e) { setMsg({ err: (e as Error).message }) }
  }
  const changePwd = async () => {
    setMsg({})
    try {
      if (!a) return
      const pp = passwordProblem(newP); if (pp) throw new Error(pp)
      if (newP !== newP2) throw new Error('Les deux mots de passe ne correspondent pas.')
      if (a.kind === 'local') { if (!(await checkPassword(a, oldP))) throw new Error('Mot de passe actuel incorrect.'); s.updateAccount(await hashPassword(newP)) }
      else await cloudUpdateUser(a.id, { password: newP })
      setOldP(''); setNewP(''); setNewP2(''); setMsg({ ok: 'Mot de passe modifié.' })
    } catch (e) { setMsg({ err: (e as Error).message }) }
  }

  const exportAll = async () => {
    const ns = nsOf(a?.id)
    const projects: Project[] = []
    for (const m of [...s.index, ...s.trash]) { const p = await idbGet<Project>(ns + 'project:' + m.id); if (p) projects.push(p) }
    const blob = new Blob([JSON.stringify({ app: 'EDICREA AI', version: 1, exportedAt: new Date().toISOString(), account: a?.name || 'invité', projects, templates: s.templates, assets: s.assets })], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const el = document.createElement('a'); el.href = url; el.download = `edicrea-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`; el.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
    s.notify(`${projects.length} projet(s) exporté(s).`)
  }
  const importAll = async (f: File) => {
    try {
      const j = JSON.parse(await f.text()) as { projects?: Project[]; templates?: Template[]; assets?: Asset[] }
      if (!Array.isArray(j.projects)) throw new Error('Ce fichier n’est pas une sauvegarde EDICREA AI.')
      for (const p of j.projects) await s.importProject({ ...p, trashedAt: undefined })
      for (const t of j.templates || []) if (!s.templates.some((x) => x.id === t.id)) { const { id: _i, createdAt: _c, ...rest } = t; s.addTemplate(rest) }
      for (const x of j.assets || []) if (!s.assets.some((y) => y.id === x.id)) { const { id: _i, createdAt: _c, ...rest } = x; s.addAsset(rest) }
      s.notify(`${j.projects.length} projet(s) restauré(s) depuis la sauvegarde.`)
    } catch (e) { s.notify('Import impossible : ' + (e as Error).message) }
  }

  return (
    <div className="mx-auto w-full max-w-[980px] px-4 py-6 md:px-8 md:py-8">
      <PageHeader eyebrow="Compte" title="Mon compte" subtitle="Profil, sécurité, synchronisation et sauvegarde de vos projets." actions={<button className="btn" onClick={() => void s.signOut()}><LogOut size={14} /> {a ? 'Se déconnecter' : 'Changer d’espace'}</button>} />
      <div className="space-y-4">
        <div className="card flex flex-wrap items-center gap-4 p-5">
          <Avatar a={a || { name: s.settings.userName || 'Invité', color: '#6b7280' }} size={56} />
          <div className="min-w-0 flex-1">
            <div className="text-[18px] font-semibold">{a?.name || 'Espace invité'}</div>
            <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
              {a ? (a.kind === 'cloud' ? <span className="chip !text-[#5b8def]"><Cloud size={11} /> Compte en ligne</span> : <span className="chip"><HardDrive size={11} /> Compte local</span>) : <span className="chip">Sans compte</span>}
              {a?.email && <span>{a.email}</span>}
              <span>· {s.index.length} projet(s){s.trash.length ? `, ${s.trash.length} dans la corbeille` : ''}</span>
            </div>
          </div>
          {a?.kind === 'cloud' && (
            <div className="text-right">
              <button className="btn" disabled={s.syncing} onClick={() => void s.syncNow()}>{s.syncing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Synchroniser</button>
              <div className={`mt-1 text-[11px] ${s.syncError ? 'text-danger' : 'text-subtle'}`}>{s.syncError || `Dernière synchronisation : ${ago(a.lastSync)}`}</div>
            </div>
          )}
        </div>
        {!a && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-accent/30 bg-accent-soft p-4 text-[13px]">
            <UserPlus size={18} className="text-accent" /><span className="flex-1">Créez un compte pour protéger vos projets et les retrouver sur tous vos appareils. Vos projets actuels peuvent y être transférés.</span>
            <button className="btn-accent" onClick={() => void s.signOut()}>Créer un compte</button>
          </div>
        )}
        {msg.ok && <p className="flex items-center gap-2 rounded-md border border-ok/30 bg-ok/10 p-2.5 text-[12.5px] text-ok"><Check size={14} />{msg.ok}</p>}
        {msg.err && <p className="flex items-center gap-2 rounded-md border border-danger/30 bg-danger/10 p-2.5 text-[12.5px] text-danger"><AlertTriangle size={14} />{msg.err}</p>}

        <div className="grid gap-4 md:grid-cols-2">
          {a && (
            <Card title="Profil" icon={User}>
              <div className="space-y-3">
                <Field label="Nom affiché"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
                <Field label="Adresse e-mail"><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
                <div><span className="label">Couleur</span><div className="flex gap-1.5">{COLORS.map((c) => <button key={c} className={`h-7 w-7 rounded-full transition ${a.color === c ? 'ring-2 ring-ink ring-offset-2 ring-offset-[var(--panel)]' : 'hover:scale-110'}`} style={{ background: c }} onClick={() => s.updateAccount({ color: c })} />)}</div></div>
                <button className="btn-accent" onClick={() => void saveProfile()}><Check size={14} /> Enregistrer</button>
              </div>
            </Card>
          )}
          {a && (
            <Card title="Mot de passe" icon={KeyRound} desc={a.kind === 'local' ? 'Protège l’accès à ce compte sur cet appareil.' : 'Utilisé pour vous connecter sur tous vos appareils.'}>
              <div className="space-y-3">
                {a.kind === 'local' && <Field label="Mot de passe actuel"><Pwd value={oldP} onChange={setOldP} auto="current-password" /></Field>}
                <Field label="Nouveau mot de passe"><Pwd value={newP} onChange={setNewP} auto="new-password" /></Field>
                <Field label="Confirmer"><Pwd value={newP2} onChange={setNewP2} auto="new-password" /></Field>
                <button className="btn" onClick={() => void changePwd()}><KeyRound size={14} /> Modifier le mot de passe</button>
              </div>
            </Card>
          )}
          <Card title="Mes projets" icon={Database} desc={usage || 'Gestion et sauvegarde de vos données.'}>
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-2 text-center">{([['Projets', s.index.length], ['Favoris', s.index.filter((m) => m.favorite).length], ['Corbeille', s.trash.length]] as const).map(([l, v]) => <div key={l} className="rounded-lg border border-line bg-panel2 p-2.5"><div className="text-[18px] font-semibold tabular-nums">{v}</div><div className="text-[11px] text-muted">{l}</div></div>)}</div>
              <button className="btn w-full justify-start" onClick={() => s.go({ name: 'list', filter: 'all' })}><Star size={14} /> Gérer tous mes projets</button>
              <button className="btn w-full justify-start" onClick={() => s.go({ name: 'trash' })}><Trash2 size={14} /> Ouvrir la corbeille</button>
              <button className="btn w-full justify-start" onClick={() => void exportAll()}><Download size={14} /> Télécharger une sauvegarde complète</button>
              <FileButton accept="application/json,.json" className="btn w-full justify-start" onFiles={(f) => f[0] && void importAll(f[0])}><Upload size={14} /> Restaurer une sauvegarde</FileButton>
              {others.map((o) => (
                <button key={o.a?.id || 'guest'} className="btn w-full justify-start" onClick={async () => { if (!confirm(`Transférer ${o.n} projet(s) de « ${o.a?.name || 'l’espace sans compte'} » dans ce compte ?`)) return; const n = await s.moveGuestData(o.a?.id || null); s.notify(`${n} projet(s) transféré(s).`); setOthers(others.filter((x) => x !== o)) }}><RotateCcw size={14} /> Rapatrier {o.n} projet(s) de « {o.a?.name || 'sans compte'} »</button>
              ))}
            </div>
          </Card>
          <CloudCard cfg={cfg} setCfg={setCfg} />
        </div>

        {a && (
          <section className="card border-danger/30 p-5">
            <h3 className="flex items-center gap-2 font-semibold text-danger"><AlertTriangle size={16} /> Supprimer le compte</h3>
            <p className="mt-1 text-[12.5px] text-muted">Supprime ce compte et tous ses projets de cet appareil{a.kind === 'cloud' ? ' (les données en ligne restent dans votre espace Supabase, supprimables depuis son tableau de bord)' : ''}. Téléchargez d’abord une sauvegarde si besoin.</p>
            <button className="btn mt-3 !border-danger/40 !text-danger" onClick={() => { if (prompt(`Tapez le nom du compte (« ${a.name} ») pour confirmer la suppression définitive :`) === a.name) void s.deleteAccount() }}><Trash2 size={14} /> Supprimer définitivement</button>
          </section>
        )}
      </div>
    </div>
  )
}

function CloudCard({ cfg, setCfg }: { cfg: { url: string; anonKey: string }; setCfg: (c: { url: string; anonKey: string }) => void }) {
  const { notify } = useStore()
  const on = !!cloudConfig()
  const env = cloudFromEnv()
  const copy = (t: string, what: string) => void navigator.clipboard.writeText(t).then(() => notify(`${what} copié.`), () => notify('Copie impossible.'))
  const steps: ReactNode[] = [
    <>Créez un compte gratuit sur <a className="font-medium text-accent hover:underline" href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">supabase.com</a> → <b>New project</b> (région Europe, mot de passe de base au choix).</>,
    <>Menu <b>SQL Editor</b> → <b>New query</b> → collez le script (bouton ci-dessous) → <b>Run</b>.</>,
    <>Menu <b>Project Settings → API</b> (ou <b>Data API</b>) : copiez la <b>Project URL</b> et la clé publique <b>anon public</b>.</>,
    <>Collez-les ci-dessous. Pour qu’elles servent sur tous vos appareils, ajoutez-les aussi dans <b>Render → Environment</b> : <code>VITE_SUPABASE_URL</code> et <code>VITE_SUPABASE_ANON_KEY</code>, puis redéployez.</>,
    <>Facultatif : <b>Authentication → URL Configuration</b> → <b>Site URL</b> = l’adresse de votre application (lien des e-mails de confirmation).</>,
  ]
  return (
    <Card title="Compte en ligne (synchronisation)" icon={Cloud} desc={on ? 'Service en ligne configuré : comptes synchronisés disponibles.' : 'Activez la synchronisation entre téléphone et ordinateur avec Supabase (offre gratuite).'}>
      <div className="space-y-3">
        {on && <p className="flex items-center gap-2 rounded-md border border-ok/30 bg-ok/10 p-2 text-[12px] text-ok"><Check size={13} /> Connecté à {cloudConfig()!.url.replace(/^https?:\/\//, '')}{env ? ' (réglage de l’application)' : ''}</p>}
        <ol className="space-y-1.5 rounded-lg border border-line bg-panel2 p-3 text-[12px]">{steps.map((t, i) => <li key={i} className="flex gap-2.5"><span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[10.5px] font-bold text-accent">{i + 1}</span><span className="pt-px">{t}</span></li>)}</ol>
        <button className="btn w-full" onClick={() => copy(CLOUD_SQL, 'Script SQL')}><Copy size={14} /> Copier le script SQL</button>
        {!env && <>
          <Field label="Project URL"><input className="input font-mono !text-[12px]" value={cfg.url} onChange={(e) => setCfg({ ...cfg, url: e.target.value.trim() })} placeholder="https://xxxx.supabase.co" /></Field>
          <Field label="Clé publique « anon »" hint="Clé publique prévue pour les applications ; les règles de sécurité du script protègent les données de chacun."><input className="input font-mono !text-[12px]" value={cfg.anonKey} onChange={(e) => setCfg({ ...cfg, anonKey: e.target.value.trim() })} placeholder="eyJhbGciOi…" /></Field>
          <div className="flex gap-2">
            <button className="btn-accent flex-1" disabled={!/^https:\/\/.+/.test(cfg.url) || cfg.anonKey.length < 20} onClick={() => { setCloudConfig(cfg); notify('Service en ligne enregistré : vous pouvez créer un compte en ligne.') }}><Check size={14} /> Enregistrer</button>
            {on && <button className="btn" onClick={() => { setCloudConfig(null); setCfg({ url: '', anonKey: '' }); notify('Service en ligne retiré de cet appareil.') }}>Retirer</button>}
          </div>
        </>}
      </div>
    </Card>
  )
}

/** Corbeille : restauration ou suppression définitive (automatique après 30 jours). */
export function TrashPage() {
  const { trash, restoreProject, deleteProject, emptyTrash } = useStore()
  const left = (t?: number) => Math.max(0, 30 - Math.floor((Date.now() - (t || 0)) / 864e5))
  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 py-6 md:px-8 md:py-8">
      <PageHeader eyebrow="Gestion" title="Corbeille" subtitle="Les projets supprimés sont conservés 30 jours, puis effacés définitivement." actions={trash.length > 0 && <button className="btn !border-danger/40 !text-danger" onClick={() => { if (confirm(`Supprimer définitivement ${trash.length} projet(s) ?`)) void emptyTrash() }}><Trash2 size={14} /> Vider la corbeille</button>} />
      {!trash.length ? <EmptyState icon={Trash2} title="La corbeille est vide" text="Les projets que vous supprimez apparaissent ici pendant 30 jours." /> : (
        <div className="card divide-y divide-line">
          {trash.map((m) => (
            <div key={m.id} className="flex items-center gap-3 p-3">
              <div className="canvas-bg flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md border border-line">{m.thumb ? <img src={m.thumb} className="max-h-full max-w-full" /> : <Trash2 size={16} className="text-subtle" />}</div>
              <div className="min-w-0 flex-1"><div className="truncate font-medium">{m.name}</div><div className="text-[11.5px] text-subtle">Supprimé le {new Date(m.trashedAt!).toLocaleDateString('fr-FR')} · effacé dans {left(m.trashedAt)} jour(s)</div></div>
              <button className="btn" onClick={() => void restoreProject(m.id)}><RotateCcw size={14} /> Restaurer</button>
              <button className="btn-icon text-danger" data-tip="Supprimer définitivement" onClick={() => { if (confirm(`Supprimer définitivement « ${m.name} » ?`)) void deleteProject(m.id) }}><Trash2 size={15} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
