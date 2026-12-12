import type { AppData, AttendanceStatus, CleaningArea, CleaningTask, FineCharge, FineSummary, HistoryVisibility, HouseholdMonth, Member, Transaction } from '../types'

export const ATTENDANCE_FINE = 5000

const activePayment = (data: AppData, id: string) => data.finePayments.find((payment) => payment.id === id)?.status !== 'voided'
const activeRefund = (data: AppData, id: string) => data.fineRefunds.find((refund) => refund.id === id)?.status !== 'voided'

function paidForCharge(data: AppData, charge: FineCharge) {
  const paymentAllocations = data.finePaymentAllocations.filter((allocation) => allocation.fine_charge_id === charge.id)
  const refundAllocations = data.fineRefundAllocations.filter((allocation) => allocation.fine_charge_id === charge.id)
  if (!paymentAllocations.length && !refundAllocations.length) return charge.paid
  const paid = paymentAllocations.filter((allocation) => activePayment(data, allocation.payment_id)).reduce((sum, allocation) => sum + allocation.amount, 0)
  const refunded = refundAllocations.filter((allocation) => activeRefund(data, allocation.refund_id)).reduce((sum, allocation) => sum + allocation.amount, 0)
  return Math.max(0, paid - refunded)
}

const latestResetAt = (data: AppData, memberId: string) => {
  const resets = data.fineResets.filter((reset) => reset.member_id === null || reset.member_id === memberId).map((reset) => reset.created_at).sort()
  return resets.length ? resets[resets.length - 1] : ''
}

export const currentPeriodPaid = (data: AppData, memberId: string) => {
  const boundary = latestResetAt(data, memberId)
  return data.fineCharges.filter((charge) => charge.member_id === memberId && !charge.voided && charge.activated_at > boundary).reduce((sum, charge) => sum + paidForCharge(data, charge), 0)
}

export function deriveFineSummaries(data: AppData): FineSummary[] {
  return data.members.map((member) => {
    const boundary = latestResetAt(data, member.id)
    const charges = data.fineCharges.filter((charge) => charge.member_id === member.id)
    const accumulated = charges.filter((charge) => !charge.voided && charge.activated_at > boundary).reduce((sum, charge) => sum + charge.amount, 0)
    const outstanding = charges.filter((charge) => !charge.voided).reduce((sum, charge) => sum + Math.max(0, charge.amount - paidForCharge(data, charge)), 0)
    const refundable = charges.filter((charge) => charge.voided).reduce((sum, charge) => sum + paidForCharge(data, charge), 0)
    return { member_id: member.id, accumulated_fine: accumulated, outstanding_fine: outstanding, refundable_fine: refundable }
  })
}

export function withFineSummaries(data: AppData): AppData {
  const fineCharges = data.fineCharges.map((charge) => {
    const paid = paidForCharge(data, charge)
    return { ...charge, paid, outstanding: charge.voided ? 0 : Math.max(0, charge.amount - paid) }
  })
  const next = { ...data, fineCharges }
  return { ...next, fineSummaries: deriveFineSummaries(next) }
}

export function financialSummary(data: AppData) {
  const ledger = data.transactions.filter((transaction) => transaction.status === 'confirmed' && transaction.fund === 'general' && transaction.category !== 'Opening balance' && transaction.source_type !== 'opening_balance')
  const totalIncome = ledger.filter((transaction) => transaction.direction === 'income').reduce((sum, transaction) => sum + transaction.amount, 0)
  const totalExpenses = ledger.filter((transaction) => transaction.direction === 'expense').reduce((sum, transaction) => sum + transaction.amount, 0)
  return { openingBalance: data.openingBalance, totalIncome, totalExpenses, currentBalance: data.operatingBalance ?? data.openingBalance + totalIncome - totalExpenses }
}

