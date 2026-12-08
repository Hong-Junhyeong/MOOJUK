import { BookOpen, Home, LogIn, Megaphone, Settings, Sparkles, SprayCan, Users, WalletCards } from 'lucide-react'
import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react'
import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { BottomNav, DemoBanner, ErrorBanner, Loading, OfflineBanner } from './components'
import { configured, demoMode, supabase } from './lib/supabase'
import { StoreProvider, useStore } from './store'
import type { Profile } from './types'
import HomePage from './pages/Home'
const MembersPage = lazy(() => import('./pages/Members'))
const FinancePage = lazy(() => import('./pages/Finance'))
const PodiumPage = lazy(() => import('./pages/Podium'))
const CleaningPage = lazy(() => import('./pages/Cleaning'))
const AcademicPage = lazy(() => import('./pages/Academic'))
const NoticePage = lazy(() => import('./pages/Notice'))
const SettingsPage = lazy(() => import('./pages/Settings'))

const demoProfile: Profile = { id: 'demo-admin', display_name: 'Demo Administrator', role: 'administrator', permissions: [] }

export default function App() {
  const [profile, setProfile] = useState<Profile | null>(demoMode ? demoProfile : null); const [checking, setChecking] = useState(configured && !demoMode); const [authError, setAuthError] = useState('')
  useEffect(() => {
    if (!supabase || demoMode) return
    const client = supabase
    const load = async (userId?: string) => { if (!userId) { setProfile(null); setChecking(false); return }; const { data, error } = await client.from('profiles').select('id, display_name, role, department_permissions(department)').eq('id', userId).single(); if (error) { setAuthError('This account has not been approved for MOOJUK.'); setProfile(null) } else setProfile({ id: data.id, display_name: data.display_name, role: data.role, permissions: data.department_permissions?.map((p: any) => p.department) ?? [] }); setChecking(false) }
    void client.auth.getSession().then(({ data }) => load(data.session?.user.id)); const { data: sub } = client.auth.onAuthStateChange((_event, session) => void load(session?.user.id)); return () => sub.subscription.unsubscribe()
  }, [])
  if (checking) return <Loading />
  if (!configured && !demoMode) return <ConfigurationRequired />
  if (!profile) return <Login error={authError} />
  const signOut = async () => { if (demoMode) return; await supabase?.auth.signOut(); setProfile(null) }
  return <StoreProvider profile={profile}><Shell onSignOut={signOut} /></StoreProvider>
}

function Shell({ onSignOut }: { onSignOut: () => Promise<void> }) {
  const { loading, error } = useStore(); if (loading) return <Loading />
  const links = [{ to: '/', label: 'Home', icon: Home }, { to: '/members', label: 'Members', icon: Users }, { to: '/podium', label: 'Morning Podium', icon: Sparkles }, { to: '/finance', label: 'Finance', icon: WalletCards }, { to: '/cleaning', label: 'Cleaning', icon: SprayCan }, { to: '/academic', label: 'Economist / NPR', icon: BookOpen }, { to: '/notice', label: 'Notice', icon: Megaphone }, { to: '/settings', label: 'Settings', icon: Settings }]
  return <><OfflineBanner /><DemoBanner /><div className="min-h-screen md:grid md:grid-cols-[15rem_1fr]"><aside className="sticky top-0 hidden h-screen border-r border-[#E5E7EB] bg-white p-4 md:block"><div className="px-3 py-5"><div className="text-2xl font-bold tracking-[-0.04em] text-logo">MOOJUK.</div><div className="mt-1 text-xs text-muted">Dormitory Management</div></div><nav className="mt-4 space-y-1">{links.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} className={({ isActive }) => `relative flex min-h-11 items-center gap-3 rounded-[10px] px-3 text-sm font-medium transition-colors ${isActive ? 'bg-[#FAF5F1] text-ink before:absolute before:left-0 before:h-5 before:w-0.5 before:rounded-full before:bg-logo' : 'text-muted hover:bg-[#F7F8FA] hover:text-ink'}`}><Icon size={18} strokeWidth={1.8} />{label}</NavLink>)}</nav></aside><main className="min-w-0"><div className="mx-auto max-w-5xl overflow-x-hidden px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-5 sm:px-5 md:px-8 md:pb-12 md:pt-9"><ErrorBanner message={error} /><Suspense fallback={<Loading />}><Routes><Route path="/" element={<HomePage />} /><Route path="/members" element={<MembersPage />} /><Route path="/podium" element={<PodiumPage />} /><Route path="/finance" element={<FinancePage />} /><Route path="/inventory" element={<Navigate to="/finance" replace />} /><Route path="/shopping" element={<Navigate to="/finance" replace />} /><Route path="/cleaning" element={<CleaningPage />} /><Route path="/academic" element={<AcademicPage />} /><Route path="/notice" element={<NoticePage />} /><Route path="/settings" element={<SettingsPage onSignOut={onSignOut} />} /><Route path="*" element={<Navigate to="/" replace />} /></Routes></Suspense></div></main></div><BottomNav /></>
}

function Login({ error }: { error: string }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [message, setMessage] = useState(error); const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => { e.preventDefault(); if (!supabase) return; setBusy(true); setMessage(''); const { error: signError } = await supabase.auth.signInWithPassword({ email, password }); if (signError) setMessage(signError.message); setBusy(false) }
  return <div className="grid min-h-screen place-items-center bg-canvas p-4"><section className="card w-full max-w-md p-6 md:p-8"><div><h1 className="text-2xl font-bold tracking-[-0.04em] text-logo">MOOJUK.</h1><p className="mt-1 text-sm text-muted">Dormitory Management</p></div><p className="mt-7 text-sm text-[#52525B]">Sign in with your approved account.</p>{message && <div className="mt-4 rounded-lg bg-red-50 p-3 text-sm font-medium text-error">{message}</div>}<form className="mt-5 space-y-4" onSubmit={submit}><label><span className="label">Email</span><input className="field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label><label><span className="label">Password</span><input className="field" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label><button className="btn-primary w-full" disabled={busy}><LogIn size={17} />{busy ? 'Signing in…' : 'Sign in'}</button></form></section></div>
}

function ConfigurationRequired() { return <div className="grid min-h-screen place-items-center p-4"><section className="card max-w-lg p-7"><h1 className="text-2xl font-bold">MOOJUK needs Supabase configuration</h1><p className="mt-3 text-sm leading-relaxed text-black/55">Copy <code>.env.example</code> to <code>.env</code>, add the project URL and publishable key, run the SQL migrations, and restart the app. For a clearly labeled local preview only, set <code>VITE_DEMO_MODE=true</code>.</p></section></div> }
