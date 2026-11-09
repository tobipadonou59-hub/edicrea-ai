// ───────── Comptes EDICREA AI
// • Compte local : créé sur l'appareil, protégé par un mot de passe (empreinte PBKDF2), projets séparés.
// • Compte en ligne (Supabase, offre gratuite) : connexion par e-mail, projets synchronisés entre appareils.

export interface Account {
  id: string
  name: string
  email: string
  kind: 'local' | 'cloud'
  color: string
  createdAt: number
  /** compte local : sel + empreinte du mot de passe */
  salt?: string
  hash?: string
  lastSync?: number
}

export interface Session { id?: string; guest?: boolean }

const ACCOUNTS_KEY = 'edicrea.accounts'
const SESSION_KEY = 'edicrea.session'
export const COLORS = ['#d4a24c', '#5b8def', '#3fb68b', '#e0607e', '#9b7bf0', '#f08a3c', '#2bb3c0', '#c46bd6']

export const listAccounts = (): Account[] => { try { return JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || '[]') } catch { return [] } }
export const saveAccounts = (a: Account[]) => localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(a))
export const upsertAccount = (a: Account) => saveAccounts([a, ...listAccounts().filter((x) => x.id !== a.id)])
export const removeAccountRecord = (id: string) => saveAccounts(listAccounts().filter((x) => x.id !== id))

export function readSession(): Session | null {
  try { const s = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY); return s ? JSON.parse(s) : null } catch { return null }
}
export function writeSession(s: Session | null, remember = true) {
  try {
    localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY)
    if (s) (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(s))
  } catch { /* stockage indisponible */ }
}

/** Préfixe des données (IndexedDB / localStorage) de chaque compte ; l'espace invité n'a pas de préfixe. */
export const nsOf = (id?: string | null) => (id ? `u:${id}:` : '')

// ───────── Mots de passe (comptes locaux)
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
async function pbkdf2(password: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 150000 }, key, 256)
  return hex(bits)
}
export async function hashPassword(password: string) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)).buffer)
  return { salt, hash: await pbkdf2(password, salt) }
}
export async function checkPassword(a: Account, password: string) { return !!a.salt && (await pbkdf2(password, a.salt)) === a.hash }

export function passwordProblem(p: string) {
  if (p.length < 8) return 'Le mot de passe doit contenir au moins 8 caractères.'
  if (!/[A-Za-zÀ-ÿ]/.test(p) || !/\d/.test(p)) return 'Utilisez au moins une lettre et un chiffre.'
  return ''
}
export const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim())

// ───────── Compte en ligne : Supabase (API REST, sans dépendance)
export interface CloudConfig { url: string; anonKey: string }
export function cloudConfig(): CloudConfig | null {
  const env = import.meta.env as Record<string, string | undefined>
  if (env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY) return { url: env.VITE_SUPABASE_URL.replace(/\/$/, ''), anonKey: env.VITE_SUPABASE_ANON_KEY }
  try { const c = JSON.parse(localStorage.getItem('edicrea.cloud') || 'null'); if (c?.url && c?.anonKey) return { url: String(c.url).replace(/\/$/, ''), anonKey: c.anonKey } } catch { /* */ }
  return null
}
export const cloudFromEnv = () => !!(import.meta.env as Record<string, string | undefined>).VITE_SUPABASE_URL
export const setCloudConfig = (c: CloudConfig | null) => { if (c) localStorage.setItem('edicrea.cloud', JSON.stringify(c)); else localStorage.removeItem('edicrea.cloud') }

interface Tokens { access_token: string; refresh_token: string; expires_at: number }
const tokKey = (id: string) => `edicrea.tokens.${id}`
const loadTokens = (id: string): Tokens | null => { try { return JSON.parse(localStorage.getItem(tokKey(id)) || 'null') } catch { return null } }
const saveTokens = (id: string, t: Tokens | null) => { if (t) localStorage.setItem(tokKey(id), JSON.stringify(t)); else localStorage.removeItem(tokKey(id)) }

