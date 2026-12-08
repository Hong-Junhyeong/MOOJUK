import { KeyRound, LogOut, ShieldCheck, SlidersHorizontal, UserCog } from 'lucide-react'
import { useEffect, useState } from 'react'
import { PageHeader } from '../components'
import { demoMode, supabase } from '../lib/supabase'
import { useStore } from '../store'
import type { Department, Profile } from '../types'

const departments: Department[] = ['attendance', 'finance', 'cleaning', 'academic', 'podium', 'notice']
export default function SettingsPage({ onSignOut }: { onSignOut: () => Promise<void> }) {
  const { profile } = useStore(); const [profiles, setProfiles] = useState<Profile[]>(demoMode ? [profile, { id: 'demo-member', display_name: 'Demo Member', role: 'member', permissions: [] }] : []); const [message, setMessage] = useState('')
  useEffect(() => { if (!supabase || profile.role !== 'administrator') return; void (async () => { const { data: rows } = await supabase.from('profiles').select('id, display_name, role, department_permissions(department)'); setProfiles((rows ?? []).map((p: any) => ({ id: p.id, display_name: p.display_name, role: p.role, permissions: p.department_permissions?.map((x: any) => x.department) ?? [] }))) })() }, [profile])
  const changePermission = async (target: Profile, dep: Department, checked: boolean) => {
    if (demoMode || !supabase) { setProfiles((all) => all.map((p) => p.id === target.id ? { ...p, permissions: checked ? [...p.permissions, dep] : p.permissions.filter((x) => x !== dep) } : p)); return }
    const result = checked ? await supabase.from('department_permissions').insert({ profile_id: target.id, department: dep }) : await supabase.from('department_permissions').delete().eq('profile_id', target.id).eq('department', dep)
    setMessage(result.error ? result.error.message : 'Permissions updated.'); if (!result.error) setProfiles((all) => all.map((p) => p.id === target.id ? { ...p, permissions: checked ? [...p.permissions, dep] : p.permissions.filter((x) => x !== dep) } : p))
  }
  return <div><PageHeader title="Settings" />
    {message && <div className="mb-4 rounded-lg bg-slate-100 p-3 text-sm font-semibold">{message}</div>}
    <section className="card p-5"><div className="flex items-center gap-3"><UserCog size={21} strokeWidth={1.7} className="text-[#52525B]" /><div className="min-w-0 flex-1"><h2 className="font-medium">{profile.display_name}</h2><p className="text-sm capitalize text-muted">{profile.role}</p></div><ShieldCheck className="text-success" size={21} /></div><button className="btn-secondary mt-5 w-full" onClick={() => void onSignOut()}><LogOut size={17} />Sign out</button></section>
    {profile.role === 'administrator' && <section className="mt-8"><div className="mb-4"><h2 className="section-title">Department access</h2><p className="mt-1 text-sm text-black/45">Delegate management without showing leader names on the dashboard.</p></div><div className="space-y-3">{profiles.filter((p) => p.role === 'member').map((p) => <article className="card p-4" key={p.id}><h3 className="font-bold">{p.display_name}</h3><div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{departments.map((d) => <label key={d} className={`flex min-h-11 items-center gap-2 rounded-2xl px-3 text-xs font-semibold capitalize ${p.permissions.includes(d) ? 'bg-ink text-white' : 'bg-canvas'}`}><input type="checkbox" checked={p.permissions.includes(d)} onChange={(e) => void changePermission(p, d, e.target.checked)} />{d}</label>)}</div></article>)}</div></section>}
    <section className="mt-8 card p-5"><div className="flex items-center gap-3"><SlidersHorizontal size={20} /><h2 className="font-bold">Data rules</h2></div><ul className="mt-4 space-y-2 text-sm leading-relaxed text-slate-600"><li>• Only confirmed ledger entries affect balances.</li><li>• Unchecked attendance is never treated as absence.</li><li>• Fine resets do not erase attendance or unpaid debt.</li></ul></section>
    <section className="mt-3 card p-5"><div className="flex items-center gap-3"><KeyRound size={20} /><h2 className="font-bold">Account provisioning</h2></div><p className="mt-3 text-sm leading-relaxed text-black/55">Public sign-up should remain disabled in Supabase. An administrator creates or invites approved accounts, then links each account to a dormitory member when appropriate.</p></section>
  </div>
}
