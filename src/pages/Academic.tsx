import { BookOpen, Clock3, Headphones, MoreVertical, Plus, Printer, TextQuote } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Dialog, PageHeader } from '../components'
import { useStore } from '../store'
import type { AcademicAssignment, SubscriptionParticipant } from '../types'

const icons = { economist: BookOpen, printing: Printer, npr: Headphones, kor: TextQuote }
export default function AcademicPage() {
  const store = useStore(), { data } = store, manager = store.canManage('academic')
  const [manage, setManage] = useState(false), [person, setPerson] = useState<SubscriptionParticipant | 'new' | null>(null), [personName, setPersonName] = useState(''), [linkAccount, setLinkAccount] = useState(''), [personError, setPersonError] = useState('')
  const [editing, setEditing] = useState<AcademicAssignment | null>(null), [menu, setMenu] = useState<string | null>(null), [error, setError] = useState('')
  const [kind, setKind] = useState<AcademicAssignment['kind']>('npr'), [title, setTitle] = useState(''), [instructions, setInstructions] = useState(''), [deadline, setDeadline] = useState('')
  const ownMember = data.members.find((member) => member.profile_id === store.profile.id && member.active)
  const activeMembers = data.members.filter((member) => member.active)
  const count = data.subscriptions.filter((entry) => entry.subscribed).length
  const openAssignment = (item?: AcademicAssignment) => { setEditing(item ?? { id: `new-${crypto.randomUUID()}`, kind: 'npr', title: '', instructions: '', deadline: '', active: true }); setKind(item?.kind ?? 'npr'); setTitle(item?.title ?? ''); setInstructions(item?.instructions ?? ''); setDeadline(item?.deadline ?? ''); setMenu(null) }
  const perform = async (action: 'add' | 'rename' | 'delete' | 'toggle' | 'link', row?: SubscriptionParticipant, name?: string, subscribed?: boolean, profileId?: string) => {
    try { await store.manageSubscription(action, row?.id, profileId ?? row?.profile_id, name, subscribed); setPersonError(''); setError('') }
    catch (problem) { const message = problem instanceof Error ? problem.message : 'Unable to update subscription.'; setPersonError(message); setError(message); throw problem }
  }
  const [resetting, setResetting] = useState(false)

const resetAll = async () => {
  if (!manager || resetting) return
  if (!window.confirm('Reset all received statuses?')) return

  setResetting(true)
  try {
    for (const row of data.subscriptions.filter(r => r.subscribed)) {
      await perform('toggle', row, undefined, false)
    }
  } catch {
    setError('Reset incomplete. Please try again.')
  } finally {
    setResetting(false)
  }
}
  const savePerson = async (event: FormEvent) => { event.preventDefault(); try { await perform(person === 'new' ? 'add' : 'rename', person === 'new' ? undefined : person ?? undefined, personName, person === 'new' ? false : person?.subscribed); setPerson(null) } catch { /* keep dialog open */ } }
  const saveAssignment = async (event: FormEvent) => { event.preventDefault(); if (!editing) return; try { await store.saveAcademic({ ...editing, kind, title: title.trim(), instructions, deadline: deadline || null }); setEditing(null); setError('') } catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to save assignment.') } }
  const changeActive = async (item: AcademicAssignment, active: boolean) => {
    if (!active && !window.confirm(`Delete ${item.title}? Its completion records will be preserved.`)) return
    try { await store.setAcademicActive(item.id, active); setMenu(null); setError('') } catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to update assignment.') }
  }
  return <div><PageHeader title="Economist / NPR" />
    {error && <p role="alert" className="mb-4 text-sm text-error">{error}</p>}
    <section><div className="mb-3 flex items-center justify-between gap-3"><h2 className="section-title">The Economist Subscription</h2>{manager && <button className="min-h-11 text-[13px] font-medium text-muted" onClick={() => setManage(!manage)}>{manage ? 'Done' : 'Manage'}</button>}</div>
      <div className="card p-4"><div className="text-2xl font-semibold tabular-nums">{count} / {data.subscriptions.length}</div><p className="mt-1 text-[13px] text-muted">Subscribed</p><div className="mt-3 h-1.5 overflow-hidden rounded-full bg-warm"><div className="h-full bg-logo" style={{ width: `${data.subscriptions.length ? count / data.subscriptions.length * 100 : 0}%` }} /></div></div>
      <h3 className="mb-2 mt-5 text-sm font-medium">Subscription Status</h3><div className="card divide-y divide-[#EEEEF0]">{data.subscriptions.slice().sort((a, b) => a.name.localeCompare(b.name)).map((row) => <div key={row.profile_id ?? row.id} className="flex min-h-14 items-center gap-2 px-3.5 py-2.5"><div className="min-w-0 flex-1"><p className="break-words text-[15px] font-medium">{row.name}</p>{row.manual && <p className="text-[12px] text-muted">Manually added</p>}</div>{manage && manager ? <div className="flex shrink-0 items-center gap-1"><label className="flex min-h-11 items-center gap-1 text-xs"><input aria-label={`Subscribed: ${row.name}`} type="checkbox" checked={row.subscribed} onChange={(e) => void perform('toggle', row, undefined, e.target.checked).catch(() => {})} /><span className="hidden min-[380px]:inline">Received</span></label>{row.manual && <button className="min-h-11 px-2 text-xs text-muted" onClick={() => { setPerson(row); setPersonName(row.name); setLinkAccount(''); setPersonError('') }}>Edit</button>}</div> : <span className={`shrink-0 text-[13px] ${row.subscribed ? 'text-success' : 'text-muted'}`}>{row.subscribed ? 'Received' : 'Not Received'}</span>}</div>)}</div>
      {manage && manager && <button className="btn-secondary mt-3" onClick={() => { setPerson('new'); setPersonName(''); setPersonError('') }}><Plus size={16} />Add Person</button>}
      {manage && manager && (
  <button
    className="btn-secondary mt-3 ml-2 text-error"
    disabled={resetting || count === 0}
    onClick={() => void resetAll()}
  >
    {resetting ? 'Resetting...' : 'Reset All'}
  </button>
)}
    </section>
    <section className="mt-8"><div className="mb-3 flex items-center justify-between gap-2"><h2 className="section-title">Assignments</h2>{manager && <button className="btn-primary !px-3" onClick={() => openAssignment()}><Plus size={16} />Assignment</button>}</div>
      <div className="grid gap-3 sm:grid-cols-2">{data.academicAssignments.filter((item) => item.active).map((item) => {
        const Icon = icons[item.kind], completedIds = new Set(data.academicCompletions.filter((record) => record.assignment_id === item.id && record.completed).map((record) => record.member_id))
        const done = activeMembers.filter((member) => completedIds.has(member.id)).length, ownDone = ownMember ? completedIds.has(ownMember.id) : false
        return <article key={item.id} className="card p-4"><div className="flex items-start gap-3"><Icon size={19} className="mt-1 shrink-0 text-[#52525B]" /><div className="min-w-0 flex-1"><p className="text-[13px] text-muted">{item.kind}</p><h3 className="mt-1 break-words text-base font-semibold">{item.title}</h3></div>{manager && <div className="relative shrink-0"><button className="grid h-11 w-8 place-items-center text-muted" aria-label={`Manage ${item.title}`} onClick={() => setMenu(menu === item.id ? null : item.id)}><MoreVertical size={17} /></button>{menu === item.id && <div className="absolute right-0 top-10 z-20 w-32 rounded-lg border border-[#E5E7EB] bg-white p-1 shadow-md"><button className="min-h-11 w-full px-2 text-left text-sm" onClick={() => openAssignment(item)}>Edit</button><button className="min-h-11 w-full px-2 text-left text-sm text-error" onClick={() => void changeActive(item, false)}>Delete</button></div>}</div>}</div>
          {item.instructions && <p className="mt-3 whitespace-pre-wrap break-words text-[15px] leading-6 text-[#52525B]">{item.instructions}</p>}{item.kind === 'npr' && <div className="mt-3 flex items-center gap-2 border-t border-[#EEEEF0] pt-3 text-sm"><Clock3 size={16} />Deadline: Before 21:00</div>}
          <p className="mt-3 text-[13px] text-muted">{done} / {activeMembers.length} members complete</p><div className="mt-2 h-1 overflow-hidden rounded-full bg-[#EEEEF0]"><div className="h-full bg-[#27876E]" style={{ width: `${activeMembers.length ? done / activeMembers.length * 100 : 0}%` }} /></div>
          {!manager && ownMember && <label className="mt-3 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={ownDone} onChange={(e) => void store.toggleAcademicCompletion(item.id, ownMember.id, e.target.checked)} />My homework is complete</label>}
          {manager && <div className="mt-3 grid grid-cols-2 gap-2">{activeMembers.map((member) => <label key={member.id} className="flex min-h-11 items-center gap-2 break-words text-xs"><input type="checkbox" checked={completedIds.has(member.id)} onChange={(e) => void store.toggleAcademicCompletion(item.id, member.id, e.target.checked)} />{member.name}</label>)}</div>}
        </article>
      })}</div>
      {data.academicAssignments.some((item) => !item.active) && <details className="mt-4"><summary className="min-h-11 cursor-pointer text-sm text-muted">Archived Assignments ({data.academicAssignments.filter((item) => !item.active).length})</summary><div className="card divide-y divide-[#EEEEF0]">{data.academicAssignments.filter((item) => !item.active).map((item) => <div className="flex min-h-14 items-center gap-2 px-4 py-2" key={item.id}><span className="min-w-0 flex-1 break-words text-sm">{item.title}</span>{manager && <button className="btn-secondary !min-h-10 !px-3" onClick={() => void changeActive(item, true)}>Restore</button>}</div>)}</div></details>}
    </section>
    <Dialog open={person !== null} title={person === 'new' ? 'Add Person' : 'Manage Person'} onClose={() => setPerson(null)}><form onSubmit={(e) => void savePerson(e)} className="space-y-4"><label><span className="label">Name</span><input className="field" required maxLength={120} value={personName} onChange={(e) => setPersonName(e.target.value)} /></label>{personError && <p className="text-sm text-error">{personError}</p>}<div className="flex gap-2"><button type="button" className="btn-secondary flex-1" onClick={() => setPerson(null)}>Cancel</button><button className="btn-primary flex-1">Save</button></div></form>{person && person !== 'new' && <div className="mt-4 space-y-3 border-t border-[#EEEEF0] pt-4"><label><span className="label">Link to approved account</span><select className="field" value={linkAccount} onChange={(e) => setLinkAccount(e.target.value)}><option value="">Select account</option>{data.subscriptions.filter((entry) => !entry.manual).map((entry) => <option value={entry.profile_id ?? ''} key={entry.profile_id}>{entry.name}</option>)}</select></label><button className="btn-secondary w-full" disabled={!linkAccount} onClick={() => void perform('link', person, undefined, undefined, linkAccount).then(() => setPerson(null)).catch(() => {})}>Link Account</button><button className="min-h-11 w-full text-sm text-error" onClick={() => { if (window.confirm(`Delete ${person.name} from subscriptions?`)) void perform('delete', person).then(() => setPerson(null)).catch(() => {}) }}>Delete Person</button></div>}</Dialog>
    <Dialog open={editing !== null} title="Assignment" onClose={() => setEditing(null)}><form onSubmit={(e) => void saveAssignment(e)} className="space-y-4"><label><span className="label">Type</span><select className="field" value={kind} onChange={(e) => setKind(e.target.value as AcademicAssignment['kind'])}><option value="economist">The Economist</option><option value="printing">Printing request</option><option value="npr">NPR Listening</option><option value="kor">Memorizing KOR</option></select></label><label><span className="label">Title</span><input className="field" required value={title} onChange={(e) => setTitle(e.target.value)} /></label><label><span className="label">Instructions</span><textarea className="field min-h-28 py-3" value={instructions} onChange={(e) => setInstructions(e.target.value)} /></label><label><span className="label">Deadline (optional)</span><input className="field" type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></label><div className="flex gap-2"><button className="btn-secondary flex-1" type="button" onClick={() => setEditing(null)}>Cancel</button><button className="btn-primary flex-1">Save</button></div></form></Dialog>
  </div>
}
