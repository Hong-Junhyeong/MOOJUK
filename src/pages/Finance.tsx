import { Archive, MoreVertical, Pencil, Trash2, Undo2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { ConfirmButton, Dialog, PageHeader } from '../components'
import { won } from '../lib/date'
import { currentPeriodPaid, deriveFineSummaries, financialSummary } from '../lib/domain'
import { useStore } from '../store'
import type { HistoryVisibility } from '../types'

export default function FinancePage() {
  const store = useStore()
  const { data } = store
  const manage = store.canManage('finance')
  const summaries = useMemo(() => deriveFineSummaries(data), [data])
  const financial = useMemo(() => financialSummary(data), [data])
  const unpaidFines = summaries.reduce((sum, fine) => sum + fine.outstanding_fine, 0)
  const memberName = useMemo(() => Object.fromEntries(data.members.map((member) => [member.id, member.name])), [data.members])
  const [balanceOpen, setBalanceOpen] = useState(false)
  const [desiredBalance, setDesiredBalance] = useState('')
  const [paymentMember, setPaymentMember] = useState<string | null>(null)
  const [paymentManagerMember, setPaymentManagerMember] = useState<string | null>(null)
  const [payAmount, setPayAmount] = useState('')
  const [payNote, setPayNote] = useState('')
  const [historyView, setHistoryView] = useState<'visible' | 'trash'>('visible')
  const [historyMenu, setHistoryMenu] = useState<string | null>(null)
  const [historyManage, setHistoryManage] = useState(false)
  const [selectedHistory, setSelectedHistory] = useState<string[]>([])

  const paymentOutstanding = paymentMember ? summaries.find((fine) => fine.member_id === paymentMember)?.outstanding_fine ?? 0 : 0
  const managedPayments = data.finePayments.filter((payment) => payment.member_id === paymentManagerMember && payment.status === 'confirmed')
  const adjustmentHistory = data.transactions.filter((transaction) => transaction.source_type === 'balance_adjustment' && transaction.status === 'confirmed').sort((a, b) => b.occurred_on.localeCompare(a.occurred_on))
  const fineRows = useMemo(() => data.members.map((member, index) => {
    const summary = summaries.find((fine) => fine.member_id === member.id)
    const unpaid = summary?.outstanding_fine ?? 0
    const periodPaid = currentPeriodPaid(data, member.id)
    const activePayments = data.finePayments.filter((payment) => payment.member_id === member.id && payment.status === 'confirmed')
    const status = unpaid > 0 ? (periodPaid > 0 ? 'Partially Paid' : 'Unpaid') : periodPaid > 0 ? 'Paid' : 'No Fine'
    return { member, unpaid, periodPaid, activePayments, status, amount: unpaid > 0 ? unpaid : periodPaid, group: unpaid > 0 ? 0 : periodPaid > 0 ? 1 : 2, index }
  }).filter(({ member, unpaid }) => member.active || unpaid > 0).sort((a, b) => a.group - b.group || a.index - b.index), [data, summaries])
  const outstandingMembers = fineRows.filter((row) => row.unpaid > 0).length
  const changeHistory = (id: string, visibility: HistoryVisibility) => store.setHistoryVisibility('payment', id, visibility)
  const setView = (view: 'visible' | 'trash') => { setHistoryView(view); setHistoryManage(false); setSelectedHistory([]); setHistoryMenu(null) }

  return <div>
    <PageHeader title="Finance" />

    <section aria-label="Financial summary" className="card p-4 sm:p-5">
      <div className="flex items-start gap-3"><div className="min-w-0 flex-1"><p className="text-[13px] text-muted">Current Balance</p><p className="mt-3 break-words text-[clamp(2rem,9vw,2.25rem)] font-semibold leading-none tracking-[-0.04em] tabular-nums">{won(financial.currentBalance)}</p></div>{manage && <button className="grid h-11 w-11 shrink-0 place-items-center rounded-[10px] text-[#52525B] hover:bg-[#F7F8FA]" aria-label="Edit current balance" onClick={() => { setDesiredBalance(String(financial.currentBalance)); setBalanceOpen(true) }}><Pencil size={16} strokeWidth={1.8} /></button>}</div>
      <div className="mt-5 flex items-center gap-3 border-t border-[#EEEEF0] pt-4"><p className="min-w-0 flex-1 text-[13px] text-muted">Unpaid Fines</p><p className={`shrink-0 text-base font-medium tabular-nums ${unpaidFines > 0 ? 'text-error' : 'text-muted'}`}>{won(unpaidFines)}</p></div>
    </section>

    <section className="mt-7">
      <div className="mb-3 flex items-center justify-between gap-3"><h2 className="section-title">Fines</h2><span className="text-[13px] text-muted">{outstandingMembers} unpaid</span></div>
      <div className="card divide-y divide-[#EEEEF0] overflow-visible">{fineRows.map(({ member, unpaid, activePayments, status, amount }) => <div key={member.id} className="flex min-h-[5.25rem] items-center gap-3 px-3.5 py-3 sm:px-4">
        <div className="min-w-0 flex-1"><div className="break-words text-[15px] font-medium">{member.name}</div><div className="mt-1 break-words text-[13px] tabular-nums"><span className={unpaid > 0 ? 'text-error' : 'text-muted'}>{won(amount)}</span><span className="text-muted"> · </span><span className={status === 'Paid' ? 'text-success' : unpaid > 0 ? 'text-error' : 'text-muted'}>{status}</span>{!member.active && <span className="text-muted"> · Inactive</span>}</div></div>
        {manage && <div className="flex shrink-0 items-center justify-end gap-1.5">{unpaid > 0 && <button className="btn-primary !min-h-9 !rounded-lg !px-4 !text-[13px]" onClick={() => { setPaymentMember(member.id); setPayAmount(String(unpaid)); setPayNote('') }}>Pay</button>}{activePayments.length > 0 && <button className="btn-secondary !min-h-9 !rounded-lg !px-3 !text-[13px] text-muted" onClick={() => setPaymentManagerMember(member.id)}>{unpaid > 0 ? 'Cancel' : 'Cancel Payment'}</button>}</div>}
      </div>)}</div>
    </section>

    <section className="mt-7">
      <div className="mb-2 flex items-center justify-between gap-3"><h2 className="section-title">Payment History</h2>{manage && <button className="min-h-11 px-1 text-[13px] font-medium text-muted" onClick={() => { setHistoryManage((value) => !value); setSelectedHistory([]); setHistoryMenu(null) }}>{historyManage ? 'Done' : 'Manage'}</button>}</div>
      <div className="mb-3 flex items-center justify-between gap-3"><div className="flex gap-4"><button className={`min-h-10 border-b-2 px-0 text-[13px] font-medium ${historyView === 'visible' ? 'border-ink text-ink' : 'border-transparent text-[#A1A1AA]'}`} onClick={() => setView('visible')}>History</button><button className={`min-h-10 border-b-2 px-0 text-[13px] font-medium ${historyView === 'trash' ? 'border-ink text-ink' : 'border-transparent text-[#A1A1AA]'}`} onClick={() => setView('trash')}>Trash</button></div>{historyManage && <span className="text-[13px] text-muted">{selectedHistory.length} selected</span>}</div>
      <PaymentHistory />
    </section>

    <Dialog open={balanceOpen} title="Manage current balance" onClose={() => setBalanceOpen(false)}><form className="space-y-4" onSubmit={async (event) => { event.preventDefault(); try { await store.setCurrentBalance(Number(desiredBalance)); setBalanceOpen(false) } catch { /* global error */ } }}><p className="text-sm text-slate-600">Current balance <strong className="ml-1 text-ink tabular-nums">{won(financial.currentBalance)}</strong></p><label><span className="label">Desired new balance (₩)</span><input className="field" type="number" inputMode="numeric" step="1" required value={desiredBalance} onChange={(event) => setDesiredBalance(event.target.value)} /></label><div className="grid grid-cols-2 gap-2"><button type="button" className="btn-secondary" onClick={() => setBalanceOpen(false)}>Cancel</button><button className="btn-primary">Save</button></div></form><div className="mt-5 border-t border-slate-200 pt-4"><ConfirmButton className="btn-secondary w-full text-red-600" message="Reset the current operating balance to ₩0? This creates an adjustment and preserves all payments and financial records." onConfirm={async () => { await store.setCurrentBalance(0); setDesiredBalance('0') }}>Reset Balance</ConfirmButton><details className="mt-4 rounded-lg border border-slate-200"><summary className="cursor-pointer px-3 py-3 text-sm font-semibold">Adjustment History</summary><div className="max-h-52 divide-y divide-slate-100 overflow-y-auto border-t border-slate-200">{adjustmentHistory.length ? adjustmentHistory.map((transaction) => <div key={transaction.id} className="flex items-center gap-3 px-3 py-2.5 text-sm"><span className="min-w-0 flex-1 text-slate-600">{transaction.occurred_on}<span className="block truncate text-xs">{transaction.description}</span></span><strong className="tabular-nums">{transaction.direction === 'income' ? '+' : '−'}{won(transaction.amount)}</strong></div>) : <p className="p-3 text-sm text-slate-500">No adjustments</p>}</div></details></div></Dialog>

    <Dialog open={paymentMember !== null} title="Pay fine" onClose={() => setPaymentMember(null)}><form className="space-y-4" onSubmit={async (event) => { event.preventDefault(); if (!paymentMember) return; try { await store.recordFinePayment(paymentMember, Number(payAmount), payNote); setPaymentMember(null) } catch { /* global error */ } }}><strong>{paymentMember ? memberName[paymentMember] : ''}</strong><label><span className="label">Amount (₩)</span><input className="field" type="number" inputMode="numeric" min="1" max={paymentOutstanding} step="1" required value={payAmount} onChange={(event) => setPayAmount(event.target.value)} /></label><label><span className="label">Note</span><input className="field" value={payNote} onChange={(event) => setPayNote(event.target.value)} /></label><div className="grid grid-cols-2 gap-2"><button type="button" className="btn-secondary" onClick={() => setPaymentMember(null)}>Cancel</button><button className="btn-primary">Pay</button></div></form></Dialog>

    <Dialog open={paymentManagerMember !== null} title="Cancel payment" onClose={() => setPaymentManagerMember(null)}><div className="space-y-2">{managedPayments.map((payment) => <article key={payment.id} className="rounded-lg border border-slate-200 p-3"><div className="flex items-center gap-3"><div className="min-w-0 flex-1"><strong className="block tabular-nums">{won(payment.amount)}</strong><span className="block break-words text-xs text-slate-500">{payment.received_at.slice(0, 10)} · {payment.note || 'Fine payment'}{payment.history_visibility !== 'visible' ? ' · history hidden' : ''}</span></div><ConfirmButton className="btn-secondary !px-3 text-red-600" message="Cancel this payment? Current Balance will decrease and the unpaid fine will return." onConfirm={async () => { await store.cancelFinePayment(payment.id); if (managedPayments.length <= 1) setPaymentManagerMember(null) }}><Archive size={15} />Cancel</ConfirmButton></div></article>)}</div></Dialog>
  </div>

  function PaymentHistory() {
    const history = data.finePayments.filter((payment) => payment.history_visibility === historyView).sort((a, b) => b.received_at.localeCompare(a.received_at))
    const allSelected = history.length > 0 && history.every((payment) => selectedHistory.includes(payment.id))
    const changeMany = async (ids: string[], visibility: HistoryVisibility) => { if (!ids.length) return; await store.setPaymentHistoryVisibilityBulk(ids, visibility); setSelectedHistory([]) }
    if (!history.length) return <div className="card p-8 text-center text-sm text-slate-500">{historyView === 'trash' ? 'Trash is empty' : 'No payment history'}</div>
    return <div>
      {historyManage && <div className="mb-2 rounded-lg border border-slate-200 bg-white p-2.5"><label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input className="h-5 w-5" type="checkbox" checked={allSelected} onChange={() => setSelectedHistory(allSelected ? [] : history.map((payment) => payment.id))} />Select All</label><div className="grid gap-2 sm:grid-cols-2">{historyView === 'visible' ? <><ConfirmButton className="btn-secondary text-red-600" message="Move the selected history entries to Trash? Financial totals will not change." onConfirm={() => changeMany(selectedHistory, 'trash')}>Delete Selected</ConfirmButton><ConfirmButton className="btn-secondary text-red-600" message="Move all payment history entries to Trash? Financial totals will not change." onConfirm={() => changeMany(history.map((payment) => payment.id), 'trash')}>Delete All History</ConfirmButton></> : <><button className="btn-secondary" disabled={!selectedHistory.length} onClick={() => changeMany(selectedHistory, 'visible')}>Restore Selected</button><button className="btn-secondary" onClick={() => changeMany(history.map((payment) => payment.id), 'visible')}>Restore All</button><ConfirmButton className="btn-secondary text-red-600" message="Permanently hide the selected entries? Financial totals will not change." onConfirm={() => changeMany(selectedHistory, 'hidden')}>Delete Selected Permanently</ConfirmButton><ConfirmButton className="btn-secondary text-red-600" message="Empty Trash? These entries will be permanently hidden from history, but financial totals will not change." onConfirm={() => changeMany(history.map((payment) => payment.id), 'hidden')}>Empty Trash</ConfirmButton></>}</div></div>}
      <div className="card divide-y divide-[#EEEEF0] overflow-visible">{history.map((payment) => <article key={payment.id} className={`relative flex min-h-[4.75rem] items-center gap-3 px-3.5 py-3 ${payment.status === 'voided' ? 'opacity-60' : ''}`}>{historyManage && <input className="h-5 w-5 shrink-0" type="checkbox" checked={selectedHistory.includes(payment.id)} aria-label={`Select payment by ${memberName[payment.member_id] ?? 'former member'}`} onChange={() => setSelectedHistory((ids) => ids.includes(payment.id) ? ids.filter((id) => id !== payment.id) : [...ids, payment.id])} />}<div className="min-w-0 flex-1"><div className="break-words text-[15px] font-medium">{memberName[payment.member_id] ?? 'Former member'}</div><span className="mt-1 block text-[13px] text-muted">{payment.received_at.slice(0, 10)} · {payment.status === 'confirmed' ? 'Fine Payment' : 'Cancelled'}</span></div><span className={`shrink-0 text-sm font-medium tabular-nums ${payment.status === 'confirmed' ? 'text-success' : 'text-muted'}`}>{payment.status === 'confirmed' ? '+' : ''}{won(payment.amount)}</span>{manage && !historyManage && <button className="grid h-11 w-8 shrink-0 place-items-center rounded-lg text-[#A1A1AA]" aria-label={`Actions for ${memberName[payment.member_id] ?? 'payment'}`} onClick={() => setHistoryMenu(historyMenu === payment.id ? null : payment.id)}><MoreVertical size={18} /></button>}{manage && !historyManage && historyMenu === payment.id && <div className="absolute right-2 top-14 z-10 min-w-48 rounded-lg border border-[#E5E7EB] bg-white p-1 shadow-lg">{historyView === 'visible' ? <button className="flex min-h-11 w-full items-center gap-2 rounded-md px-3 text-left text-sm font-medium text-[#52525B] hover:bg-[#F7F8FA]" onClick={() => { void changeHistory(payment.id, 'trash'); setHistoryMenu(null) }}><Trash2 size={15} />Delete History</button> : <><button className="flex min-h-11 w-full items-center gap-2 rounded-md px-3 text-left text-sm font-medium text-[#52525B] hover:bg-[#F7F8FA]" onClick={() => { void changeHistory(payment.id, 'visible'); setHistoryMenu(null) }}><Undo2 size={15} />Restore</button><ConfirmButton className="flex min-h-11 w-full items-center gap-2 rounded-md px-3 text-left text-sm font-medium text-error hover:bg-red-50" message="Permanently hide this entry? Financial totals will remain unchanged." onConfirm={async () => { await changeHistory(payment.id, 'hidden'); setHistoryMenu(null) }}><Trash2 size={15} />Delete Permanently</ConfirmButton></>}</div>}</article>)}</div>
    </div>
  }
}