async function authFetch(path: string, body: unknown) {
  const c = cloudConfig()
  if (!c) throw new Error('Le compte en ligne n’est pas configuré.')
  let r: Response
  try { r = await fetch(`${c.url}/auth/v1/${path}`, { method: 'POST', headers: { apikey: c.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }
  catch { throw new Error('Serveur injoignable : vérifiez votre connexion internet.') }
  const j = await r.json().catch(() => ({}))
  if (!r.ok) {
    const m = String(j.msg || j.error_description || j.message || j.error || r.statusText)
    if (/invalid login|invalid_grant|credentials/i.test(m)) throw new Error('E-mail ou mot de passe incorrect.')
    if (/not confirmed/i.test(m)) throw new Error('Confirmez d’abord votre adresse : ouvrez le lien reçu par e-mail.')
    if (/already registered|already exists/i.test(m)) throw new Error('Un compte existe déjà avec cette adresse : connectez-vous.')
    if (/rate limit/i.test(m)) throw new Error('Trop de tentatives : réessayez dans quelques minutes.')
    throw new Error(m)
  }
  return j
}
const toTokens = (j: { access_token: string; refresh_token: string; expires_in?: number; expires_at?: number }): Tokens => ({ access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at ? j.expires_at * 1000 : Date.now() + (j.expires_in || 3600) * 1000 })

export async function cloudSignUp(email: string, password: string, name: string): Promise<{ account?: Account; needConfirm?: boolean }> {
  const j = await authFetch('signup', { email: email.trim(), password, data: { name } })
  const user = j.user || j
  if (!j.access_token) return { needConfirm: true }
  const account: Account = { id: user.id, name, email: email.trim(), kind: 'cloud', color: COLORS[Math.floor(Math.random() * COLORS.length)], createdAt: Date.now() }
  saveTokens(account.id, toTokens(j))
  return { account }
}

export async function cloudSignIn(email: string, password: string): Promise<Account> {
  const j = await authFetch('token?grant_type=password', { email: email.trim(), password })
  const prev = listAccounts().find((a) => a.id === j.user.id)
  const account: Account = prev ? { ...prev, email: j.user.email } : { id: j.user.id, name: j.user.user_metadata?.name || email.split('@')[0], email: j.user.email, kind: 'cloud', color: COLORS[Math.floor(Math.random() * COLORS.length)], createdAt: Date.now() }
  saveTokens(account.id, toTokens(j))
  return account
}

export async function cloudResetPassword(email: string) {
  const c = cloudConfig()
  if (!c) throw new Error('Le compte en ligne n’est pas configuré.')
  await authFetch('recover', { email: email.trim(), redirect_to: location.origin })
}

export function cloudSignOut(id: string) {
  const t = loadTokens(id); const c = cloudConfig()
  if (t && c) void fetch(`${c.url}/auth/v1/logout`, { method: 'POST', headers: { apikey: c.anonKey, Authorization: `Bearer ${t.access_token}` } }).catch(() => null)
  saveTokens(id, null)
}
export const cloudSignedIn = (id: string) => !!loadTokens(id)

async function token(id: string): Promise<string> {
  const t = loadTokens(id)
  if (!t) throw new Error('Session expirée : reconnectez-vous.')
  if (t.expires_at - Date.now() > 60_000) return t.access_token
  const j = await authFetch('token?grant_type=refresh_token', { refresh_token: t.refresh_token }).catch(() => { saveTokens(id, null); throw new Error('Session expirée : reconnectez-vous.') })
  const nt = toTokens(j); saveTokens(id, nt); return nt.access_token
}

export async function cloudUpdateUser(id: string, patch: { password?: string; email?: string; name?: string }) {
  const c = cloudConfig()!
  const r = await fetch(`${c.url}/auth/v1/user`, { method: 'PUT', headers: { apikey: c.anonKey, Authorization: `Bearer ${await token(id)}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...(patch.password ? { password: patch.password } : {}), ...(patch.email ? { email: patch.email } : {}), ...(patch.name ? { data: { name: patch.name } } : {}) }) })
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.msg || j.message || 'Mise à jour refusée.') }
}

async function rest(id: string, path: string, init: RequestInit = {}) {
  const c = cloudConfig()
  if (!c) throw new Error('Le compte en ligne n’est pas configuré.')
  const r = await fetch(`${c.url}/rest/v1/${path}`, { ...init, headers: { apikey: c.anonKey, Authorization: `Bearer ${await token(id)}`, 'Content-Type': 'application/json', ...(init.headers || {}) } })
  if (!r.ok) {
    const j = await r.json().catch(() => ({}))
    const m = String(j.message || r.statusText)
    if (/relation .* does not exist|Could not find the table/i.test(m)) throw new Error('Base en ligne non initialisée : exécutez le script SQL fourni (Mon compte → Compte en ligne).')
    throw new Error('Synchronisation : ' + m)
  }
  return r.status === 204 ? null : r.json().catch(() => null)
}

export interface RemoteMeta { id: string; updated_at: number; meta: Record<string, unknown> }
export const cloudList = (id: string) => rest(id, 'edicrea_projects?select=id,updated_at,meta') as Promise<RemoteMeta[]>
export async function cloudGet(id: string, pid: string) { const r = (await rest(id, `edicrea_projects?select=data&id=eq.${encodeURIComponent(pid)}`)) as { data: unknown }[]; return r[0]?.data }
export const cloudPut = (id: string, pid: string, updatedAt: number, meta: unknown, data: unknown) =>
  rest(id, 'edicrea_projects?on_conflict=user_id,id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ id: pid, user_id: id, updated_at: updatedAt, meta, data }) })
export const cloudDelete = (id: string, pid: string) => rest(id, `edicrea_projects?id=eq.${encodeURIComponent(pid)}`, { method: 'DELETE' })
export async function cloudGetSpace(id: string) { const r = (await rest(id, 'edicrea_space?select=templates,assets,updated_at')) as { templates: unknown; assets: unknown; updated_at: number }[]; return r[0] || null }
export const cloudPutSpace = (id: string, templates: unknown, assets: unknown, updatedAt: number) =>
  rest(id, 'edicrea_space?on_conflict=user_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ user_id: id, templates, assets, updated_at: updatedAt }) })

/** Script à exécuter une fois dans Supabase (SQL Editor) : tables + règles de sécurité (chacun ne voit que ses données). */
export const CLOUD_SQL = `-- EDICREA AI : stockage des projets par compte
create table if not exists public.edicrea_projects (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  updated_at bigint not null,
  meta jsonb not null,
  data jsonb not null,
  primary key (user_id, id)
);
create table if not exists public.edicrea_space (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  templates jsonb,
  assets jsonb,
  updated_at bigint not null
);
alter table public.edicrea_projects enable row level security;
alter table public.edicrea_space enable row level security;
drop policy if exists "edicrea own projects" on public.edicrea_projects;
create policy "edicrea own projects" on public.edicrea_projects for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "edicrea own space" on public.edicrea_space;
create policy "edicrea own space" on public.edicrea_space for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
`
