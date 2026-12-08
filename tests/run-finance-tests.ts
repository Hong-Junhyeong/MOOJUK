import {
  applyAttendance,
  applyAttendanceClear,
  applyCleaningBoard,
  applyCleaningAnnouncement,
  applyCleaningTaskToggle,
  applyCurrentBalance,
  applyFinePayment,
  applyFinePaymentCancel,
  applyFinePaymentCorrection,
  applyFineRefund,
  applyFineRefundCancel,
  applyFineReset,
  applyHistoryVisibility,
  applyMember,
  applyOpeningBalance,
  applyPaymentHistoryVisibilityBulk,
  applyTransaction,
  applyTransactionEdit,
  applyTransactionVoid,
  currentPeriodPaid,
  deriveFineSummaries,
  financialSummary,
} from '../src/lib/domain.js'
import type { AppData } from '../src/types.js'

let sequence = 0
const makeId = (prefix: string) => `${prefix}-${++sequence}`
const time = (second: number) => `2026-12-07T00:00:${String(second).padStart(2, '0')}.000Z`

const emptyData = (): AppData => ({
  members: [], attendance: [], fineSummaries: [], fineCharges: [], fineResets: [], finePayments: [], fineRefunds: [], finePaymentAllocations: [], fineRefundAllocations: [], fineHistoryRevisions: [], transactions: [], transactionRevisions: [],
  inventory: [], shopping: [], notices: [], podiumAnnouncements: [], cleaningAreas: [], cleaningTasks: [], cleaningBoardTitles: {}, cleaningAnnouncementTitle: '', cleaningAnnouncementBody: '', cleaningAnnouncementUpdatedAt: null, academicAssignments: [], academicCompletions: [], openingBalance: 0, rotationOffset: 0,
})

const assertEqual = (actual: unknown, expected: unknown, message: string) => {
  if (actual !== expected) throw new Error(`${message}: expected ${expected}, received ${actual}`)
}

const assertThrows = (callback: () => void, message: string) => {
  let threw = false
  try { callback() } catch { threw = true }
  if (!threw) throw new Error(message)
}

const memberSummary = (data: AppData, memberId: string) => deriveFineSummaries(data).find((summary) => summary.member_id === memberId)!

// Test A — new member, one absence, no cash impact.
let a = applyMember(emptyData(), { name: 'New Member' }, makeId)
const aMember = a.members[0].id
assertEqual(memberSummary(a, aMember).accumulated_fine, 0, 'New member receives a zero fine summary')
a = applyAttendance(a, aMember, '2026-12-07', 'absent', time(1), makeId)
assertEqual(memberSummary(a, aMember).accumulated_fine, 5000, 'Test A accumulated fine')
assertEqual(memberSummary(a, aMember).outstanding_fine, 5000, 'Test A unpaid fine')
assertEqual(financialSummary(a).currentBalance, 0, 'Test A balance')

// Test B — repeat absence does not duplicate; leave corrects the charge.
a = applyAttendance(a, aMember, '2026-12-07', 'absent', time(2), makeId)
assertEqual(a.fineCharges.length, 1, 'Test B duplicate fine prevention')
a = applyAttendance(a, aMember, '2026-12-07', 'personal_leave', time(3), makeId)
assertEqual(memberSummary(a, aMember).accumulated_fine, 0, 'Test B corrected accumulated fine')
assertEqual(memberSummary(a, aMember).outstanding_fine, 0, 'Test B corrected unpaid fine')

