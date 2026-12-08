import { KeyRound, Link2, LogOut, ShieldCheck, SlidersHorizontal, UserCog } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ConfirmButton, PageHeader } from '../components'
import { demoMode, supabase } from '../lib/supabase'
import { useStore } from '../store'
import type { AccountStatus, Department, Profile, Role } from '../types'

const departments: Department[] = ['attendance', 'finance', 'cleaning', 'academic', 'podium', 'notice']

interface ManagedAccount {
  id: string
  display_name: string
  email: string
  role: Role
  account_status: AccountStatus
  created_at: string
  permissions: Department[]
  member_id: string | null
  member_name: string | null
}

export default function SettingsPage({ onSignOut }: { onSignOut: () => Promise<void> }) {
  const { profile, data } = useStore()
  const [accounts, setAccounts] = useState<ManagedAccount[]>(demoMode ? [{ ...profile, email: 'demo@moojuk.local', created_at: new Date().toISOString(), member_id: null, member_name: null }] : [])
  const [message, setMessage] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  const loadAccounts = async () => {
    if (!supabase || profile.role !== 'administrator') return
    const { data: rows, error } = await supabase.rpc('list_account_management')
    if (error) setMessage(error.message)
    else setAccounts((rows ?? []) as ManagedAccount[])
  }

  useEffect(() => { void loadAccounts() }, [profile.role])

  const changeStatus = async (target: ManagedAccount, status: AccountStatus) => {
    setBusyId(target.id); setMessage('')
    if (demoMode || !supabase) setAccounts((all) => all.map((account) => account.id === target.id ? { ...account, account_status: status } : account))
    else {
      const { error } = await supabase.rpc('manage_account_status', { p_profile_id: target.id, p_status: status })
      setMessage(error ? error.message : 'Account status updated.')
      if (!error) await loadAccounts()
    }
    setBusyId(null)
  }

  const changePermission = async (target: ManagedAccount, department: Department, checked: boolean) => {
    const next = checked ? [...new Set([...target.permissions, department])] : target.permissions.filter((item) => item !== department)
    setBusyId(target.id); setMessage('')
    if (demoMode || !supabase) setAccounts((all) => all.map((account) => account.id === target.id ? { ...account, permissions: next } : account))
    else {
      const { error } = await supabase.rpc('set_account_permissions', { p_profile_id: target.id, p_departments: next })
      setMessage(error ? error.message : 'Department permissions updated.')
      if (!error) await loadAccounts()
    }
    setBusyId(null)
  }

  const linkMember = async (target: ManagedAccount, memberId: string) => {
    setBusyId(target.id); setMessage('')
    if (demoMode || !supabase) {
      const member = data.members.find((item) => item.id === memberId)
      setAccounts((all) => all.map((account) => account.id === target.id ? { ...account, member_id: member?.id ?? null, member_name: member?.name ?? null } : account))
    } else {
      const { error } = await supabase.rpc('link_account_member', { p_profile_id: target.id, p_member_id: memberId || null })
      setMessage(error ? error.message : 'Member link updated.')
      if (!error) await loadAccounts()
    }
    setBusyId(null)
  }

  const pending = accounts.filter((account) => account.account_status === 'pending')
  const approved = accounts.filter((account) => account.account_status === 'approved')
  const inactive = accounts.filter((account) => account.account_status === 'rejected' || account.account_status === 'revoked')

  return <div><PageHeader title="Settings" />
    {message && <div className="mb-4 rounded-lg bg-[#F1F1F2] p-3 text-sm font-medium text-[#52525B]">{message}</div>}
    <section className="card p-5"><div className="flex items-center gap-3"><UserCog size={21} strokeWidth={1.7} className="text-[#52525B]" /><div className="min-w-0 flex-1"><h2 className="font-medium">{profile.display_name}</h2><p className="text-sm capitalize text-muted">{profile.role}</p></div><ShieldCheck className="text-success" size={21} /></div><button className="btn-secondary mt-5 w-full" onClick={() => void onSignOut()}><LogOut size={17} />Sign out</button></section>

    {profile.role === 'administrator' && <section className="mt-8">
      <div className="mb-4"><h2 className="section-title">Account Management</h2><p className="mt-1 text-[13px] text-muted">Approve accounts, delegate access, and link existing members.</p></div>
      <AccountGroup title="Pending Requests" empty="No pending requests" accounts={pending}>{(account) => <div className="grid grid-cols-2 gap-2"><button className="btn-primary" disabled={busyId === account.id} onClick={() => void changeStatus(account, 'approved')}>Approve</button><ConfirmButton className="btn-secondary text-error" message={`Reject ${account.display_name}'s registration request?`} onConfirm={() => changeStatus(account, 'rejected')}>Reject</ConfirmButton></div>}</AccountGroup>
      <AccountGroup title="Approved Users" empty="No approved users" accounts={approved}>{(account) => <div className="space-y-4">
        {account.role === 'member' && <><div><span className="label">Department permissions</span><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{departments.map((department) => <label key={department} className={`flex min-h-11 items-center gap-2 rounded-lg border px-3 text-xs font-medium capitalize ${account.permissions.includes(department) ? 'border-ink bg-ink text-white' : 'border-[#E5E7EB] bg-white text-[#52525B]'}`}><input type="checkbox" checked={account.permissions.includes(department)} disabled={busyId === account.id} onChange={(event) => void changePermission(account, department, event.target.checked)} />{department}</label>)}</div></div><label><span className="label">Linked dormitory member</span><select className="field" value={account.member_id ?? ''} disabled={busyId === account.id} onChange={(event) => void linkMember(account, event.target.value)}><option value="">Not linked</option>{data.members.filter((member) => !member.profile_id || member.profile_id === account.id).map((member) => <option key={member.id} value={member.id}>{member.name}{member.active ? '' : ' (inactive)'}</option>)}</select></label></>}
        {account.id !== profile.id && <ConfirmButton className="btn-secondary w-full text-error" message={`Revoke ${account.display_name}'s access?`} onConfirm={() => changeStatus(account, 'revoked')}>Revoke Access</ConfirmButton>}
      </div>}</AccountGroup>
      <AccountGroup title="Rejected or Revoked Users" empty="No rejected or revoked users" accounts={inactive}>{(account) => <button className="btn-secondary w-full" disabled={busyId === account.id} onClick={() => void changeStatus(account, 'approved')}>Restore Access</button>}</AccountGroup>
    </section>}

    <section className="mt-8 card p-5"><div className="flex items-center gap-3"><SlidersHorizontal size={20} /><h2 className="font-medium">Data rules</h2></div><ul className="mt-4 space-y-2 text-sm leading-relaxed text-muted"><li>• Only confirmed ledger entries affect balances.</li><li>• Unchecked attendance is never treated as absence.</li><li>• Fine resets do not erase attendance or unpaid debt.</li></ul></section>
    <section className="mt-3 card p-5"><div className="flex items-center gap-3"><KeyRound size={20} /><h2 className="font-medium">Account security</h2></div><p className="mt-3 text-sm leading-relaxed text-muted">Self-registration requires email verification and administrator approval. Account access remains separate from dormitory member records until linked here.</p></section>
  </div>
}

function AccountGroup({ title, empty, accounts, children }: { title: string; empty: string; accounts: ManagedAccount[]; children: (account: ManagedAccount) => React.ReactNode }) {
  return <div className="mb-5"><div className="mb-2 flex items-center justify-between"><h3 className="text-[15px] font-medium">{title}</h3><span className="text-[13px] text-muted">{accounts.length}</span></div>{accounts.length === 0 ? <div className="card px-4 py-5 text-sm text-muted">{empty}</div> : <div className="space-y-2">{accounts.map((account) => <details key={account.id} className="card overflow-hidden"><summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3.5"><div className="min-w-0 flex-1"><span className="block break-words text-[15px] font-medium">{account.display_name}</span><span className="mt-0.5 block truncate text-[13px] text-muted">{account.email}</span></div><span className="text-xs capitalize text-muted">{account.role}</span></summary><div className="border-t border-[#EEEEF0] p-4"><div className="mb-4 flex items-center gap-2 text-[13px] text-muted"><Link2 size={14} />{account.member_name || 'No member linked'}</div>{children(account)}</div></details>)}</div>}</div>
}