export function applyAttendance(data: AppData, memberId: string, date: string, status: AttendanceStatus, _now: string, makeId: (prefix: string) => string): AppData {
  const next = structuredClone(data)
  const existing = next.attendance.find((attendance) => attendance.member_id === memberId && attendance.attendance_date === date)
  if (existing) existing.status = status
  else next.attendance.push({ id: makeId('attendance'), member_id: memberId, attendance_date: date, status })
  return next
}

export function applyAttendanceClear(data: AppData, memberId: string, date: string): AppData {
  const next = structuredClone(data)
  next.attendance = next.attendance.filter((attendance) => !(attendance.member_id === memberId && attendance.attendance_date === date))
  return next
}

export function applyClearAttendanceDate(data: AppData, date: string): AppData {
  return data.members.reduce((next, member) => applyAttendanceClear(next, member.id, date), data)
}

export function applyMember(data: AppData, member: Partial<Member> & { name: string }, makeId: (prefix: string) => string): AppData {
  const next = structuredClone(data)
  if (member.id) next.members = next.members.map((current) => current.id === member.id ? { ...current, ...member } as Member : current)
  else next.members.push({ id: makeId('member'), active: true, room: null, ...member })
  return withFineSummaries(next)
}

export function applyFineReset(data: AppData, memberId: string | undefined, now: string, date: string, makeId: (prefix: string) => string): AppData {
  const next = structuredClone(data)
  next.fineResets.push({ id: makeId('reset'), member_id: memberId ?? null, effective_date: date, created_at: now })
  return withFineSummaries(next)
}

export function applyFinePayment(data: AppData, memberId: string, amount: number, note: string, now: string, date: string, makeId: (prefix: string) => string): AppData {
  const next = withFineSummaries(structuredClone(data))
  const summary = deriveFineSummaries(next).find((fine) => fine.member_id === memberId)
  if (!Number.isInteger(amount) || amount <= 0) throw new Error('Payment must be a positive whole-won amount.')
  if (amount > (summary?.outstanding_fine ?? 0)) throw new Error('Payment exceeds outstanding fine balance.')
  let remaining = amount
  const paymentId = makeId('payment')
  next.finePayments.unshift({ id: paymentId, member_id: memberId, amount, note, received_at: now, status: 'confirmed', history_visibility: 'visible' })
  for (const charge of next.fineCharges.filter((fine) => fine.member_id === memberId && !fine.voided && fine.outstanding > 0).sort((a, b) => a.fine_date.localeCompare(b.fine_date))) {
    const applied = Math.min(remaining, charge.outstanding)
    next.finePaymentAllocations.push({ payment_id: paymentId, fine_charge_id: charge.id, amount: applied })
    remaining -= applied
    if (remaining === 0) break
  }
  next.transactions.unshift({ id: makeId('transaction'), occurred_on: date, direction: 'income', fund: 'general', amount, category: 'Fine payment', description: note.trim() || 'Fine payment', status: 'confirmed', history_visibility: 'visible', source_type: 'fine_payment', source_id: paymentId })
  return withFineSummaries(next)
}

function cancelFinePayment(data: AppData, paymentId: string, now: string, makeId: (prefix: string) => string, action: 'void' | 'correct') {
  const next = structuredClone(data)
  const payment = next.finePayments.find((item) => item.id === paymentId)
  if (!payment || payment.status === 'voided') throw new Error('Payment is already cancelled or missing.')
  const chargeIds = new Set(next.finePaymentAllocations.filter((allocation) => allocation.payment_id === paymentId).map((allocation) => allocation.fine_charge_id))
  const hasActiveRelatedRefund = next.fineRefundAllocations.some((allocation) => chargeIds.has(allocation.fine_charge_id) && activeRefund(next, allocation.refund_id))
  if (hasActiveRelatedRefund) throw new Error('Cancel the related refund before cancelling this payment.')
  next.fineHistoryRevisions.unshift({ id: makeId('fine-revision'), record_type: 'payment', record_id: paymentId, action, previous: { ...payment }, changed_at: now })
  payment.status = 'voided'; payment.voided_at = now
  next.transactions = next.transactions.map((transaction) => transaction.source_type === 'fine_payment' && transaction.source_id === paymentId ? { ...transaction, status: 'voided' } : transaction)
  return withFineSummaries(next)
}