// Test C — two dates, partial payment, one exact income transaction.
let c = applyMember(emptyData(), { name: 'Payment Member' }, makeId)
const cMember = c.members[0].id
c = applyAttendance(c, cMember, '2026-12-06', 'absent', time(4), makeId)
c = applyAttendance(c, cMember, '2026-12-07', 'absent', time(5), makeId)
assertEqual(memberSummary(c, cMember).accumulated_fine, 10000, 'Test C accumulated fine')
c = applyFinePayment(c, cMember, 5000, 'Partial payment', time(6), '2026-12-07', makeId)
assertEqual(memberSummary(c, cMember).outstanding_fine, 5000, 'Test C unpaid fine')
assertEqual(financialSummary(c).totalIncome, 5000, 'Test C income')
assertEqual(financialSummary(c).currentBalance, 5000, 'Test C balance')
assertEqual(c.transactions.filter((transaction) => transaction.source_type === 'fine_payment').length, 1, 'Test C one payment income')
assertThrows(() => applyFinePayment(c, cMember, 10000, 'Too much', time(7), '2026-12-07', makeId), 'Overpayment must fail')

// Test D — opening balance is separate; editing an expense recalculates totals.
let d = applyOpeningBalance(emptyData(), 100000)
d = applyTransaction(d, { occurred_on: '2026-12-07', direction: 'income', fund: 'general', amount: 20000, category: 'Manual income', description: 'Contribution' }, makeId)
d = applyTransaction(d, { occurred_on: '2026-12-07', direction: 'expense', fund: 'general', amount: 15000, category: 'Manual expense', description: 'Supplies' }, makeId)
assertEqual(financialSummary(d).currentBalance, 105000, 'Test D initial balance')
const expenseId = d.transactions.find((transaction) => transaction.direction === 'expense')!.id
d = applyTransactionEdit(d, expenseId, { occurred_on: '2026-12-07', amount: 10000, description: 'Corrected supplies' }, time(8), makeId)
assertEqual(financialSummary(d).currentBalance, 110000, 'Test D corrected balance')
assertEqual(financialSummary(d).totalIncome, 20000, 'Opening balance excluded from income')
assertEqual(d.transactionRevisions.length, 1, 'Transaction edit audit history')

// Test E — reset changes only the accumulation boundary, not debt or cash.
let e = applyMember(emptyData(), { name: 'Reset Member' }, makeId)
const eMember = e.members[0].id
e = applyAttendance(e, eMember, '2026-12-05', 'absent', time(9), makeId)
e = applyAttendance(e, eMember, '2026-12-06', 'absent', time(10), makeId)
const balanceBeforeReset = financialSummary(e).currentBalance
e = applyFineReset(e, undefined, time(11), '2026-12-07', makeId)
assertEqual(memberSummary(e, eMember).accumulated_fine, 0, 'Test E reset accumulated fine')
assertEqual(memberSummary(e, eMember).outstanding_fine, 10000, 'Test E preserves unpaid debt')
assertEqual(financialSummary(e).currentBalance, balanceBeforeReset, 'Test E preserves cash')
e = applyAttendance(e, eMember, '2026-12-07', 'absent', time(12), makeId)
assertEqual(memberSummary(e, eMember).accumulated_fine, 5000, 'Test E new accumulation period')
assertEqual(memberSummary(e, eMember).outstanding_fine, 15000, 'Test E total unpaid debt')

// Paid fine correction exposes an explicit refund and preserves history.
let refund = applyMember(emptyData(), { name: 'Refund Member' }, makeId)
const refundMember = refund.members[0].id
refund = applyAttendance(refund, refundMember, '2026-12-07', 'absent', time(13), makeId)
refund = applyFinePayment(refund, refundMember, 5000, 'Paid', time(14), '2026-12-07', makeId)
refund = applyAttendance(refund, refundMember, '2026-12-07', 'present', time(15), makeId)
assertEqual(memberSummary(refund, refundMember).refundable_fine, 5000, 'Corrected paid fine becomes refundable')
refund = applyFineRefund(refund, refundMember, 5000, 'Attendance correction', time(16), '2026-12-07', makeId)
assertEqual(memberSummary(refund, refundMember).refundable_fine, 0, 'Refund clears adjustment')
assertEqual(financialSummary(refund).currentBalance, 0, 'Refund reverses cash effect')
assertEqual(refund.finePayments.length, 1, 'Payment history preserved')
assertEqual(refund.fineRefunds.length, 1, 'Refund history preserved')

