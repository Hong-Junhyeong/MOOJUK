import { ChevronLeft, ChevronRight, MoreVertical, Pencil, Plus } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Dialog, PageHeader } from '../components'
import { seoulDate, won } from '../lib/date'
import { financialSummary } from '../lib/domain'
import { useStore } from '../store'
import type { HouseholdMonth, Transaction } from '../types'

const blank: HouseholdMonth = { transactions: [], income: 0, expenses: 0 }
const currentMonth = () => seoulDate().slice(0, 7) + '-01'
const monthName = (month: string) => new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(month + 'T12:00:00Z'))
const moveMonth = (month: string, delta: number) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7) + '-01' }
const signed = (tx: Transaction) => (tx.direction === 'income' ? '+' : '−') + won(tx.amount)

export default function FinancePage() {
  const store = useStore(), { data } = store, manager = store.canManage('finance')
  const balance = financialSummary(data).currentBalance
  const [month, setMonth] = useState(currentMonth), follow = useRef(true)
  const [ledger, setLedger] = useState<HouseholdMonth>(blank), [loadedMonth, setLoadedMonth] = useState<string | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState('')
  const [filter, setFilter] = useState<'all' | 'income' | 'expense'>('all')
  const [editing, setEditing] = useState<Transaction | 'income' | 'expense' | null>(null)
  const [date, setDate] = useState(seoulDate()), [amount, setAmount] = useState(''), [description, setDescription] = useState(''), [category, setCategory] = useState('Other'), [note, setNote] = useState('')
  const [balanceOpen, setBalanceOpen] = useState(false), [desired, setDesired] = useState(''), [menu, setMenu] = useState<string | null>(null), [busy, setBusy] = useState(false)

  useEffect(() => { if (follow.current && month !== currentMonth()) setMonth(currentMonth()) }, [data, month])
  useEffect(() => {
    let active = true; setLoading(true); setLoadedMonth(null)
    store.getHouseholdMonth(month).then((value) => { if (active) { setLedger(value); setLoadedMonth(month); setError(''); setLoading(false) } }).catch((problem) => { if (active) { setLoadedMonth(null); setError(problem.message); setLoading(false) } })
    return () => { active = false }
  }, [month, data])
  const monthReady = !loading && loadedMonth === month
  const navigate = (next: string) => { if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(next.slice(0, 7))) return; next = next.slice(0, 7) + '-01'; follow.current = next === currentMonth(); if (next !== month) { setLoadedMonth(null); setLoading(true); setMenu(null); setEditing(null); setMonth(next) } }
  const open = (item: Transaction | 'income' | 'expense') => { if (typeof item !== 'string' && !monthReady) return; setEditing(item); setDate(typeof item === 'string' ? seoulDate() : item.occurred_on); setAmount(typeof item === 'string' ? '' : String(item.amount)); setDescription(typeof item === 'string' ? '' : item.description); setCategory(typeof item === 'string' ? 'Other' : item.category); setNote(typeof item === 'string' ? '' : item.note ?? ''); setMenu(null) }
  const save = async (event: FormEvent) => {
    event.preventDefault(); if (!editing || busy || (typeof editing !== 'string' && !monthReady)) return
    const value = Number(amount)
    if (!Number.isSafeInteger(value) || value <= 0) { setError('Enter a positive whole-won amount.'); return }
    setBusy(true)
    try {
      const fields = { occurred_on: date, amount: value, description: description.trim(), category: category.trim() || 'Other', note: note.trim() }
      if (typeof editing === 'string') await store.addHouseholdTransaction({ ...fields, direction: editing })
      else await store.editHouseholdTransaction(editing.id, fields)
      setEditing(null); setError('')
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to save transaction.') }
    finally { setBusy(false) }
  }
  const adjust = async (target: number) => { if (busy) return; setBusy(true); try { await store.setCurrentBalance(target); setBalanceOpen(false); setError('') } catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to adjust balance.') } finally { setBusy(false) } }
  const remove = async (tx: Transaction) => {
    if (!monthReady) return
    setMenu(null)
    if (!window.confirm(`Delete ${tx.description} (${signed(tx)})? This voids the transaction and changes the actual balance.`)) return
    setBusy(true); try { await store.voidTransaction(tx.id) } catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to delete transaction.') } finally { setBusy(false) }
  }
  const reset = async () => {
    if (!window.confirm(`Reset ${monthName(month)}? Visible monthly transactions and totals will be cleared. The actual balance, other months, and audit records stay unchanged.`)) return
    setBusy(true); try { await store.resetHouseholdMonth(month) } catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to reset month.') } finally { setBusy(false) }
  }
  const entries = monthReady ? ledger.transactions.filter((tx) => filter === 'all' || filter === tx.direction) : []
  const adjustments = data.transactions.filter((tx) => tx.source_type === 'balance_adjustment').sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
  return <div>
    <PageHeader title="Finance" />
    {error && <p role="alert" className="mb-4 rounded-lg bg-[#FBEDED] p-3 text-sm text-error">{error}</p>}
    <section className="card p-4 sm:p-5"><div className="flex items-center justify-between"><span className="text-[13px] text-muted">Current Balance</span>{manager && <button className="grid h-11 w-11 place-items-center text-[#52525B]" aria-label="Edit current balance" onClick={() => { setDesired(String(balance)); setBalanceOpen(true) }}><Pencil size={17} /></button>}</div><div className="mt-2 break-words text-[clamp(2rem,8vw,2.5rem)] font-semibold tracking-[-0.04em] tabular-nums">{won(balance)}</div></section>
    <section className="mt-6"><div className="flex items-center justify-between gap-2"><button className="grid h-11 w-11 place-items-center" aria-label="Previous month" onClick={() => navigate(moveMonth(month, -1))}><ChevronLeft size={19} /></button><div className="text-center"><label htmlFor="finance-month" className="block text-base font-semibold">{monthName(month)}</label><input id="finance-month" className="mt-1 max-w-[10rem] text-center text-xs text-muted" aria-label="Select month" type="month" value={month.slice(0, 7)} onChange={(e) => navigate(e.target.value)} /></div><button className="grid h-11 w-11 place-items-center" aria-label="Next month" onClick={() => navigate(moveMonth(month, 1))}><ChevronRight size={19} /></button></div>
      <div className="mt-3 grid grid-cols-2 gap-3">{([['Monthly Income', ledger.income], ['Monthly Expenses', ledger.expenses]] as const).map(([label, value]) => <div className="card min-w-0 p-3.5 sm:p-4" key={label}><p className="text-[13px] text-muted">{label}</p><p className="mt-2 break-words text-[clamp(1.15rem,5vw,1.5rem)] font-semibold tabular-nums">{monthReady ? won(value) : '—'}</p></div>)}</div>
      {manager && <div className="mt-3 grid grid-cols-2 gap-3"><button className="btn-primary w-full" onClick={() => open('income')}><Plus size={17} />Income</button><button className="btn-secondary w-full" onClick={() => open('expense')}>− Expense</button></div>}</section>
    <section className="mt-7"><div className="flex items-center justify-between"><h2 className="section-title">Transactions</h2>{manager && <button className="min-h-11 text-[13px] text-muted" disabled={busy || !monthReady} onClick={() => void reset()}>Reset Month</button>}</div>
      <div className="mb-3 flex gap-5 border-b border-[#EEEEF0]">{(['all', 'income', 'expense'] as const).map((item) => <button key={item} className={`min-h-11 border-b-2 text-[13px] ${item === filter ? 'border-[#27272A] text-ink' : 'border-transparent text-muted'}`} onClick={() => setFilter(item)}>{item === 'all' ? 'All' : item === 'income' ? 'Income' : 'Expenses'}</button>)}</div>
      <div className="card divide-y divide-[#EEEEF0]">{entries.length === 0 && <p className="p-5 text-sm text-muted">{loading ? 'Loading…' : loadedMonth !== month ? 'Unable to load transactions.' : 'No transactions this month.'}</p>}{entries.map((tx) => <div key={tx.id} className="flex min-w-0 items-center gap-2 px-3.5 py-3 sm:px-4"><div className="min-w-0 flex-1"><div className="break-words text-[15px] font-medium">{tx.description}</div><div className="mt-1 break-words text-[13px] text-muted">{tx.occurred_on} · {tx.category}{tx.note && ` · ${tx.note}`}</div></div><div className={`shrink-0 text-right text-sm font-medium tabular-nums ${tx.direction === 'income' ? 'text-success' : ''}`}>{signed(tx)}</div>{manager && monthReady && <div className="relative shrink-0"><button className="grid h-11 w-8 place-items-center text-muted" aria-label={`Manage ${tx.description}`} disabled={!monthReady} onClick={() => setMenu(menu === tx.id ? null : tx.id)}><MoreVertical size={17} /></button>{menu === tx.id && <div className="absolute right-0 top-10 z-20 w-40 rounded-lg border border-[#E5E7EB] bg-white p-1 shadow-md"><button className="min-h-11 w-full px-3 text-left text-sm" disabled={!monthReady} onClick={() => open(tx)}>Edit</button><button className="min-h-11 w-full px-3 text-left text-sm text-error" disabled={!monthReady} onClick={() => void remove(tx)}>Delete Transaction</button></div>}</div>}</div>)}</div>
    </section>
    <Dialog open={editing !== null} title={typeof editing === 'string' ? `Add ${editing === 'income' ? 'Income' : 'Expense'}` : 'Edit Transaction'} onClose={() => { if (!busy) setEditing(null) }}><form className="space-y-4" onSubmit={(e) => void save(e)}><label><span className="label">Date</span><input className="field" type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></label><label><span className="label">Amount (KRW)</span><input className="field" type="number" inputMode="numeric" min="1" step="1" required value={amount} onChange={(e) => setAmount(e.target.value)} /></label><label><span className="label">Description</span><input className="field" required maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} /></label><label><span className="label">Category</span><input className="field" list="household-categories" value={category} onChange={(e) => setCategory(e.target.value)} /><datalist id="household-categories">{['Contribution', 'Household', 'Groceries', 'Other'].map((name) => <option key={name} value={name} />)}</datalist></label><label><span className="label">Note (optional)</span><textarea className="field min-h-20 py-2" value={note} onChange={(e) => setNote(e.target.value)} /></label><div className="flex gap-2"><button className="btn-secondary flex-1" type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button><button className="btn-primary flex-1" disabled={busy || (typeof editing !== 'string' && !monthReady)}>{busy ? 'Saving…' : 'Save'}</button></div></form></Dialog>
    <Dialog open={balanceOpen} title="Current Balance" onClose={() => { if (!busy) setBalanceOpen(false) }}><p className="text-sm text-muted">Current balance: <strong className="text-ink tabular-nums">{won(balance)}</strong></p><form className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); const target = Number(desired); if (!Number.isSafeInteger(target) || desired.trim() === '') { setError('Enter a whole-won amount.'); return } void adjust(target) }}><label><span className="label">Desired new balance</span><input className="field" type="number" inputMode="numeric" step="1" required value={desired} onChange={(e) => setDesired(e.target.value)} /></label><div className="flex gap-2"><button className="btn-secondary flex-1" type="button" onClick={() => setBalanceOpen(false)}>Cancel</button><button className="btn-primary flex-1" disabled={busy}>Save</button></div></form><button className="mt-4 min-h-11 text-sm text-error" disabled={busy} onClick={() => { if (window.confirm('Reset the actual operating balance to ₩0? Existing financial records remain intact.')) void adjust(0) }}>Reset Balance</button><details className="mt-3 border-t border-[#EEEEF0] pt-3"><summary className="cursor-pointer text-sm font-medium">Adjustment History</summary><div className="mt-3 max-h-40 divide-y overflow-y-auto">{adjustments.map((tx) => <div key={tx.id} className="flex justify-between gap-2 py-2 text-[13px]"><span>{tx.occurred_on} · {tx.description}</span><span className="shrink-0 tabular-nums">{signed(tx)}</span></div>)}{!adjustments.length && <p className="text-sm text-muted">No adjustments.</p>}</div></details></Dialog>
  </div>
}