export function applyFinePaymentCancel(data: AppData, paymentId: string, now: string, makeId: (prefix: string) => string): AppData {
  return cancelFinePayment(data, paymentId, now, makeId, 'void')
}

export function applyFinePaymentCorrection(data: AppData, paymentId: string, amount: number, note: string, now: string, date: string, makeId: (prefix: string) => string): AppData {
  const payment = data.finePayments.find((item) => item.id === paymentId)
  if (!payment) throw new Error('Payment not found.')
  return applyFinePayment(cancelFinePayment(data, paymentId, now, makeId, 'correct'), payment.member_id, amount, note, now, date, makeId)
}

export function applyFineRefund(data: AppData, memberId: string, amount: number, note: string, now: string, date: string, makeId: (prefix: string) => string): AppData {
  const next = withFineSummaries(structuredClone(data))
  const summary = deriveFineSummaries(next).find((fine) => fine.member_id === memberId)
  if (!Number.isInteger(amount) || amount <= 0) throw new Error('Refund must be a positive whole-won amount.')
  if (amount > (summary?.refundable_fine ?? 0)) throw new Error('Refund exceeds the available fine adjustment.')
  let remaining = amount
  const refundId = makeId('refund')
  next.fineRefunds.unshift({ id: refundId, member_id: memberId, amount, note, refunded_at: now, status: 'confirmed', history_visibility: 'visible' })
  for (const charge of next.fineCharges.filter((fine) => fine.member_id === memberId && fine.voided && fine.paid > 0).sort((a, b) => a.fine_date.localeCompare(b.fine_date))) {
    const applied = Math.min(remaining, charge.paid)
    next.fineRefundAllocations.push({ refund_id: refundId, fine_charge_id: charge.id, amount: applied })
    remaining -= applied
    if (remaining === 0) break
  }
  next.transactions.unshift({ id: makeId('transaction'), occurred_on: date, direction: 'expense', fund: 'general', amount, category: 'Fine refund', description: note.trim() || 'Fine refund', status: 'confirmed', history_visibility: 'visible', source_type: 'fine_refund', source_id: refundId })
  return withFineSummaries(next)
}

function cancelFineRefund(data: AppData, refundId: string, now: string, makeId: (prefix: string) => string, action: 'void' | 'correct') {
  const next = structuredClone(data)
  const refund = next.fineRefunds.find((item) => item.id === refundId)
  if (!refund || refund.status === 'voided') throw new Error('Refund is already cancelled or missing.')
  next.fineHistoryRevisions.unshift({ id: makeId('fine-revision'), record_type: 'refund', record_id: refundId, action, previous: { ...refund }, changed_at: now })
  refund.status = 'voided'; refund.voided_at = now
  next.transactions = next.transactions.map((transaction) => transaction.source_type === 'fine_refund' && transaction.source_id === refundId ? { ...transaction, status: 'voided' } : transaction)
  return withFineSummaries(next)
}

export function applyFineRefundCancel(data: AppData, refundId: string, now: string, makeId: (prefix: string) => string): AppData {
  return cancelFineRefund(data, refundId, now, makeId, 'void')
}

export function applyFineRefundCorrection(data: AppData, refundId: string, amount: number, note: string, now: string, date: string, makeId: (prefix: string) => string): AppData {
  const refund = data.fineRefunds.find((item) => item.id === refundId)
  if (!refund) throw new Error('Refund not found.')
  return applyFineRefund(cancelFineRefund(data, refundId, now, makeId, 'correct'), refund.member_id, amount, note, now, date, makeId)
}

export function applyOpeningBalance(data: AppData, amount: number): AppData {
  if (!Number.isInteger(amount) || amount < 0) throw new Error('Opening balance must be a non-negative whole-won amount.')
  return { ...data, openingBalance: amount }
}