// Revision Test A — cancelling an incorrect payment atomically restores debt and cash.
let cancelPayment = applyMember(emptyData(), { name: 'Incorrect Payment Member' }, makeId)
const cancelMember = cancelPayment.members[0].id
cancelPayment = applyAttendance(cancelPayment, cancelMember, '2026-12-07', 'absent', time(17), makeId)
cancelPayment = applyFinePayment(cancelPayment, cancelMember, 5000, 'Wrong entry', time(18), '2026-12-07', makeId)
const wrongPaymentId = cancelPayment.finePayments[0].id
assertEqual(financialSummary(cancelPayment).currentBalance, 5000, 'Revision A payment increases balance')
cancelPayment = applyFinePaymentCancel(cancelPayment, wrongPaymentId, time(19), makeId)
assertEqual(financialSummary(cancelPayment).currentBalance, 0, 'Revision A cancellation reverses balance')
assertEqual(memberSummary(cancelPayment, cancelMember).outstanding_fine, 5000, 'Revision A cancellation restores debt')
assertEqual(cancelPayment.transactions.find((transaction) => transaction.source_id === wrongPaymentId)?.status, 'voided', 'Revision A linked income voided')

// Multiple partial payments can be selected and cancelled independently.
let multiple = applyMember(emptyData(), { name: 'Multiple Payment Member' }, makeId)
const multipleMember = multiple.members[0].id
multiple = applyAttendance(multiple, multipleMember, '2026-12-06', 'absent', time(19), makeId)
multiple = applyAttendance(multiple, multipleMember, '2026-12-07', 'absent', time(20), makeId)
multiple = applyFinePayment(multiple, multipleMember, 3000, 'First partial', time(21), '2026-12-07', makeId)
const firstPartialId = multiple.finePayments[0].id
multiple = applyFinePayment(multiple, multipleMember, 4000, 'Second partial', time(22), '2026-12-07', makeId)
multiple = applyFinePaymentCancel(multiple, firstPartialId, time(23), makeId)
assertEqual(financialSummary(multiple).currentBalance, 4000, 'Specific partial cancellation preserves the other payment')
assertEqual(memberSummary(multiple, multipleMember).outstanding_fine, 6000, 'Specific partial cancellation restores only its allocation')
assertThrows(() => applyFinePaymentCancel(multiple, firstPartialId, time(24), makeId), 'Duplicate cancellation must fail')

// Payment correction is a cancellation and replacement, never an in-place allocation edit.
cancelPayment = applyFinePayment(cancelPayment, cancelMember, 5000, 'Original', time(20), '2026-12-07', makeId)
const originalPayment = cancelPayment.finePayments[0]
cancelPayment = applyFinePaymentCorrection(cancelPayment, originalPayment.id, 3000, 'Corrected amount', time(21), '2026-12-07', makeId)
assertEqual(memberSummary(cancelPayment, cancelMember).outstanding_fine, 2000, 'Payment correction recalculates debt')
assertEqual(financialSummary(cancelPayment).currentBalance, 3000, 'Payment correction recalculates cash')

// Revision Test B — clearing attendance voids its fine and preserves a paid correction workflow.
let clear = applyMember(emptyData(), { name: 'Clear Member' }, makeId)
const clearMember = clear.members[0].id
clear = applyAttendance(clear, clearMember, '2026-12-07', 'absent', time(22), makeId)
clear = applyAttendanceClear(clear, clearMember, '2026-12-07')
assertEqual(clear.attendance.length, 0, 'Revision B attendance cleared')
assertEqual(memberSummary(clear, clearMember).accumulated_fine, 0, 'Revision B accumulated fine cleared')
assertEqual(memberSummary(clear, clearMember).outstanding_fine, 0, 'Revision B unpaid fine cleared')

