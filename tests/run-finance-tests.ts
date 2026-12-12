import {
  applyAttendance, applyAttendanceClear, applyClearAttendanceDate, applyCurrentBalance,
  applyFinePayment, applyFinePaymentCancel, applyHistoryVisibility, applyMember,
  applyMonthReset, applyTransaction, applyTransactionEdit, applyTransactionVoid,
  deriveFineSummaries, financialSummary, householdMonth,
} from '../src/lib/domain.js'
import type { AppData } from '../src/types.js'

let sequence = 0
const id = (prefix: string) => `${prefix}-${++sequence}`
const check = (actual: unknown, expected: unknown, label: string) => { if (actual !== expected) throw new Error(`${label}: expected ${expected}, got ${actual}`) }
const empty = (): AppData => ({
  members: [], attendance: [], fineSummaries: [], fineCharges: [], fineResets: [], finePayments: [], fineRefunds: [], finePaymentAllocations: [], fineRefundAllocations: [], fineHistoryRevisions: [],
  transactions: [], transactionRevisions: [], inventory: [], shopping: [], notices: [], podiumAnnouncements: [], cleaningAreas: [], cleaningTasks: [], cleaningBoardTitles: {},
  cleaningAnnouncementTitle: '', cleaningAnnouncementBody: '', cleaningAnnouncementUpdatedAt: null, academicAssignments: [], academicCompletions: [], openingBalance: 0, rotationOffset: 0,
  monthResets: [], whereabouts: [], subscriptions: [], morningSession: { start: '10:00', end: '11:00' },
})
const addHousehold = (data: AppData, date: string, direction: 'income' | 'expense', amount: number, description: string) =>
  applyTransaction(data, { occurred_on: date, direction, fund: 'general', amount, category: 'Household', description, note: '' }, id)

// Current attendance never creates/reactivates/voids financial records, including historic ones.
let data = applyMember(empty(), { name: 'New member' }, id)
const member = data.members[0].id
data = applyAttendance(data, member, '2026-12-08', 'absent', '2026-12-08T01:00:00Z', id)
data = applyAttendance(data, member, '2026-12-08', 'absent', '2026-12-08T02:00:00Z', id)
check(data.attendance.length, 1, 'one attendance per date')
check(data.fineCharges.length, 0, 'no automatic fines')
data = applyAttendance(data, member, '2026-12-08', 'personal_leave', '2026-12-08T03:00:00Z', id)
check(data.attendance[0].status, 'personal_leave', 'attendance correction')
data = applyAttendance(data, member, '2026-12-09', 'present', '2026-12-09T01:00:00Z', id)
data = applyAttendanceClear(data, member, '2026-12-08')
data = applyClearAttendanceDate(data, '2026-12-09')
check(data.attendance.length, 0, 'clearing attendance')
check(financialSummary(data).currentBalance, 0, 'attendance never changes cash')

// Existing fine charges and their payments remain authoritative historic data.
data.fineCharges.push({ id: id('historic-charge'), member_id: member, fine_date: '2026-11-30', amount: 5000, paid: 0, outstanding: 5000, voided: false, created_at: '2026-11-30T00:00:00Z', activated_at: '2026-11-30T00:00:00Z' })
data = applyFinePayment(data, member, 5000, 'Historic payment', '2026-11-30T01:00:00Z', '2026-11-30', id)
check(financialSummary(data).currentBalance, 5000, 'historical payment stays in balance')
check(deriveFineSummaries(data)[0].outstanding_fine, 0, 'historical allocation intact')
data = applyAttendance(data, member, '2026-11-30', 'present', '2026-12-08T01:00:00Z', id)
check(data.fineCharges[0].voided, false, 'historical charge unaffected by attendance correction')
const historicPayment = data.finePayments[0].id
data = applyHistoryVisibility(data, 'payment', historicPayment, 'hidden')
check(financialSummary(data).currentBalance, 5000, 'history hiding does not affect balance')
data = applyFinePaymentCancel(data, historicPayment, '2026-12-08T02:00:00Z', id)
check(financialSummary(data).currentBalance, 0, 'historical payment cancellation still affects balance')
check(deriveFineSummaries(data)[0].outstanding_fine, 5000, 'historical charge remains payable')

// Household income and expenses affect the overall balance and selected month's totals.
let ledger = addHousehold(empty(), '2026-12-08', 'income', 50000, 'Contribution')
ledger = addHousehold(ledger, '2026-12-09', 'expense', 12500, 'Kitchen Supplies')
ledger = addHousehold(ledger, '2026-11-30', 'expense', 6800, 'November Water')
check(financialSummary(ledger).currentBalance, 30700, 'overall balance includes all months')
check(householdMonth(ledger, '2026-12-01').income, 50000, 'December income')
check(householdMonth(ledger, '2026-12-01').expenses, 12500, 'December expenses')
check(householdMonth(ledger, '2026-11-01').expenses, 6800, 'previous month preserved')
const expense = ledger.transactions.find((tx) => tx.description === 'Kitchen Supplies')!
ledger = applyTransactionEdit(ledger, expense.id, { occurred_on: '2026-12-09', amount: 10000, description: 'Corrected Supplies', category: 'Groceries', note: 'Receipt' }, '2026-12-10T00:00:00Z', id)
check(financialSummary(ledger).currentBalance, 33200, 'editing expense corrects balance')
check(ledger.transactionRevisions.length, 1, 'edit has audit revision')
ledger = applyTransactionVoid(ledger, expense.id, '2026-12-10T00:01:00Z', id)
check(financialSummary(ledger).currentBalance, 43200, 'void reverses expense')
check(ledger.transactionRevisions.length, 2, 'void has audit revision')

// Reset Month changes only shared visibility; backdated transactions added later appear.
ledger.transactions.filter((tx) => tx.occurred_on.startsWith('2026-12')).forEach((tx) => { tx.created_at = '2026-12-08T00:00:00Z' })
const beforeReset = financialSummary(ledger).currentBalance
ledger = applyMonthReset(ledger, '2026-12-01', '2026-12-10T00:00:00Z')
check(householdMonth(ledger, '2026-12-01').income, 0, 'monthly reset clears visible income')
check(householdMonth(ledger, '2026-12-01').expenses, 0, 'monthly reset clears visible expense')
check(financialSummary(ledger).currentBalance, beforeReset, 'monthly reset preserves overall balance')
check(householdMonth(ledger, '2026-11-01').expenses, 6800, 'monthly reset preserves other months')
ledger = addHousehold(ledger, '2026-12-01', 'income', 3000, 'Backdated contribution')
ledger.transactions[0].created_at = '2026-12-10T00:00:01Z'
check(householdMonth(ledger, '2026-12-01').income, 3000, 'new backdated transaction visible after reset')
ledger = applyCurrentBalance(ledger, 100000, '2026-12-10', id)
check(financialSummary(ledger).currentBalance, 100000, 'balance adjustment exact target')
check(householdMonth(ledger, '2026-12-01').income, 3000, 'balance adjustment excluded from monthly income')
ledger = applyHistoryVisibility(ledger, 'transaction', ledger.transactions.find((tx) => tx.description === 'Backdated contribution')!.id, 'hidden')
check(financialSummary(ledger).currentBalance, 100000, 'history visibility independent from balance')
check(householdMonth(ledger, '2026-12-01').income, 0, 'hidden transaction absent from visible month')
console.log('PASS attendance without fines, historical payments, household ledger, monthly reset, balance adjustment and audit')
