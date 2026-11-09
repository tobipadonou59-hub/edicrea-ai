import { create } from 'zustand'
import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval'
import type { Asset, HistoryEntry, Project, ProjectKind, Settings, Template } from './types'
import { newBookData, newPosterData, uid } from './defaults'
import { type Account, cloudDelete, cloudGet, cloudGetSpace, cloudList, cloudPut, cloudPutSpace, cloudSignOut, cloudSignedIn, listAccounts, nsOf, readSession, removeAccountRecord, upsertAccount, writeSession } from './account'

export type View =
  | { name: 'dashboard' }
  | { name: 'new' }
  | { name: 'list'; filter: 'book' | 'poster' | 'cover' | 'design' | 'all' }
  | { name: 'templates' }
  | { name: 'library' }
  | { name: 'history' }
  | { name: 'settings' }
  | { name: 'help' }
  | { name: 'account' }
  | { name: 'trash' }
  | { name: 'project'; id: string }

export interface ProjectMeta { id: string; kind: ProjectKind; name: string; client: string; updatedAt: number; createdAt: number; thumb?: string; step: number; favorite?: boolean; trashedAt?: number }

interface State {
  ready: boolean
  /** aucun espace ouvert : écran de connexion */
  needAuth: boolean
  account: Account | null
  trash: ProjectMeta[]
  syncing: boolean
  syncError: string
  enterSpace: (a: Account | null, remember?: boolean) => Promise<void>
  signOut: () => Promise<void>
  updateAccount: (patch: Partial<Account>) => void
  deleteAccount: () => Promise<void>
  /** transfère dans le compte ouvert les projets d'un autre espace (invité par défaut) */
  moveGuestData: (fromId?: string | null) => Promise<number>
  syncNow: (quiet?: boolean) => Promise<void>
  renameProject: (id: string, name: string) => Promise<void>
  toggleFavorite: (id: string) => Promise<void>
  trashProject: (id: string) => Promise<void>
  restoreProject: (id: string) => Promise<void>
  emptyTrash: () => Promise<void>
  view: View
  settings: Settings
  index: ProjectMeta[]
  project: Project | null
  past: string[]
  future: string[]
  templates: Template[]
  assets: Asset[]
  history: HistoryEntry[]
  assistantOpen: boolean
  toast: string | null
  saving: boolean
  init: () => Promise<void>
  go: (v: View) => void
  setSettings: (p: Partial<Settings>) => void
  createProject: (kind: ProjectKind, name: string, client?: string) => Promise<string>
  openProject: (id: string) => Promise<void>
  deleteProject: (id: string) => Promise<void>
  duplicateProject: (id: string) => Promise<void>
  importProject: (p: Project) => Promise<void>
  update: (fn: (p: Project) => void, opts?: { undoable?: boolean; label?: string }) => void
  undo: () => void
  redo: () => void
  snapshot: (label: string) => void
  restoreVersion: (vid: string) => void
  saveNow: () => Promise<void>
  addTemplate: (t: Omit<Template, 'id' | 'createdAt'>) => void
  removeTemplate: (id: string) => void
  updateTemplate: (id: string, patch: Partial<Template>) => void
  addAsset: (a: Omit<Asset, 'id' | 'createdAt'>) => void
  removeAsset: (id: string) => void
  log: (text: string, projectId?: string) => void
  notify: (t: string) => void
  setAssistant: (o: boolean) => void
}

const defaultSettings: Settings = { theme: 'dark', apiKey: '', apiBase: '', model: 'claude-opus-5-5', userName: 'Moi', effort: 'medium', imageProvider: 'pollinations', geminiKey: '', geminiModel: 'gemini-2.5-flash-image', openaiKey: '', openaiModel: 'gpt-image-2', imageQuality: 'high', pollinationsOn: true, pollinationsModel: 'flux', cfModel: '@cf/black-forest-labs/flux-1-schnell', hfModel: 'black-forest-labs/FLUX.1-schnell', localUrl: 'http://127.0.0.1:7860', localSteps: 25 }