// Revision Test C — manual transaction edits and audited voids update totals.
let tx = applyTransaction(emptyData(), { occurred_on: '2026-12-07', direction: 'income', fund: 'general', amount: 20000, category: 'Manual income', description: 'Income' }, makeId)
tx = applyTransaction(tx, { occurred_on: '2026-12-07', direction: 'expense', fund: 'general', amount: 15000, category: 'Manual expense', description: 'Expense' }, makeId)
const incomeTx = tx.transactions.find((item) => item.direction === 'income')!
const expenseTx = tx.transactions.find((item) => item.direction === 'expense')!
tx = applyTransactionEdit(tx, incomeTx.id, { occurred_on: incomeTx.occurred_on, amount: 25000, description: 'Edited income' }, time(23), makeId)
tx = applyTransactionEdit(tx, expenseTx.id, { occurred_on: expenseTx.occurred_on, amount: 10000, description: 'Edited expense' }, time(24), makeId)
assertEqual(financialSummary(tx).currentBalance, 15000, 'Revision C edited balance')
tx = applyTransactionVoid(tx, incomeTx.id, time(25), makeId)
tx = applyTransactionVoid(tx, expenseTx.id, time(26), makeId)
assertEqual(financialSummary(tx).currentBalance, 0, 'Revision C voided balance')

// History visibility never changes financial validity, allocations, or totals.
let visibility = applyMember(emptyData(), { name: 'History Member' }, makeId)
const visibilityMember = visibility.members[0].id
visibility = applyAttendance(visibility, visibilityMember, '2026-12-07', 'absent', time(27), makeId)
visibility = applyFinePayment(visibility, visibilityMember, 5000, 'Paid', time(28), '2026-12-07', makeId)
const visibilityPaymentId = visibility.finePayments[0].id
const linkedVisibilityTransaction = visibility.transactions.find((item) => item.source_id === visibilityPaymentId)!
assertEqual(financialSummary(visibility).currentBalance, 5000, 'History workflow initial balance')
visibility = applyPaymentHistoryVisibilityBulk(visibility, [visibilityPaymentId], 'trash')
assertEqual(visibility.finePayments[0].history_visibility, 'trash', 'Payment moved to Trash')
assertEqual(visibility.transactions.find((item) => item.id === linkedVisibilityTransaction.id)?.history_visibility, 'trash', 'Linked transaction moved with payment')
assertEqual(financialSummary(visibility).currentBalance, 5000, 'Delete History preserves balance')
assertEqual(memberSummary(visibility, visibilityMember).outstanding_fine, 0, 'Delete History preserves payment allocation')
visibility = applyPaymentHistoryVisibilityBulk(visibility, [visibilityPaymentId], 'visible')
assertEqual(financialSummary(visibility).totalIncome, 5000, 'Restore creates no duplicate income')
visibility = applyPaymentHistoryVisibilityBulk(visibility, [visibilityPaymentId], 'hidden')
assertEqual(financialSummary(visibility).currentBalance, 5000, 'Permanent hide preserves balance')
visibility = applyFinePaymentCancel(visibility, visibilityPaymentId, time(29), makeId)
assertEqual(financialSummary(visibility).currentBalance, 0, 'Cancellation remains available after history is hidden')
assertEqual(memberSummary(visibility, visibilityMember).outstanding_fine, 5000, 'Cancellation restores unpaid fine after history is hidden')

