import { Pencil } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Dialog, PageHeader } from '../components'
import { seoulDate } from '../lib/date'
import { useStore } from '../store'

const locations = ['Dormitory', 'Library', 'University', 'Gym', 'Café', 'Outside', 'Other']
const activities = ['Studying', 'Attending class', 'Working out', 'Resting', 'Eating', 'Other']
const updatedLabel = (updated: string | null, now: number) => {
  if (!updated || seoulDate(new Date(updated)) !== seoulDate(new Date(now))) return ''
  const minutes = Math.max(0, Math.floor((now - new Date(updated).getTime()) / 60000))
  return minutes < 1 ? 'Updated just now' : minutes < 60 ? `Updated ${minutes} min ago` : `Updated ${Math.floor(minutes / 60)} hr ago`
}
export default function WhereaboutsPage() {
  const store = useStore(), [editing, setEditing] = useState(false), [location, setLocation] = useState(''), [activity, setActivity] = useState(''), [busy, setBusy] = useState(false), [message, setMessage] = useState('')
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 60000); return () => window.clearInterval(timer) }, [])
  const self = store.data.whereabouts.find((entry) => entry.profile_id === store.profile.id)
  const shared = self && updatedLabel(self.updated_at, now)
  const open = () => { setLocation(shared ? self?.location ?? '' : ''); setActivity(shared ? self?.activity ?? '' : ''); setMessage(''); setEditing(true) }
  const save = async (event: FormEvent) => {
    event.preventDefault(); if (busy) return; setBusy(true)
    try { await store.setMyWhereabouts(location.trim(), activity.trim()); setEditing(false) } catch (problem) { setMessage(problem instanceof Error ? problem.message : 'Unable to update status.') } finally { setBusy(false) }
  }
  const clear = async () => { if (busy) return; setBusy(true); try { await store.clearMyWhereabouts(); setEditing(false) } catch (problem) { setMessage(problem instanceof Error ? problem.message : 'Unable to clear status.') } finally { setBusy(false) } }
  return <div><PageHeader title="Whereabouts" />
    <section><div className="mb-3 flex items-center justify-between"><h2 className="section-title">My Status</h2><button className="btn-secondary !px-3" onClick={open}><Pencil size={16} />Edit</button></div><div className="card p-4 sm:p-5">{shared ? <><div className="text-xl font-semibold">{self?.location}</div><p className="mt-1 text-[15px]">{self?.activity}</p><p className="mt-3 text-[13px] text-muted">{shared}</p></> : <p className="text-sm text-muted">Not shared</p>}</div></section>
    <section className="mt-7"><h2 className="section-title mb-3">Members</h2><div className="card divide-y divide-[#EEEEF0]">{store.data.whereabouts.map((entry) => { const label = updatedLabel(entry.updated_at, now); return <div key={entry.profile_id} className="px-4 py-3.5"><p className="break-words text-[15px] font-medium">{entry.display_name}</p>{label ? <><p className="mt-1 break-words text-sm">{entry.location} · {entry.activity}</p><p className="mt-1 text-[13px] text-muted">{label}</p></> : <p className="mt-1 text-[13px] text-muted">Not shared</p>}</div> })}</div></section>
    <Dialog open={editing} title="Edit My Status" onClose={() => { if (!busy) setEditing(false) }}><form onSubmit={(event) => void save(event)} className="space-y-4"><label><span className="label">Location</span><input className="field" required maxLength={120} value={location} onChange={(event) => setLocation(event.target.value)} /></label><div className="flex flex-wrap gap-1.5">{locations.map((item) => <button type="button" className="btn-secondary !min-h-9 !px-2 !text-xs" key={item} onClick={() => setLocation(item)}>{item}</button>)}</div><label><span className="label">Activity</span><input className="field" required maxLength={120} value={activity} onChange={(event) => setActivity(event.target.value)} /></label><div className="flex flex-wrap gap-1.5">{activities.map((item) => <button type="button" className="btn-secondary !min-h-9 !px-2 !text-xs" key={item} onClick={() => setActivity(item)}>{item}</button>)}</div>{message && <p className="text-sm text-error">{message}</p>}<div className="flex gap-2"><button type="button" className="btn-secondary flex-1" onClick={() => setEditing(false)}>Cancel</button><button className="btn-primary flex-1" disabled={busy}>Update</button></div>{shared && <button type="button" className="min-h-11 w-full text-sm text-error" disabled={busy} onClick={() => void clear()}>Clear Status</button>}</form></Dialog>
  </div>
}