// ───────── Espace de données du compte ouvert (préfixe des clés IndexedDB et localStorage)
let NS = ''
const K = (k: string) => NS + k
const LS = (k: string) => (NS ? `${k}.${NS.slice(2, -1)}` : k)

function loadSettings(): Settings {
  try { return { ...defaultSettings, ...JSON.parse(localStorage.getItem(LS('edicrea.settings')) || '{}') } } catch { return defaultSettings }
}

const meta = (p: Project): ProjectMeta => ({ id: p.id, kind: p.kind, name: p.name, client: p.client, updatedAt: p.updatedAt, createdAt: p.createdAt, thumb: p.thumb, step: p.step, ...(p.favorite ? { favorite: true } : {}), ...(p.trashedAt ? { trashedAt: p.trashedAt } : {}) })
const split = (all: ProjectMeta[]) => ({ index: all.filter((m) => !m.trashedAt), trash: all.filter((m) => m.trashedAt) })
const TRASH_DAYS = 30

// ───────── Synchronisation en ligne (comptes « cloud ») : envoi différé après chaque sauvegarde
const pushTimers = new Map<string, ReturnType<typeof setTimeout>>()
let spaceTimer: ReturnType<typeof setTimeout> | undefined

let saveTimer: ReturnType<typeof setTimeout> | undefined

const projectData = (p: Project) => JSON.stringify({ book: p.book, poster: p.poster, design: p.design, name: p.name, step: p.step })