// Normal income and expense history visibility is independent from totals.
let transactionHistory = applyTransaction(emptyData(), { occurred_on: '2026-12-07', direction: 'income', fund: 'general', amount: 20000, category: 'Manual income', description: 'Income history' }, makeId)
transactionHistory = applyTransaction(transactionHistory, { occurred_on: '2026-12-07', direction: 'expense', fund: 'general', amount: 7000, category: 'Manual expense', description: 'Expense history' }, makeId)
const historyBalance = financialSummary(transactionHistory).currentBalance
for (const transaction of [...transactionHistory.transactions]) transactionHistory = applyHistoryVisibility(transactionHistory, 'transaction', transaction.id, 'trash')
assertEqual(financialSummary(transactionHistory).currentBalance, historyBalance, 'Transaction Delete History preserves totals')
for (const transaction of [...transactionHistory.transactions]) transactionHistory = applyHistoryVisibility(transactionHistory, 'transaction', transaction.id, 'visible')
assertEqual(financialSummary(transactionHistory).currentBalance, historyBalance, 'Transaction Restore preserves totals')
for (const transaction of [...transactionHistory.transactions]) transactionHistory = applyHistoryVisibility(transactionHistory, 'transaction', transaction.id, 'hidden')
assertEqual(financialSummary(transactionHistory).currentBalance, historyBalance, 'Transaction permanent hide preserves totals')

// Refund cancellation reverses the linked expense and restores refundable amount.
let cancelRefund = applyMember(emptyData(), { name: 'Refund Cancel Member' }, makeId)
const cancelRefundMember = cancelRefund.members[0].id
cancelRefund = applyAttendance(cancelRefund, cancelRefundMember, '2026-12-07', 'absent', time(29), makeId)
cancelRefund = applyFinePayment(cancelRefund, cancelRefundMember, 5000, 'Paid', time(30), '2026-12-07', makeId)
cancelRefund = applyAttendanceClear(cancelRefund, cancelRefundMember, '2026-12-07')
cancelRefund = applyFineRefund(cancelRefund, cancelRefundMember, 5000, 'Refunded', time(31), '2026-12-07', makeId)
const refundId = cancelRefund.fineRefunds[0].id
cancelRefund = applyFineRefundCancel(cancelRefund, refundId, time(32), makeId)
assertEqual(memberSummary(cancelRefund, cancelRefundMember).refundable_fine, 5000, 'Cancelled refund restores refund due')
assertEqual(financialSummary(cancelRefund).currentBalance, 5000, 'Cancelled refund reverses refund expense')

// Cleaning Board — one weekly board, multiple members, edits, completion and soft removal.
const cleaningAreas = [
  { id: 'area-1', name: 'Canteen', instructions: '', archived: false, sort_order: 0 },
  { id: 'area-2', name: 'Bathroom', instructions: 'Check supplies', archived: false, sort_order: 1 },
]
const cleaningTasks = [{ id: 'task-1', area_id: 'area-1', scheduled_date: '2026-12-08', member_ids: ['member-1', 'member-2'], completed: false, notes: 'Morning', archived: false }]
let cleaning = applyCleaningBoard(emptyData(), '2026-12-07', 'Cleaning for the 2nd week of December', cleaningAreas, cleaningTasks)
assertEqual(cleaning.cleaningAreas.length, 2, 'Cleaning Board keeps all areas in one dataset')
assertEqual(cleaning.cleaningTasks[0].member_ids.length, 2, 'Cleaning Board supports multiple members')
cleaning = applyCleaningTaskToggle(cleaning, 'task-1', true)
assertEqual(cleaning.cleaningTasks[0].completed, true, 'Cleaning completion persists')
cleaning = applyCleaningBoard(cleaning, '2026-12-07', 'Updated cleaning board', cleaningAreas, [{ ...cleaning.cleaningTasks[0], notes: 'Updated note', archived: true }])
assertEqual(cleaning.cleaningTasks[0].archived, true, 'Cleaning schedule removal is soft archived')
assertEqual(cleaning.cleaningBoardTitles['2026-12-07'], 'Updated cleaning board', 'Cleaning Board title persists per week')
assertThrows(() => applyCleaningBoard(cleaning, '2026-12-07', 'Invalid', cleaningAreas, [{ ...cleaningTasks[0], scheduled_date: '2026-12-20' }]), 'Out-of-week cleaning schedule must fail')