export function applyCurrentBalance(data: AppData, target: number, date: string, makeId: (prefix: string) => string): AppData {
  if (!Number.isInteger(target)) throw new Error('Current balance must be a whole-won amount.')
  const difference = target - financialSummary(data).currentBalance
  if (difference === 0) return data
  return {
    ...data,
    operatingBalance: undefined,
    transactions: [{
      id: makeId('transaction'), occurred_on: date, direction: difference > 0 ? 'income' : 'expense', fund: 'general', amount: Math.abs(difference),
      category: 'Balance adjustment', description: `Balance adjusted to ${target} KRW`, status: 'confirmed', history_visibility: 'visible', source_type: 'balance_adjustment',
    }, ...data.transactions],
  }
}

export function applyCleaningAnnouncement(data: AppData, title: string, body: string): AppData {
  return { ...data, cleaningAnnouncementTitle: title.trim(), cleaningAnnouncementBody: body.trim(), cleaningAnnouncementUpdatedAt: new Date().toISOString() }
}

export function applyTransaction(data: AppData, transaction: Omit<Transaction, 'id' | 'status' | 'history_visibility'>, makeId: (prefix: string) => string): AppData {
  if (!Number.isInteger(transaction.amount) || transaction.amount <= 0) throw new Error('Amount must be a positive whole-won amount.')
  return { ...data, transactions: [{ ...transaction, id: makeId('transaction'), created_at: new Date().toISOString(), status: 'confirmed', history_visibility: 'visible' }, ...data.transactions] }
}

export function householdMonth(data: AppData, month: string): HouseholdMonth {
  const cutoff = data.monthResets.filter((reset) => reset.month_start === month).map((reset) => reset.cutoff_at).sort().slice(-1)[0]
  const transactions = data.transactions.filter((tx) => tx.occurred_on.startsWith(month.slice(0, 7)) && tx.fund === 'general' && tx.source_type == null && tx.category !== 'Opening balance' && tx.status === 'confirmed' && tx.history_visibility === 'visible' && (!cutoff || (tx.created_at ?? '') > cutoff)).sort((a, b) => b.occurred_on.localeCompare(a.occurred_on) || (b.created_at ?? '').localeCompare(a.created_at ?? ''))
  return { transactions, income: transactions.filter((tx) => tx.direction === 'income').reduce((sum, tx) => sum + tx.amount, 0), expenses: transactions.filter((tx) => tx.direction === 'expense').reduce((sum, tx) => sum + tx.amount, 0) }
}

export function applyMonthReset(data: AppData, month: string, now: string): AppData {
  return { ...data, monthResets: [...data.monthResets, { month_start: month, cutoff_at: now }] }
}

export function applyTransactionEdit(data: AppData, transactionId: string, changes: Pick<Transaction, 'occurred_on' | 'amount' | 'description'> & Partial<Pick<Transaction, 'category' | 'note'>>, now: string, makeId: (prefix: string) => string): AppData {
  if (!Number.isInteger(changes.amount) || changes.amount <= 0) throw new Error('Amount must be a positive whole-won amount.')
  const target = data.transactions.find((transaction) => transaction.id === transactionId)
  if (!target || target.status !== 'confirmed' || target.source_type) throw new Error('Only confirmed manual transactions can be edited.')
  return { ...data, transactions: data.transactions.map((transaction) => transaction.id === transactionId ? { ...transaction, ...changes } : transaction), transactionRevisions: [{ id: makeId('revision'), transaction_id: transactionId, action: 'edit', previous: { occurred_on: target.occurred_on, amount: target.amount, description: target.description }, changed_at: now }, ...data.transactionRevisions] }
}

export function applyTransactionVoid(data: AppData, transactionId: string, now: string, makeId: (prefix: string) => string): AppData {
  const target = data.transactions.find((transaction) => transaction.id === transactionId)
  if (!target || target.status !== 'confirmed' || target.source_type) throw new Error('Only confirmed manual transactions can be voided.')
  return { ...data, transactions: data.transactions.map((transaction) => transaction.id === transactionId ? { ...transaction, status: 'voided' } : transaction), transactionRevisions: [{ id: makeId('revision'), transaction_id: transactionId, action: 'void', previous: { ...target }, changed_at: now }, ...data.transactionRevisions] }
}

