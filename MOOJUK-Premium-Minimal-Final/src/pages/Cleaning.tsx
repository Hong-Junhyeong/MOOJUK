import { Edit3, Save, X } from 'lucide-react'
import { useState } from 'react'
import { Dialog, PageHeader } from '../components'
import { useStore } from '../store'

export default function CleaningPage() {
  const store = useStore()
  const manage = store.canManage('cleaning')
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')

  const openEditor = () => {
    setTitle(store.data.cleaningAnnouncementTitle)
    setBody(store.data.cleaningAnnouncementBody)
    setEditing(true)
  }

  return <div>
    <PageHeader title="Cleaning" />
    <section>
      <div className="mb-3 flex items-center justify-between"><h2 className="section-title">Announcement</h2>{manage && <button className="btn-secondary !px-3" onClick={openEditor}><Edit3 size={16} />Edit</button>}</div>
      <article className="card p-5 sm:p-6">
        {store.data.cleaningAnnouncementTitle ? <h3 className="text-xl font-semibold leading-snug tracking-[-0.02em] text-ink">{store.data.cleaningAnnouncementTitle}</h3> : null}
        {store.data.cleaningAnnouncementBody ? <div className={`${store.data.cleaningAnnouncementTitle ? 'mt-5' : ''} space-y-2 text-[15px] leading-7 text-[#52525B] sm:text-base`}><FormattedBody value={store.data.cleaningAnnouncementBody} /></div> : <p className="text-sm text-muted">No announcement</p>}
        {store.data.cleaningAnnouncementUpdatedAt && <p className="mt-6 border-t border-slate-100 pt-3 text-xs text-slate-500">Updated {new Date(store.data.cleaningAnnouncementUpdatedAt).toLocaleDateString('en-US', { timeZone: 'Asia/Seoul', month: 'short', day: 'numeric', year: 'numeric' })}</p>}
      </article>
    </section>

    <Dialog open={editing} title="Edit cleaning announcement" onClose={() => setEditing(false)}>
      <form className="space-y-4" onSubmit={async (event) => {
        event.preventDefault()
        try { await store.saveCleaningAnnouncement(title, body); setEditing(false) } catch { /* global error */ }
      }}>
        <label><span className="label">Announcement title</span><input className="field" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Enter a title" /></label>
        <label><span className="label">Announcement body</span><textarea className="field min-h-72 py-3 leading-relaxed" value={body} onChange={(event) => setBody(event.target.value)} placeholder={'Write freely…\n\n**Heading**\n- Assignment or rule\n- Another item'} /></label>
        <div className="grid grid-cols-2 gap-2"><button type="button" className="btn-secondary" onClick={() => setEditing(false)}><X size={16} />Cancel</button><button className="btn-primary"><Save size={16} />Save</button></div>
      </form>
    </Dialog>
  </div>
}

function FormattedBody({ value }: { value: string }) {
  return <>{value.split('\n').map((line, index) => {
    const trimmed = line.trim()
    if (!trimmed) return <div key={index} className="h-2" />
    if (trimmed.startsWith('# ')) return <h4 key={index} className="pt-3 text-lg font-semibold text-ink"><InlineBold value={trimmed.slice(2)} /></h4>
    if (/^\*\*.+\*\*$/.test(trimmed)) return <h4 key={index} className="pt-3 text-lg font-semibold text-ink">{trimmed.slice(2, -2)}</h4>
    if (trimmed.startsWith('- ')) return <div key={index} className="flex gap-2 pl-1"><span aria-hidden="true">•</span><p className="min-w-0 break-words"><InlineBold value={trimmed.slice(2)} /></p></div>
    return <p key={index} className="break-words"><InlineBold value={line} /></p>
  })}</>
}

function InlineBold({ value }: { value: string }) {
  return <>{value.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((part, index) => part.startsWith('**') && part.endsWith('**') ? <strong key={index}>{part.slice(2, -2)}</strong> : <span key={index}>{part}</span>)}</>
}