// Simplified Finance — direct balance target remains compatible with payments and cancellations.
let adjusted = applyMember(emptyData(), { name: 'Balance Member' }, makeId)
const adjustedMember = adjusted.members[0].id
adjusted = applyAttendance(adjusted, adjustedMember, '2026-12-08', 'absent', time(33), makeId)
adjusted = applyCurrentBalance(adjusted, 15000, '2026-12-08', makeId)
adjusted = applyFinePayment(adjusted, adjustedMember, 5000, 'Paid', time(34), '2026-12-08', makeId)
assertEqual(financialSummary(adjusted).currentBalance, 20000, 'Payment increases adjusted balance')
adjusted = applyCurrentBalance(adjusted, 30000, '2026-12-08', makeId)
assertEqual(financialSummary(adjusted).currentBalance, 30000, 'Direct balance adjustment reaches exact target')
const adjustedPayment = adjusted.finePayments.find((payment) => payment.status === 'confirmed')!
adjusted = applyFinePaymentCancel(adjusted, adjustedPayment.id, time(35), makeId)
assertEqual(financialSummary(adjusted).currentBalance, 25000, 'Payment cancellation affects adjusted balance normally')
assertEqual(memberSummary(adjusted, adjustedMember).outstanding_fine, 5000, 'Payment cancellation restores unpaid fine after adjustment')

let paidReset = applyMember(emptyData(), { name: 'Paid Reset Member' }, makeId)
const paidResetMember = paidReset.members[0].id
paidReset = applyAttendance(paidReset, paidResetMember, '2026-12-08', 'absent', time(36), makeId)
paidReset = applyFinePayment(paidReset, paidResetMember, 5000, 'Paid', time(37), '2026-12-08', makeId)
const paidResetBalance = financialSummary(paidReset).currentBalance
paidReset = applyFineReset(paidReset, paidResetMember, time(38), '2026-12-08', makeId)
assertEqual(currentPeriodPaid(paidReset, paidResetMember), 0, 'Individual reset clears current-period paid display')
assertEqual(financialSummary(paidReset).currentBalance, paidResetBalance, 'Individual reset preserves actual balance')
assertEqual(memberSummary(paidReset, paidResetMember).outstanding_fine, 0, 'Individual reset preserves payment allocation')

const announcement = applyCleaningAnnouncement(emptyData(), 'Cleaning Notice', '**Canteen**\n- Member 1')
assertEqual(announcement.cleaningAnnouncementTitle, 'Cleaning Notice', 'Cleaning announcement title persists')
assertEqual(announcement.cleaningAnnouncementBody, '**Canteen**\n- Member 1', 'Cleaning announcement body persists')

// Deactivation does not remove authoritative records.
refund.members[0].active = false
assertEqual(memberSummary(refund, refundMember).member_id, refundMember, 'Inactive member history retained')

console.log('PASS Test A: new member absence and zero cash impact')
console.log('PASS Test B: duplicate prevention and attendance correction')
console.log('PASS Test C: partial payment and exactly-once income')
console.log('PASS Test D: opening balance and transaction edit')
console.log('PASS Test E: persistent reset boundary')
console.log('PASS Paid-fine correction and refund workflow')
console.log('PASS New and inactive member consistency')
console.log('PASS Revision Test A: atomic payment cancellation and correction')
console.log('PASS Multiple partial payment selection and duplicate-cancellation prevention')
console.log('PASS Revision Test B: attendance clearing')
console.log('PASS Revision Test C: transaction history management')
console.log('PASS Revision Test D: payment history visibility is financially neutral')
console.log('PASS Transaction history visibility is financially neutral')
console.log('PASS Refund cancellation workflow')
console.log('PASS Cleaning Board editing, multi-member assignment, completion and soft removal')
console.log('PASS Direct balance adjustment with subsequent payment cancellation')
console.log('PASS Free-form cleaning announcement persistence')
