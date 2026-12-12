import {
  BookOpen,
  ChevronRight,
  Settings,
  Pencil,
  Sparkles,
  SprayCan,
  Sun,
  Users,
  WalletCards,
} from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useState, type FormEvent } from 'react'
import { Dialog } from '../components'
import { formatLongDate, seoulDate, won } from '../lib/date'
import { financialSummary } from '../lib/domain'
import { useStore } from '../store'

const departments = [
  { title: 'Morning Podium / Official Session', to: '/podium', icon: Sparkles },
  { title: 'Cleaning', to: '/cleaning', icon: SprayCan },
  { title: 'Economist / Printing out / NPR', to: '/academic', icon: BookOpen },
  { title: 'Finance', to: '/finance', icon: WalletCards },
]

export default function HomePage() {
  const store = useStore()
  const { data } = store
  const [sessionOpen, setSessionOpen] = useState(false)
  const [start, setStart] = useState('10:00'), [end, setEnd] = useState('11:00'), [sessionError, setSessionError] = useState('')
  const editSession = () => { setStart(data.morningSession.start); setEnd(data.morningSession.end); setSessionError(''); setSessionOpen(true) }
  const saveSession = async (event: FormEvent) => { event.preventDefault(); try { await store.setMorningSession(start, end); setSessionOpen(false) } catch (problem) { setSessionError(problem instanceof Error ? problem.message : 'Unable to save the session time.') } }
  const navigate = useNavigate()
  const today = seoulDate()
  const active = data.members.filter((member) => member.active)
  const present = data.attendance.filter(
    (attendance) => attendance.attendance_date === today
      && attendance.status === 'present'
      && active.some((member) => member.id === attendance.member_id),
  ).length
  const balance = financialSummary(data).currentBalance
  const attendancePercent = active.length ? Math.round((present / active.length) * 100) : 0

  return <div>
    <header className="mb-8 flex items-center gap-3">
      <div className="min-w-0 flex-1 text-2xl font-bold tracking-[-0.04em] text-logo">MOOJUK.</div>
      <Link to="/settings" className="grid h-11 w-11 place-items-center rounded-[10px] text-[#52525B] transition-colors hover:bg-white" aria-label="Settings">
        <Settings size={19} strokeWidth={1.8} />
      </Link>
    </header>

    <section className="mb-4">
      <p className="text-[13px] text-muted">{formatLongDate(today)}</p>
      <h1 className="mt-2 text-[28px] font-semibold tracking-[-0.03em]">Dashboard</h1>
    </section>

    <section className="grid grid-cols-2 gap-3 md:gap-4">
      <div className="relative min-w-0"><DashboardCard icon={Sun} label="Morning Session" value={`${data.morningSession.start}–${data.morningSession.end}`} onClick={() => navigate('/podium')} />{store.canManage('podium') && <button className="absolute right-2 top-2 grid h-11 w-11 place-items-center rounded-lg text-muted hover:bg-canvas" aria-label="Edit Morning Session" onClick={editSession}><Pencil size={15} /></button>}</div>
      <DashboardCard icon={BookOpen} label="NPR Homework" value="Before 21:00" onClick={() => navigate('/academic')} />
      <DashboardCard icon={Users} label="Attendance" value={`${present} / ${active.length}`} onClick={() => navigate('/members')} progress={attendancePercent} accent />
      <DashboardCard icon={WalletCards} label="Current Balance" value={won(balance)} onClick={() => navigate('/finance')} />
    </section>
    <Dialog open={sessionOpen} title="Edit Morning Session" onClose={() => setSessionOpen(false)}><form className="space-y-4" onSubmit={(event) => void saveSession(event)}><label><span className="label">Start Time</span><input className="field" type="time" required value={start} onChange={(event) => setStart(event.target.value)} /></label><label><span className="label">End Time</span><input className="field" type="time" required value={end} onChange={(event) => setEnd(event.target.value)} /></label>{sessionError && <p className="text-sm text-error">{sessionError}</p>}<div className="flex gap-2"><button type="button" className="btn-secondary flex-1" onClick={() => setSessionOpen(false)}>Cancel</button><button className="btn-primary flex-1">Save</button></div></form></Dialog>

    <section className="mt-7">
      <div className="mb-3 flex items-center justify-between"><h2 className="section-title">Departments</h2><span className="text-[13px] text-muted">04</span></div>
      <div className="card divide-y divide-[#EEEEF0]">
        {departments.map(({ title, to, icon: Icon }) => <Link key={to} to={to} className="flex min-h-[4.25rem] items-center gap-3 px-4 py-3 transition-colors hover:bg-[#FAFAFA]">
          <span className="grid h-8 w-8 shrink-0 place-items-center text-[#52525B]"><Icon size={18} strokeWidth={1.7} /></span>
          <span className="min-w-0 flex-1 text-[15px] font-normal leading-snug">{title}</span>
          <ChevronRight size={16} strokeWidth={1.7} className="shrink-0 text-[#A1A1AA]" />
        </Link>)}
      </div>
    </section>
  </div>
}

function DashboardCard({ icon: Icon, label, value, progress, accent = false, onClick }: {
  icon: typeof Sun
  label: string
  value: string
  progress?: number
  accent?: boolean
  onClick: () => void
}) {
  return <button onClick={onClick} className="card h-full w-full min-h-[7rem] p-3.5 text-left transition-colors hover:bg-[#FAFAFA] sm:p-4">
    <div className={`flex items-center gap-2 ${accent ? 'text-logo' : 'text-[#52525B]'}`}><Icon size={17} strokeWidth={1.8} className="shrink-0" /></div>
    <div className="mt-3 text-[13px] font-normal text-muted">{label}</div>
    <div className="mt-1 break-words text-[clamp(1.15rem,5.2vw,1.5rem)] font-semibold leading-tight tracking-[-0.02em] tabular-nums">{value}</div>
    {progress !== undefined && <div className="mt-3 h-1 overflow-hidden rounded-full bg-warm"><div className="h-full rounded-full bg-logo" style={{ width: `${progress}%` }} /></div>}
  </button>
}
