import { ChevronLeft, ChevronRight, Edit3, MoreVertical, Plus, RotateCcw, Trash2, UserMinus, UserPlus, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { ConfirmButton, Dialog, PageHeader } from '../components'
import { addDays, formatLongDate, seoulDate, won } from '../lib/date'
import { deriveFineSummaries } from '../lib/domain'
import { useStore } from '../store'
import type { AttendanceStatus, Member } from '../types'

const statuses: { value: AttendanceStatus; label: string; active: string }[] = [
  { value: 'present', label: 'Present', active: 'bg-[#EAF5F1] text-success border-[#B9DDD2]' },
  { value: 'absent', label: 'Absent', active: 'bg-[#FBEDED] text-error border-[#E9BDBD]' },
  { value: 'personal_leave', label: 'Leave', active: 'bg-[#F1F1F2] text-[#52525B] border-[#D4D4D8]' },
]

export default function MembersPage() {
  const store = useStore(); const { data } = store; const manage = store.canManage('attendance')
  const [date, setDate] = useState(seoulDate()); const [memberDialog, setMemberDialog] = useState<Member | null | 'new'>(null)
  const [manageMembersOpen, setManageMembersOpen] = useState(false); const [attendanceManage, setAttendanceManage] = useState(false)
  const active = data.members.filter((m) => m.active)
  const summaries = useMemo(() => deriveFineSummaries(data), [data])
  const completed = active.filter((m) => data.attendance.some((a) => a.member_id === m.id && a.attendance_date === date)).length
  const totalFines = summaries.filter((f) => active.some((m) => m.id === f.member_id)).reduce((s, f) => s + f.accumulated_fine, 0)
  const selectedMember = memberDialog === 'new' || memberDialog === null ? null : memberDialog
  const [name, setName] = useState(''); const [room, setRoom] = useState('')
  const openMember = (m?: Member) => { setName(m?.name ?? ''); setRoom(m?.room ?? ''); setManageMembersOpen(false); setMemberDialog(m ?? 'new') }
  const fineByMember = useMemo(() => Object.fromEntries(summaries.map((f) => [f.member_id, f])), [summaries])
  return <div>
    <PageHeader title="Members" action={manage && <button className="btn-secondary !px-3" onClick={() => setManageMembersOpen(true)}><UserPlus size={17} /><span className="hidden min-[390px]:inline">Manage Members</span><span className="min-[390px]:hidden">Manage</span></button>} />
    <section className="mb-9">
      <div className="mb-4 flex items-end justify-between gap-3"><div><h2 className="section-title">Accumulated Fines</h2><p className="mt-1 text-2xl font-bold tabular-nums">{won(totalFines)}</p></div>{manage && <ConfirmButton className="btn-secondary !px-3" message="Reset every member's current accumulated-fine display? Unpaid obligations, payments and balances will remain unchanged." onConfirm={() => store.resetFines()}><RotateCcw size={16} />Reset All</ConfirmButton>}</div>
      <div className="grid grid-cols-2 gap-2 min-[390px]:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">{active.map((m) => <div key={m.id} className="min-w-0 rounded-xl border border-[#E5E7EB] bg-white p-3"><div className="break-words text-[15px] font-medium">{m.name}</div><div className="mt-1 break-words text-sm font-medium tabular-nums text-[#52525B]">{won(fineByMember[m.id]?.accumulated_fine ?? 0)}</div>{manage && <ConfirmButton className="mt-2 min-h-9 text-[13px] font-medium text-muted" message={`Reset ${m.name}'s current accumulated-fine display? Unpaid obligations, payments and balance will remain unchanged.`} onConfirm={() => store.resetFines(m.id)}><RotateCcw size={13} />Reset</ConfirmButton>}</div>)}</div>
    </section>
    <section>
      <div className="mb-3 flex items-center justify-between gap-3"><h2 className="section-title">Daily Attendance</h2>{manage && <button className="grid h-11 w-11 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600" aria-label="Attendance management" onClick={() => setAttendanceManage((value) => !value)}><MoreVertical size={18} /></button>}</div>
      {manage && attendanceManage && <div className="mb-3 flex justify-end"><ConfirmButton className="btn-secondary !px-3 text-red-600" message="Clear every attendance record for this date? Paid fines will require an explicit refund or payment correction." onConfirm={() => store.clearAttendanceDate(date)}><Trash2 size={16} />Clear Date</ConfirmButton></div>}
      <div className="mb-3 grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center rounded-xl border border-[#E5E7EB] bg-white p-1"><button className="grid h-11 w-11 place-items-center rounded-lg text-[#52525B] hover:bg-[#F7F8FA]" onClick={() => setDate(addDays(date, -1))} aria-label="Previous date"><ChevronLeft size={19} strokeWidth={1.8} /></button><input className="h-11 min-w-0 bg-transparent px-0 text-center text-sm font-medium" type="date" value={date} onChange={(e) => setDate(e.target.value)} /><button className="grid h-11 w-11 place-items-center rounded-lg text-[#52525B] hover:bg-[#F7F8FA]" onClick={() => setDate(addDays(date, 1))} aria-label="Next date"><ChevronRight size={19} strokeWidth={1.8} /></button></div>
      <div className="mb-4"><div className="flex items-center justify-between gap-3 text-sm"><div><span className="font-medium">{completed} / {active.length} Checked</span><span className="ml-2 hidden text-muted sm:inline">{formatLongDate(date)}</span></div>{manage && <button className="btn-secondary !px-3" onClick={() => store.setAllPresent(date)}>All Present</button>}</div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-warm"><div className="h-full bg-logo" style={{ width: `${active.length ? completed / active.length * 100 : 0}%` }} /></div></div>
      <div className="card divide-y divide-[#EEEEF0]">{active.map((m) => { const record = data.attendance.find((a) => a.member_id === m.id && a.attendance_date === date); return <article key={m.id} className="p-2.5 sm:grid sm:grid-cols-[minmax(8rem,1fr)_minmax(16rem,1.6fr)] sm:items-center sm:gap-3 sm:p-3"><div className="mb-2 flex min-h-10 items-center gap-2 sm:mb-0"><div className="min-w-0 flex-1"><span className="block break-words text-[15px] font-medium">{m.name}</span>{m.room && <span className="text-[13px] text-muted">Room {m.room}</span>}</div>{manage && attendanceManage && record && <ConfirmButton className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-[#E5E7EB] bg-white text-error" message="Clear this attendance record? If its fine was paid, use the explicit refund or payment-correction workflow in Finance." onConfirm={() => store.clearAttendance(m.id, date)}><X size={16} /></ConfirmButton>}</div><div className="grid grid-cols-3 gap-1.5">{statuses.map((s) => <button key={s.value} disabled={!manage} onClick={() => store.setAttendance(m.id, date, s.value)} className={`min-h-11 rounded-lg border px-1 text-xs font-medium sm:px-2 sm:text-[13px] ${record?.status === s.value ? s.active : 'border-[#E5E7EB] bg-white text-muted'}`}>{s.label}</button>)}</div></article> })}</div>
    </section>
    <Dialog open={manageMembersOpen} title="Manage members" onClose={() => setManageMembersOpen(false)}><button className="btn-primary mb-4 w-full" onClick={() => openMember()}><Plus size={17} />Add Member</button><div className="max-h-[55vh] divide-y divide-slate-200 overflow-y-auto rounded-xl border border-slate-200">{data.members.map((m) => <div key={m.id} className="flex min-h-14 items-center gap-2 p-2.5"><div className="min-w-0 flex-1"><strong className="block break-words text-sm">{m.name}</strong><span className="text-xs text-slate-500">{m.active ? 'Active' : 'Inactive'}</span></div>{m.active ? <button className="btn-secondary !min-h-10 !px-3" onClick={() => openMember(m)}><Edit3 size={15} />Edit</button> : <button className="btn-secondary !min-h-10 !px-3" onClick={() => store.setMemberActive(m.id, true)}><UserPlus size={15} />Restore</button>}</div>)}</div></Dialog>
    <Dialog open={memberDialog !== null} title={selectedMember ? 'Edit member' : 'Add member'} onClose={() => setMemberDialog(null)}>
      <form onSubmit={(e) => { e.preventDefault(); void store.saveMember({ id: selectedMember?.id, name: name.trim(), room: room.trim() || null }); setMemberDialog(null) }} className="space-y-4"><label><span className="label">Member name</span><input className="field" required value={name} onChange={(e) => setName(e.target.value)} /></label><label><span className="label">Room (optional)</span><input className="field" value={room} onChange={(e) => setRoom(e.target.value)} /></label><div className="flex gap-2 pt-2"><button type="button" className="btn-secondary flex-1" onClick={() => setMemberDialog(null)}>Cancel</button><button className="btn-primary flex-1">Save</button></div>{selectedMember && <ConfirmButton className="btn-danger w-full" onConfirm={async () => { await store.setMemberActive(selectedMember.id, false); setMemberDialog(null) }}><UserMinus size={17} />Deactivate member</ConfirmButton>}</form>
    </Dialog>
  </div>
}
