import { AlertTriangle, Check, ChevronLeft, CircleDollarSign, Home, LoaderCircle, MapPin, Megaphone, Users, X } from 'lucide-react'
import { NavLink, useNavigate } from 'react-router-dom'
import { useEffect, useState, type ReactNode } from 'react'
import { demoMode } from './lib/supabase'

export function PageHeader({ title, subtitle, action, showBack = false }: { title: string; subtitle?: string; action?: ReactNode; showBack?: boolean }) {
  const navigate = useNavigate()
  return <div className="mb-7 flex items-start gap-3">
    {showBack && <button className="btn-secondary !h-11 !w-11 !p-0 md:hidden" onClick={() => navigate(-1)} aria-label="Go back"><ChevronLeft size={20} /></button>}
    <div className="min-w-0 flex-1"><h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em]">{title}</h1>{subtitle && <p className="mt-1 text-[13px] text-muted">{subtitle}</p>}</div>
    {action}
  </div>
}

export function BottomNav() {
  const links = [
    { to: '/', label: 'Home', icon: Home }, { to: '/members', label: 'Members', icon: Users }, { to: '/status', label: 'Status', icon: MapPin },
    { to: '/finance', label: 'Finance', icon: CircleDollarSign }, { to: '/notice', label: 'Notice', icon: Megaphone },
  ]
  return <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E5E7EB] bg-white/95 px-3 pb-[max(.5rem,env(safe-area-inset-bottom))] pt-1 backdrop-blur md:hidden">
    <div className="mx-auto grid max-w-xl grid-cols-5">{links.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} className={({ isActive }) => `relative flex min-h-[3.75rem] min-w-0 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${isActive ? 'text-ink before:absolute before:top-0 before:h-0.5 before:w-4 before:rounded-full before:bg-logo' : 'text-[#A1A1AA]'}`}><Icon size={19} strokeWidth={1.8} /><span>{label}</span></NavLink>)}</div>
  </nav>
}

export function Dialog({ open, title, children, onClose, danger = false }: { open: boolean; title: string; children: ReactNode; onClose: () => void; danger?: boolean }) {
  if (!open) return null
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 p-2 pb-[max(.5rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:items-center sm:p-3" onMouseDown={(e) => e.currentTarget === e.target && onClose()}>
    <section className="max-h-[calc(100dvh-1rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl bg-white p-4 shadow-2xl sm:max-h-[90dvh] sm:p-5" role="dialog" aria-modal="true">
      <div className="mb-5 flex items-center gap-3">{danger && <span className="grid h-10 w-10 place-items-center rounded-full bg-red-50 text-red-600"><AlertTriangle size={20} /></span>}<h2 className="flex-1 text-xl font-bold">{title}</h2><button className="grid h-10 w-10 place-items-center rounded-full bg-black/[.04]" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
      {children}
    </section>
  </div>
}

export function Empty({ children }: { children: ReactNode }) { return <div className="card p-8 text-center text-sm text-black/50">{children}</div> }
export function Loading() { return <div className="grid min-h-[60vh] place-items-center"><LoaderCircle className="animate-spin text-black/40" size={30} /></div> }
export function DemoBanner() { if (!demoMode) return null; return <div className="sticky top-0 z-40 bg-primary px-3 py-1.5 text-center text-xs font-bold text-white">DEMO MODE · sample data · changes last only for this session</div> }
export function OfflineBanner() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine)
  useEffect(() => { const on = () => setOnline(true); const off = () => setOnline(false); window.addEventListener('online', on); window.addEventListener('offline', off); return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) } }, [])
  if (online) return null
  return <div className="sticky top-0 z-50 bg-error px-3 py-2 text-center text-xs font-medium text-white">OFFLINE · viewing cached screen · changes are disabled</div>
}
export function ErrorBanner({ message }: { message: string | null }) { if (!message) return null; return <div className="mb-4 rounded-xl border border-[#E9BDBD] bg-[#FBEDED] px-4 py-3 text-sm font-medium text-error">{message}</div> }
export function ConfirmButton({ onConfirm, children, className = 'btn-danger', message = 'Are you sure? This action will be recorded.' }: { onConfirm: () => void | Promise<void>; children: ReactNode; className?: string; message?: string }) {
  return <button className={className} onClick={() => { if (window.confirm(message)) void onConfirm() }}>{children}</button>
}
export function Status({ value }: { value: string }) {
  const good = ['present', 'confirmed', 'published', 'purchased', 'in stock'].includes(value.toLowerCase())
  const neutral = ['personal leave', 'approved', 'low stock', 'requested'].includes(value.toLowerCase())
  return <span className={`pill ${good ? 'bg-[#EAF5F1] text-success' : neutral ? 'bg-[#F1F1F2] text-[#52525B]' : 'bg-[#FBEDED] text-error'}`}>{good && <Check size={12} />}{value}</span>
}
