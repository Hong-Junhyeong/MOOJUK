import { BookOpen, Clock3, Home, LogIn, LogOut, MapPin, Megaphone, Settings, Sparkles, SprayCan, UserPlus, Users, WalletCards } from 'lucide-react'
import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react'
import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { BottomNav, DemoBanner, ErrorBanner, Loading, OfflineBanner } from './components'
import { configured, demoMode, supabase } from './lib/supabase'
import { StoreProvider, useStore } from './store'
import type { AccountStatus, Profile } from './types'
import HomePage from './pages/Home'
const MembersPage = lazy(() => import('./pages/Members'))
const FinancePage = lazy(() => import('./pages/Finance'))
const WhereaboutsPage = lazy(() => import('./pages/Whereabouts'))
const PodiumPage = lazy(() => import('./pages/Podium'))
const CleaningPage = lazy(() => import('./pages/Cleaning'))
const AcademicPage = lazy(() => import('./pages/Academic'))
const NoticePage = lazy(() => import('./pages/Notice'))
const SettingsPage = lazy(() => import('./pages/Settings'))

const demoProfile: Profile = { id: 'demo-admin', display_name: 'Demo Administrator', role: 'administrator', account_status: 'approved', permissions: [] }

export default function App() {
  const [account, setAccount] = useState<Profile | null>(demoMode ? demoProfile : null); const [checking, setChecking] = useState(configured && !demoMode); const [authError, setAuthError] = useState('')
  useEffect(() => {
    if (!supabase || demoMode) return
    const client = supabase
    let accessChannel: ReturnType<typeof client.channel> | null = null
    let watchedUserId: string | null = null
    const watchAccess = (userId: string) => {
      if (watchedUserId === userId) return
      if (accessChannel) void client.removeChannel(accessChannel)
      watchedUserId = userId
      accessChannel = client.channel(`account-access-${userId}`).on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${userId}` }, () => void load(userId, false)).subscribe()
    }
    const load = async (userId?: string, subscribe = true) => {
      if (!userId) { setAccount(null); setChecking(false); watchedUserId = null; if (accessChannel) { void client.removeChannel(accessChannel); accessChannel = null }; return }
      const { data, error } = await client.from('profiles').select('id, display_name, role, account_status, department_permissions(department)').eq('id', userId).single()
      if (error) { setAuthError('Unable to load your account status. Please sign out and try again.'); setAccount(null) }
      else { setAuthError(''); setAccount({ id: data.id, display_name: data.display_name, role: data.role, account_status: data.account_status, permissions: data.department_permissions?.map((p: any) => p.department) ?? [] }) }
      setChecking(false)
      if (subscribe) watchAccess(userId)
    }
    void client.auth.getSession().then(({ data }) => load(data.session?.user.id)); const { data: sub } = client.auth.onAuthStateChange((_event, session) => void load(session?.user.id)); return () => { sub.subscription.unsubscribe(); if (accessChannel) void client.removeChannel(accessChannel) }
  }, [])
  if (checking) return <Loading />
  if (!configured && !demoMode) return <ConfigurationRequired />
  const signOut = async () => { if (demoMode) return; await supabase?.auth.signOut(); setAccount(null) }
  if (!account) return <Login error={authError} />
  if (account.account_status !== 'approved') return <AccountAccess account={account} onSignOut={signOut} />
  return <StoreProvider profile={account}><Shell onSignOut={signOut} /></StoreProvider>
}

function Shell({ onSignOut }: { onSignOut: () => Promise<void> }) {
  const { loading, error, ready, refresh } = useStore(); if (loading) return <Loading />; if (!ready) return <div className="mx-auto max-w-lg p-6"><ErrorBanner message={error || "Unable to load shared data."} /><button className="btn-primary" onClick={() => void refresh()}>Retry</button></div>
  const links = [{ to: '/', label: 'Home', icon: Home }, { to: '/members', label: 'Members', icon: Users }, { to: '/status', label: 'Status', icon: MapPin }, { to: '/podium', label: 'Morning Podium', icon: Sparkles }, { to: '/finance', label: 'Finance', icon: WalletCards }, { to: '/cleaning', label: 'Cleaning', icon: SprayCan }, { to: '/academic', label: 'Economist / NPR', icon: BookOpen }, { to: '/notice', label: 'Notice', icon: Megaphone }, { to: '/settings', label: 'Settings', icon: Settings }]
  return <><OfflineBanner /><DemoBanner /><div className="min-h-screen md:grid md:grid-cols-[15rem_1fr]"><aside className="sticky top-0 hidden h-screen border-r border-[#E5E7EB] bg-white p-4 md:block"><div className="px-3 py-5"><div className="text-2xl font-bold tracking-[-0.04em] text-logo">MOOJUK.</div><div className="mt-1 text-xs text-muted">Dormitory Management</div></div><nav className="mt-4 space-y-1">{links.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} className={({ isActive }) => `relative flex min-h-11 items-center gap-3 rounded-[10px] px-3 text-sm font-medium transition-colors ${isActive ? 'bg-[#FAF5F1] text-ink before:absolute before:left-0 before:h-5 before:w-0.5 before:rounded-full before:bg-logo' : 'text-muted hover:bg-[#F7F8FA] hover:text-ink'}`}><Icon size={18} strokeWidth={1.8} />{label}</NavLink>)}</nav></aside><main className="min-w-0"><div className="mx-auto max-w-5xl overflow-x-hidden px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-5 sm:px-5 md:px-8 md:pb-12 md:pt-9"><ErrorBanner message={error} /><Suspense fallback={<Loading />}><Routes><Route path="/" element={<HomePage />} /><Route path="/members" element={<MembersPage />} /><Route path="/status" element={<WhereaboutsPage />} /><Route path="/podium" element={<PodiumPage />} /><Route path="/finance" element={<FinancePage />} /><Route path="/inventory" element={<Navigate to="/finance" replace />} /><Route path="/shopping" element={<Navigate to="/finance" replace />} /><Route path="/cleaning" element={<CleaningPage />} /><Route path="/academic" element={<AcademicPage />} /><Route path="/notice" element={<NoticePage />} /><Route path="/settings" element={<SettingsPage onSignOut={onSignOut} />} /><Route path="*" element={<Navigate to="/" replace />} /></Routes></Suspense></div></main></div><BottomNav /></>
}

function Login({ error }: { error: string }) {
  const [mode, setMode] = useState<'login' | 'register'>('login'); const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [confirmPassword, setConfirmPassword] = useState(''); const [message, setMessage] = useState(error); const [success, setSuccess] = useState(false); const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!supabase) return; setBusy(true); setMessage(''); setSuccess(false)
    if (mode === 'login') {
      const { error: signError } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (signError) setMessage(signError.message)
    } else {
      if (!name.trim()) setMessage('Enter your English name.')
      else if (password !== confirmPassword) setMessage('Passwords do not match.')
      else if (password.length < 6) setMessage('Password must contain at least 6 characters.')
      else {
        const redirectTo = `${window.location.origin}${window.location.pathname}`
        const { data, error: signError } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { display_name: name.trim() }, emailRedirectTo: redirectTo } })
        if (signError) setMessage(signError.message)
        else if (!data.session) { setSuccess(true); setMessage('Check your email to verify your account, then sign in. Administrator approval is required after verification.'); setMode('login'); setPassword(''); setConfirmPassword('') }
      }
    }
    setBusy(false)
  }
  const changeMode = () => { setMode((current) => current === 'login' ? 'register' : 'login'); setMessage(''); setSuccess(false); setPassword(''); setConfirmPassword('') }
  return <div className="grid min-h-screen place-items-center bg-canvas p-4"><section className="card w-full max-w-md p-6 md:p-8"><div><h1 className="text-2xl font-bold tracking-[-0.04em] text-logo">MOOJUK.</h1><p className="mt-1 text-sm text-muted">Dormitory Management</p></div><h2 className="mt-7 text-xl font-semibold tracking-[-0.02em]">{mode === 'login' ? 'Sign in' : 'Create account'}</h2><p className="mt-1 text-[13px] text-muted">{mode === 'login' ? 'Use your approved account.' : 'New accounts require administrator approval.'}</p>{message && <div className={`mt-4 rounded-lg p-3 text-sm font-medium ${success ? 'bg-[#EAF5F1] text-success' : 'bg-[#FBEDED] text-error'}`}>{message}</div>}<form className="mt-5 space-y-4" onSubmit={submit}>{mode === 'register' && <label><span className="label">English Name</span><input className="field" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} /></label>}<label><span className="label">Email</span><input className="field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label><label><span className="label">Password</span><input className="field" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required value={password} onChange={(e) => setPassword(e.target.value)} /></label>{mode === 'register' && <label><span className="label">Confirm Password</span><input className="field" type="password" autoComplete="new-password" required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} /></label>}<button className="btn-primary w-full" disabled={busy}>{mode === 'login' ? <LogIn size={17} /> : <UserPlus size={17} />}{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create Account'}</button></form><button className="mt-4 min-h-11 w-full text-sm font-medium text-muted" onClick={changeMode}>{mode === 'login' ? 'Create Account' : 'Back to Sign In'}</button></section></div>
}

function AccountAccess({ account, onSignOut }: { account: Profile; onSignOut: () => Promise<void> }) {
  const content: Record<Exclude<AccountStatus, 'approved'>, { title: string; body: string }> = {
    pending: { title: 'Awaiting Approval', body: 'Your email is verified and your request is waiting for an administrator.' },
    rejected: { title: 'Request Not Approved', body: 'Your registration request was rejected. Contact an administrator if this should be reviewed.' },
    revoked: { title: 'Access Revoked', body: 'This account no longer has access to dormitory information. Contact an administrator for help.' },
  }
  const state = content[account.account_status as Exclude<AccountStatus, 'approved'>]
  return <div className="grid min-h-screen place-items-center bg-canvas p-4"><section className="card w-full max-w-md p-6 text-center md:p-8"><div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#F4E7DB] text-logo"><Clock3 size={22} /></div><h1 className="mt-5 text-2xl font-semibold tracking-[-0.03em]">{state.title}</h1><p className="mt-2 text-sm leading-6 text-muted">{state.body}</p><p className="mt-5 text-sm font-medium">{account.display_name}</p><button className="btn-secondary mt-6 w-full" onClick={() => void onSignOut()}><LogOut size={17} />Sign out</button></section></div>
}

function ConfigurationRequired() { return <div className="grid min-h-screen place-items-center p-4"><section className="card max-w-lg p-7"><h1 className="text-2xl font-bold">MOOJUK needs Supabase configuration</h1><p className="mt-3 text-sm leading-relaxed text-black/55">Copy <code>.env.example</code> to <code>.env</code>, add the project URL and publishable key, run the SQL migrations, and restart the app. For a clearly labeled local preview only, set <code>VITE_DEMO_MODE=true</code>.</p></section></div> }