export const useStore = create<State>((set, get) => {
  const cloudOn = () => get().account?.kind === 'cloud' && cloudSignedIn(get().account!.id)
  /** enregistre la liste complète (actifs + corbeille) */
  const saveAll = async (all: ProjectMeta[]) => {
    const sorted = [...all].sort((a, b) => b.updatedAt - a.updatedAt)
    await idbSet(K('projects:index'), sorted)
    set(split(sorted))
  }
  const all = () => [...get().index, ...get().trash]
  const schedulePush = (id: string) => {
    if (!cloudOn()) return
    clearTimeout(pushTimers.get(id))
    pushTimers.set(id, setTimeout(async () => {
      pushTimers.delete(id)
      const acc = get().account
      const p = await idbGet<Project>(K('project:' + id))
      if (!acc || !p) return
      try { await cloudPut(acc.id, p.id, p.updatedAt, meta(p), p); await markSynced([id]); set({ syncError: '' }) } catch (e) { set({ syncError: (e as Error).message }) }
    }, 2500))
  }
  const schedulePushSpace = () => {
    if (!cloudOn()) return
    void idbSet(K('space:updatedAt'), Date.now())
    clearTimeout(spaceTimer)
    spaceTimer = setTimeout(async () => {
      const acc = get().account
      if (!acc) return
      try { await cloudPutSpace(acc.id, get().templates, get().assets, (await idbGet<number>(K('space:updatedAt'))) || Date.now()) } catch (e) { set({ syncError: (e as Error).message }) }
    }, 3000)
  }
  const markSynced = async (ids: string[], replace = false) => {
    const cur = replace ? [] : ((await idbGet<string[]>(K('cloud:synced'))) || [])
    await idbSet(K('cloud:synced'), [...new Set([...cur, ...ids])])
  }
  /** déplace (ou copie) toutes les données d'un espace vers un autre */
  const moveData = async (from: string, to: string, move: boolean) => {
    const list = (await idbGet<ProjectMeta[]>(from + 'projects:index')) || []
    const dest = (await idbGet<ProjectMeta[]>(to + 'projects:index')) || []
    for (const m of list) {
      const p = await idbGet<Project>(from + 'project:' + m.id)
      if (p) await idbSet(to + 'project:' + m.id, p)
      if (move) await idbDel(from + 'project:' + m.id)
    }
    await idbSet(to + 'projects:index', [...list, ...dest.filter((d) => !list.some((m) => m.id === d.id))])
    for (const k of ['templates', 'assets', 'history']) {
      const v = await idbGet<unknown[]>(from + k)
      if (v?.length) await idbSet(to + k, [...v, ...((await idbGet<unknown[]>(to + k)) || [])])
      if (move) await idbDel(from + k)
    }
    if (move) await idbDel(from + 'projects:index')
    return list.length
  }

  return {
  ready: false,
  needAuth: false,
  account: null,
  trash: [],
  syncing: false,
  syncError: '',
  view: { name: 'dashboard' },
  settings: loadSettings(),
  index: [],
  project: null,
  past: [],
  future: [],
  templates: [],
  assets: [],
  history: [],
  assistantOpen: false,
  toast: null,
  saving: false,

  async init() {
    const sess = readSession()
    const acc = sess?.id ? listAccounts().find((a) => a.id === sess.id) : undefined
    if (acc && (acc.kind === 'local' || cloudSignedIn(acc.id))) return get().enterSpace(acc)
    if (sess?.guest) return get().enterSpace(null)
    set({ ready: true, needAuth: true })
  },

  async enterSpace(a, remember = true) {
    await get().saveNow()
    NS = nsOf(a?.id)
    writeSession(a ? { id: a.id } : { guest: true }, remember)
    if (a) upsertAccount(a)
    const [list, templates, assets, history] = await Promise.all([
      idbGet<ProjectMeta[]>(K('projects:index')), idbGet<Template[]>(K('templates')), idbGet<Asset[]>(K('assets')), idbGet<HistoryEntry[]>(K('history')),
    ])
    // corbeille : suppression définitive après 30 jours
    const now = Date.now()
    const expired = (list || []).filter((m) => m.trashedAt && now - m.trashedAt > TRASH_DAYS * 864e5)
    for (const m of expired) await idbDel(K('project:' + m.id))
    const keep = (list || []).filter((m) => !expired.includes(m))
    if (expired.length) await idbSet(K('projects:index'), keep)
    const settings = loadSettings()
    if (a && (!settings.userName || settings.userName === 'Moi')) settings.userName = a.name
    set({ ready: true, needAuth: false, account: a, settings, ...split(keep), templates: templates || [], assets: assets || [], history: history || [], project: null, past: [], future: [], view: { name: 'dashboard' }, syncError: '' })
    const last = localStorage.getItem(LS('edicrea.lastView'))
    if (last) { try { const v = JSON.parse(last) as View; if (v.name === 'project') await get().openProject(v.id); else set({ view: v }) } catch { /* ignore */ } }
    if (a?.kind === 'cloud') void get().syncNow(true)
  },

  async signOut() {
    await get().saveNow()
    const a = get().account
    if (a?.kind === 'cloud') cloudSignOut(a.id)
    writeSession(null)
    NS = ''
    set({ needAuth: true, account: null, project: null, index: [], trash: [], templates: [], assets: [], history: [], view: { name: 'dashboard' } })
  },

  updateAccount(patch) {
    const a = get().account
    if (!a) return
    const n = { ...a, ...patch }
    upsertAccount(n)
    set({ account: n })
  },

  async deleteAccount() {
    const a = get().account
    if (!a) return
    for (const m of all()) await idbDel(K('project:' + m.id))
    for (const k of ['projects:index', 'templates', 'assets', 'history', 'cloud:synced', 'space:updatedAt']) await idbDel(K(k))
    localStorage.removeItem(LS('edicrea.settings')); localStorage.removeItem(LS('edicrea.lastView'))
    if (a.kind === 'cloud') cloudSignOut(a.id)
    removeAccountRecord(a.id)
    writeSession(null); NS = ''
    set({ needAuth: true, account: null, project: null, index: [], trash: [], templates: [], assets: [], history: [] })
  },

  async moveGuestData(fromId = null) {
    const a = get().account
    if (!a || nsOf(fromId) === NS) return 0
    const n = await moveData(nsOf(fromId), NS, true)
    // les réglages (clés API…) de l'espace invité sont recopiés dans le compte
    const guest = localStorage.getItem(fromId ? `edicrea.settings.${fromId}` : 'edicrea.settings')
    if (guest && !localStorage.getItem(LS('edicrea.settings'))) { localStorage.setItem(LS('edicrea.settings'), guest); set({ settings: { ...loadSettings(), userName: a.name } }) }
    const [list, templates, assets, history] = await Promise.all([idbGet<ProjectMeta[]>(K('projects:index')), idbGet<Template[]>(K('templates')), idbGet<Asset[]>(K('assets')), idbGet<HistoryEntry[]>(K('history'))])
    set({ ...split(list || []), templates: templates || [], assets: assets || [], history: history || [] })
    if (cloudOn()) { (list || []).forEach((m) => schedulePush(m.id)); schedulePushSpace() }
    return n
  },

  async syncNow(quiet) {
    const a = get().account
    if (!a || a.kind !== 'cloud' || get().syncing) return
    set({ syncing: true, syncError: '' })
    try {
      await get().saveNow()
      const remote = await cloudList(a.id)
      const synced = new Set((await idbGet<string[]>(K('cloud:synced'))) || [])
      const local = new Map(all().map((m) => [m.id, m]))
      let down = 0, up = 0, removed = 0
      const metas = new Map(local)
      for (const r of remote) {
        const l = local.get(r.id)
        if (!l || r.updated_at > l.updatedAt) {
          const data = (await cloudGet(a.id, r.id)) as Project | undefined
          if (data) { await idbSet(K('project:' + r.id), data); metas.set(r.id, meta(data)); down++ }
        } else if (l.updatedAt > r.updated_at) {
          const p = await idbGet<Project>(K('project:' + r.id))
          if (p) { await cloudPut(a.id, p.id, p.updatedAt, meta(p), p); up++ }
        }
      }
      for (const [id] of local) {
        if (remote.some((r) => r.id === id)) continue
        if (synced.has(id) && !(get().view.name === 'project' && (get().view as { id: string }).id === id)) { await idbDel(K('project:' + id)); metas.delete(id); removed++ } // supprimé sur un autre appareil
        else { const p = await idbGet<Project>(K('project:' + id)); if (p) { await cloudPut(a.id, p.id, p.updatedAt, meta(p), p); up++ } }
      }
      await saveAll([...metas.values()])
      await markSynced([...metas.keys()], true)
      // modèles et ressources : la version la plus récente l'emporte
      const sp = await cloudGetSpace(a.id)
      const localSpace = (await idbGet<number>(K('space:updatedAt'))) || 0
      if (sp && sp.updated_at > localSpace) {
        const templates = (sp.templates as Template[]) || [], assets = (sp.assets as Asset[]) || []
        await idbSet(K('templates'), templates); await idbSet(K('assets'), assets); await idbSet(K('space:updatedAt'), sp.updated_at)
        set({ templates, assets })
      } else if (localSpace > (sp?.updated_at || 0) || (!sp && (get().templates.length || get().assets.length))) await cloudPutSpace(a.id, get().templates, get().assets, localSpace || Date.now())
      get().updateAccount({ lastSync: Date.now() })
      if (!quiet || down || removed) get().notify(`Synchronisé : ${down} reçu(s), ${up} envoyé(s)${removed ? `, ${removed} supprimé(s)` : ''}.`)
    } catch (e) {
      set({ syncError: (e as Error).message })
      if (!quiet) get().notify((e as Error).message)
    } finally { set({ syncing: false }) }
  },

  async renameProject(id, name) {
    const p = await idbGet<Project>(K('project:' + id))
    if (!p || !name.trim()) return
    p.name = name.trim(); p.updatedAt = Date.now()
    await idbSet(K('project:' + id), p)
    if (get().project?.id === id) set({ project: { ...get().project!, name: p.name, updatedAt: p.updatedAt } })
    await saveAll(all().map((m) => (m.id === id ? meta(p) : m)))
    schedulePush(id)
  },

  async toggleFavorite(id) {
    const p = await idbGet<Project>(K('project:' + id))
    if (!p) return
    p.favorite = !p.favorite; p.updatedAt = Date.now()
    await idbSet(K('project:' + id), p)
    await saveAll(all().map((m) => (m.id === id ? meta(p) : m)))
    schedulePush(id)
  },

  async trashProject(id) {
    const p = await idbGet<Project>(K('project:' + id))
    if (!p) return
    p.trashedAt = Date.now(); p.updatedAt = Date.now()
    await idbSet(K('project:' + id), p)
    await saveAll(all().map((m) => (m.id === id ? meta(p) : m)))
    if (get().project?.id === id) set({ project: null, view: { name: 'dashboard' } })
    get().log(`Projet mis à la corbeille : ${p.name}`, id)
    get().notify(`« ${p.name} » est dans la corbeille (30 jours pour le restaurer).`)
    schedulePush(id)
  },

  async restoreProject(id) {
    const p = await idbGet<Project>(K('project:' + id))
    if (!p) return
    delete p.trashedAt; p.updatedAt = Date.now()
    await idbSet(K('project:' + id), p)
    await saveAll(all().map((m) => (m.id === id ? meta(p) : m)))
    get().notify(`« ${p.name} » restauré.`)
    schedulePush(id)
  },

  async emptyTrash() {
    for (const m of get().trash) await get().deleteProject(m.id)
  },

  go(v) {
    if (get().project && v.name !== 'project') void get().saveNow()
    set({ view: v })
    try { localStorage.setItem(LS('edicrea.lastView'), JSON.stringify(v)) } catch { /* ignore */ }
  },

  setSettings(p) {
    const s = { ...get().settings, ...p }
    localStorage.setItem(LS('edicrea.settings'), JSON.stringify(s))
    set({ settings: s })
  },

  async createProject(kind, name, client = '') {
    const now = Date.now()
    const p: Project = { id: uid(), kind, name, client, createdAt: now, updatedAt: now, step: 0, versions: [], comments: [] }
    if (kind === 'book') p.book = newBookData()
    if (kind === 'poster') p.poster = newPosterData()
    if (kind === 'design') p.design = { width: 1080, height: 1080, unitsPerMm: 0, bleedMm: 0, json: null }
    await idbSet(K('project:' + p.id), p)
    const index = [meta(p), ...get().index]
    await idbSet(K('projects:index'), [...index, ...get().trash])
    set({ index })
    schedulePush(p.id)
    get().log(`Projet créé : ${name}`, p.id)
    await get().openProject(p.id)
    return p.id
  },

  async openProject(id) {
    const p = await idbGet<Project>(K('project:' + id))
    if (!p) { set({ view: { name: 'dashboard' } }); return }
    set({ project: p, past: [], future: [], view: { name: 'project', id } })
    localStorage.setItem(LS('edicrea.lastView'), JSON.stringify({ name: 'project', id }))
  },

  async deleteProject(id) {
    await idbDel(K('project:' + id))
    await saveAll(all().filter((m) => m.id !== id))
    if (get().project?.id === id) set({ project: null })
    const a = get().account
    if (cloudOn() && a) {
      try { await cloudDelete(a.id, id); const ids = ((await idbGet<string[]>(K('cloud:synced'))) || []).filter((x) => x !== id); await idbSet(K('cloud:synced'), ids) } catch (e) { set({ syncError: (e as Error).message }) }
    }
  },

  async duplicateProject(id) {
    const p = await idbGet<Project>(K('project:' + id))
    if (!p) return
    const c: Project = { ...structuredClone(p), id: uid(), name: p.name + ' (copie)', createdAt: Date.now(), updatedAt: Date.now() }
    await idbSet(K('project:' + c.id), c)
    const index = [meta(c), ...get().index]
    await idbSet(K('projects:index'), [...index, ...get().trash])
    set({ index })
    schedulePush(c.id)
  },

  async importProject(p) {
    const c = { ...p, id: uid(), updatedAt: Date.now() }
    await idbSet(K('project:' + c.id), c)
    const index = [meta(c), ...get().index]
    await idbSet(K('projects:index'), [...index, ...get().trash])
    set({ index })
    schedulePush(c.id)
    get().log(`Projet importé : ${c.name}`, c.id)
  },

  update(fn, opts) {
    const cur = get().project
    if (!cur) return
    const before = opts?.undoable === false ? null : projectData(cur)
    const next = structuredClone(cur)
    fn(next)
    next.updatedAt = Date.now()
    const past = before ? [...get().past, before].slice(-60) : get().past
    set({ project: next, past, future: before ? [] : get().future, saving: true })
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => void get().saveNow(), 800) // sauvegarde automatique
  },

  undo() {
    const { past, project } = get()
    if (!project || !past.length) return
    const prev = JSON.parse(past[past.length - 1])
    const futureEntry = projectData(project)
    set({ project: { ...project, ...prev, updatedAt: Date.now() }, past: past.slice(0, -1), future: [futureEntry, ...get().future] })
    void get().saveNow()
  },

  redo() {
    const { future, project } = get()
    if (!project || !future.length) return
    const nxt = JSON.parse(future[0])
    set({ project: { ...project, ...nxt, updatedAt: Date.now() }, future: future.slice(1), past: [...get().past, projectData(project)] })
    void get().saveNow()
  },

  snapshot(label) {
    get().update((p) => {
      p.versions = [{ id: uid(), label, at: Date.now(), data: JSON.stringify({ book: p.book, poster: p.poster, design: p.design }) }, ...p.versions].slice(0, 40)
    }, { undoable: false })
    get().log(`Version enregistrée : ${label}`, get().project?.id)
  },

  restoreVersion(vid) {
    const p = get().project
    const v = p?.versions.find((x) => x.id === vid)
    if (!v) return
    get().snapshot('Avant restauration de « ' + v.label + ' »')
    const data = JSON.parse(v.data)
    get().update((pp) => { pp.book = data.book; pp.poster = data.poster; pp.design = data.design })
    get().notify('Version restaurée')
  },

  async saveNow() {
    const p = get().project
    if (!p) return
    const ns = NS, dirty = get().saving
    clearTimeout(saveTimer)
    await idbSet(ns + 'project:' + p.id, p)
    if (ns !== NS) return
    const index = get().index.map((m) => (m.id === p.id ? meta(p) : m)).sort((a, b) => b.updatedAt - a.updatedAt)
    await idbSet(ns + 'projects:index', [...index, ...get().trash])
    set({ index, saving: false })
    if (dirty) schedulePush(p.id)
  },

  addTemplate(t) {
    const templates = [{ ...t, id: uid(), createdAt: Date.now() }, ...get().templates]
    void idbSet(K('templates'), templates)
    set({ templates })
    schedulePushSpace()
    get().notify(t.kind === 'layout' ? 'Gabarit enregistré dans « Mes gabarits ».' : 'Modèle enregistré dans « Mes modèles »')
  },
  updateTemplate(id, patch) {
    const templates = get().templates.map((t) => (t.id === id ? { ...t, ...patch } : t))
    void idbSet(K('templates'), templates)
    set({ templates })
    schedulePushSpace()
  },
  removeTemplate(id) {
    const templates = get().templates.filter((t) => t.id !== id)
    void idbSet(K('templates'), templates)
    set({ templates })
    schedulePushSpace()
  },
  addAsset(a) {
    const assets = [{ ...a, id: uid(), createdAt: Date.now() }, ...get().assets]
    void idbSet(K('assets'), assets)
    set({ assets })
    schedulePushSpace()
  },
  removeAsset(id) {
    const assets = get().assets.filter((t) => t.id !== id)
    void idbSet(K('assets'), assets)
    set({ assets })
    schedulePushSpace()
  },
  log(text, projectId) {
    const history = [{ id: uid(), at: Date.now(), text, projectId }, ...get().history].slice(0, 500)
    void idbSet(K('history'), history)
    set({ history })
  },
  notify(t) {
    set({ toast: t })
    setTimeout(() => { if (get().toast === t) set({ toast: null }) }, 3200)
  },
  setAssistant(o) { set({ assistantOpen: o }) },
  }
})