export function applyHistoryVisibility(data: AppData, recordType: 'payment' | 'refund' | 'transaction', recordId: string, visibility: HistoryVisibility): AppData {
  const next = structuredClone(data)
  if (!['visible', 'trash', 'hidden'].includes(visibility)) throw new Error('Invalid history visibility.')
  if (recordType === 'payment') {
    const payment = next.finePayments.find((item) => item.id === recordId)
    if (!payment) throw new Error('Payment history record not found.')
    payment.history_visibility = visibility
    next.transactions = next.transactions.map((transaction) => transaction.source_type === 'fine_payment' && transaction.source_id === recordId ? { ...transaction, history_visibility: visibility } : transaction)
  } else if (recordType === 'refund') {
    const refund = next.fineRefunds.find((item) => item.id === recordId)
    if (!refund) throw new Error('Refund history record not found.')
    refund.history_visibility = visibility
    next.transactions = next.transactions.map((transaction) => transaction.source_type === 'fine_refund' && transaction.source_id === recordId ? { ...transaction, history_visibility: visibility } : transaction)
  } else {
    const transaction = next.transactions.find((item) => item.id === recordId)
    if (!transaction) throw new Error('Transaction history record not found.')
    transaction.history_visibility = visibility
    if (transaction.source_type === 'fine_payment' && transaction.source_id) {
      next.finePayments = next.finePayments.map((payment) => payment.id === transaction.source_id ? { ...payment, history_visibility: visibility } : payment)
    }
    if (transaction.source_type === 'fine_refund' && transaction.source_id) {
      next.fineRefunds = next.fineRefunds.map((refund) => refund.id === transaction.source_id ? { ...refund, history_visibility: visibility } : refund)
    }
  }
  return next
}

export function applyPaymentHistoryVisibilityBulk(data: AppData, recordIds: string[], visibility: HistoryVisibility): AppData {
  return recordIds.reduce((next, recordId) => applyHistoryVisibility(next, 'payment', recordId, visibility), data)
}

export function applyCleaningBoard(data: AppData, weekStart: string, title: string, areas: CleaningArea[], tasks: CleaningTask[]): AppData {
  if (!title.trim()) throw new Error('Cleaning board title is required.')
  if (areas.some((area) => !area.name.trim())) throw new Error('Every cleaning area needs a name.')
  const end = new Date(`${weekStart}T00:00:00Z`); end.setUTCDate(end.getUTCDate() + 6)
  const weekEnd = end.toISOString().slice(0, 10)
  const areaIds = new Set(areas.map((area) => area.id))
  if (tasks.some((task) => !areaIds.has(task.area_id))) throw new Error('A cleaning schedule references a missing area.')
  if (tasks.some((task) => task.scheduled_date < weekStart || task.scheduled_date > weekEnd)) throw new Error('A cleaning schedule is outside the selected week.')
  const changedAreaIds = new Set(areas.map((area) => area.id))
  const changedTaskIds = new Set(tasks.map((task) => task.id))
  return {
    ...data,
    cleaningAreas: [...data.cleaningAreas.filter((area) => !changedAreaIds.has(area.id)), ...structuredClone(areas)],
    cleaningTasks: [...data.cleaningTasks.filter((task) => !changedTaskIds.has(task.id)), ...structuredClone(tasks)],
    cleaningBoardTitles: { ...data.cleaningBoardTitles, [weekStart]: title.trim() },
  }
}

export function applyCleaningTaskToggle(data: AppData, taskId: string, completed: boolean): AppData {
  if (!data.cleaningTasks.some((task) => task.id === taskId && !task.archived)) throw new Error('Cleaning schedule not found.')
  return { ...data, cleaningTasks: data.cleaningTasks.map((task) => task.id === taskId ? { ...task, completed } : task) }
}
