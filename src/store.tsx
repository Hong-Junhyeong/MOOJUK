import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AcademicAssignment, AppData, AttendanceStatus, CleaningArea, CleaningTask, Department, FinePayment, FineRefund, HistoryVisibility, HouseholdMonth, InventoryItem, Member, Notice, PodiumAnnouncement, Profile, ShoppingItem, Transaction } from './types'
import { demoData } from './lib/demo'
import { demoMode, supabase } from './lib/supabase'
import { addDays, seoulDate } from './lib/date'
import { applyAttendance, applyAttendanceClear, applyCleaningAnnouncement, applyCleaningBoard, applyCleaningTaskToggle, applyClearAttendanceDate, applyCurrentBalance, applyFinePayment, applyFinePaymentCancel, applyFinePaymentCorrection, applyFineRefund, applyFineRefundCancel, applyFineRefundCorrection, applyFineReset, applyHistoryVisibility, applyMember, applyMonthReset, applyOpeningBalance, applyPaymentHistoryVisibilityBulk, applyTransaction, applyTransactionEdit, applyTransactionVoid, householdMonth, withFineSummaries } from './lib/domain'

type NewTransaction = Omit<Transaction, 'id' | 'status' | 'history_visibility'>
type NewShopping = Omit<ShoppingItem, 'id' | 'status'>

interface StoreValue {
  data: AppData
  profile: Profile
  loading: boolean
  ready: boolean
  error: string | null
  canManage: (department: Department) => boolean
  refresh: () => Promise<void>
  setAttendance: (memberId: string, date: string, status: AttendanceStatus) => Promise<void>
  clearAttendance: (memberId: string, date: string) => Promise<void>
  clearAttendanceDate: (date: string) => Promise<void>
  setAllPresent: (date: string) => Promise<void>
  saveMember: (member: Partial<Member> & { name: string }) => Promise<void>
  setMemberActive: (id: string, active: boolean) => Promise<void>
  resetFines: (memberId?: string) => Promise<void>
  recordFinePayment: (memberId: string, amount: number, note: string) => Promise<void>
  recordFineRefund: (memberId: string, amount: number, note: string) => Promise<void>
  correctFinePayment: (payment: FinePayment, amount: number, note: string) => Promise<void>
  cancelFinePayment: (id: string) => Promise<void>
  correctFineRefund: (refund: FineRefund, amount: number, note: string) => Promise<void>
  cancelFineRefund: (id: string) => Promise<void>
  setHistoryVisibility: (recordType: 'payment' | 'refund' | 'transaction', id: string, visibility: HistoryVisibility) => Promise<void>
  setPaymentHistoryVisibilityBulk: (ids: string[], visibility: HistoryVisibility) => Promise<void>
  addTransaction: (tx: NewTransaction) => Promise<void>
  updateTransaction: (id: string, changes: Pick<Transaction, 'occurred_on' | 'amount' | 'description'>) => Promise<void>
  voidTransaction: (id: string) => Promise<void>
  saveInventory: (item: Partial<InventoryItem> & { name: string; category: string; unit: string }) => Promise<void>
  adjustInventory: (id: string, quantity: number) => Promise<void>
  archiveInventory: (id: string, archived: boolean) => Promise<void>
  addShopping: (item: NewShopping) => Promise<void>
  setShoppingStatus: (id: string, status: ShoppingItem['status']) => Promise<void>
  completePurchase: (id: string, actualPrice: number, fund: 'general' | 'rice') => Promise<void>
  removeShopping: (id: string) => Promise<void>
  saveNotice: (notice: Partial<Notice> & { title: string; body: string }) => Promise<void>
  archiveNotice: (id: string, archived: boolean) => Promise<void>
  savePodium: (announcement: PodiumAnnouncement) => Promise<void>
  saveCleaningBoard: (weekStart: string, title: string, areas: CleaningArea[], tasks: CleaningTask[]) => Promise<void>
  toggleCleaningTask: (id: string, completed: boolean) => Promise<void>
  saveCleaningAnnouncement: (title: string, body: string) => Promise<void>
  saveAcademic: (assignment: AcademicAssignment) => Promise<void>
  toggleAcademicCompletion: (assignmentId: string, memberId: string, completed: boolean) => Promise<void>
  setRotationOffset: (offset: number) => Promise<void>
  setOpeningBalance: (amount: number) => Promise<void>
  setCurrentBalance: (amount: number) => Promise<void>
  getHouseholdMonth: (month: string) => Promise<HouseholdMonth>
  addHouseholdTransaction: (tx: Pick<Transaction, 'occurred_on' | 'direction' | 'amount' | 'description' | 'category' | 'note'>) => Promise<void>
  editHouseholdTransaction: (id: string, tx: Pick<Transaction, 'occurred_on' | 'amount' | 'description' | 'category' | 'note'>) => Promise<void>
  resetHouseholdMonth: (month: string) => Promise<void>
  setMyWhereabouts: (location: string, activity: string) => Promise<void>
  clearMyWhereabouts: () => Promise<void>
  manageSubscription: (action: 'add' | 'rename' | 'delete' | 'toggle' | 'link', participantId?: string | null, profileId?: string | null, name?: string, subscribed?: boolean) => Promise<void>
  setAcademicActive: (id: string, active: boolean) => Promise<void>
  setMorningSession: (start: string, end: string) => Promise<void>
}

const StoreContext = createContext<StoreValue | null>(null)
const cloneDemo = () => structuredClone(demoData)
const id = (prefix: string) => `${prefix}-${crypto.randomUUID()}`
let logicalClock = 0
const nowIso = () => new Date(Date.now() + logicalClock++).toISOString()

export function StoreProvider({ children, profile }: { children: ReactNode; profile: Profile }) {
  const [data, setData] = useState<AppData>(cloneDemo)
  const [loading, setLoading] = useState(!demoMode)
  const [error, setError] = useState<string | null>(null)
  const initiallyLoaded = useRef(false)
  const refreshTimer = useRef<number | null>(null)
  const refreshVersion = useRef(0)
  const isDemo = demoMode || !supabase

  const canManage = useCallback((department: Department) => profile.role === 'administrator' || profile.permissions.includes(department), [profile])

  const refresh = useCallback(async () => {
    if (isDemo || !supabase) { setLoading(false); return }
    const version = ++refreshVersion.current
    if (!initiallyLoaded.current) setLoading(true)
    setError(null)
    const [members, attendance, fines, charges, resets, payments, refunds, paymentAllocations, refundAllocations, fineRevisions, transactions, revisions, inventory, shopping, notices, podium, areas, tasks, assignments, completions, settings, balance, monthResets, whereabouts, subscriptions] = await Promise.all([
      supabase.from('members').select('*').order('name'),
      supabase.from('attendance').select('*').is('cleared_at', null).order('attendance_date', { ascending: false }).limit(5000),
      supabase.from('member_fine_summary').select('*'),
      supabase.from('fine_charge_summary').select('*').order('fine_date', { ascending: false }),
      supabase.from('fine_resets').select('id,member_id,effective_date,created_at').order('created_at', { ascending: false }),
      canManage('finance') || canManage('attendance') ? supabase.from('fine_payments').select('id,member_id,amount,note,received_at,status,history_visibility,voided_at').order('received_at', { ascending: false }) : Promise.resolve({ data: [], error: null }),
      canManage('finance') || canManage('attendance') ? supabase.from('fine_payment_refunds').select('id,member_id,amount,note,refunded_at,status,history_visibility,voided_at').order('refunded_at', { ascending: false }) : Promise.resolve({ data: [], error: null }),
      canManage('finance') || canManage('attendance') ? supabase.from('fine_payment_allocations').select('*') : Promise.resolve({ data: [], error: null }),
      canManage('finance') || canManage('attendance') ? supabase.from('fine_refund_allocations').select('*') : Promise.resolve({ data: [], error: null }),
      canManage('finance') || canManage('attendance') ? supabase.from('fine_history_revisions').select('id,record_type,record_id,action,previous,changed_at').order('changed_at', { ascending: false }) : Promise.resolve({ data: [], error: null }),
      supabase.from('finance_transactions').select('*').order('occurred_on', { ascending: false }),
      canManage('finance') ? supabase.from('finance_transaction_revisions').select('id,transaction_id,action,previous,changed_at').order('changed_at', { ascending: false }).limit(500) : Promise.resolve({ data: [], error: null }),
      supabase.from('inventory_items').select('*').order('name'),
      supabase.from('shopping_requests').select('*').order('created_at', { ascending: false }),
      supabase.from('notices').select('*').order('created_at', { ascending: false }),
      supabase.from('podium_announcements').select('*').order('created_at', { ascending: false }),
      supabase.from('cleaning_areas').select('*').order('sort_order'),
      supabase.from('cleaning_tasks').select('*, cleaning_task_members(member_id)').order('scheduled_date', { ascending: false }),
      supabase.from('academic_assignments').select('*').order('created_at', { ascending: false }),
      supabase.from('academic_completions').select('*'),
      supabase.from('app_settings').select('*'),
      supabase.rpc('get_operating_balance'),
      supabase.from('finance_month_resets').select('month_start,cutoff_at'),
      supabase.rpc('list_current_whereabouts'),
      supabase.rpc('list_economist_subscriptions'),
    ])
    if (version !== refreshVersion.current) return
    const failed = [members, attendance, fines, charges, resets, payments, refunds, paymentAllocations, refundAllocations, fineRevisions, transactions, revisions, inventory, shopping, notices, podium, areas, tasks, assignments, completions, settings, balance, monthResets, whereabouts, subscriptions].find((r) => r.error)
    if (failed?.error) { setError(failed.error.message); setLoading(false); return }
    const settingMap = Object.fromEntries((settings.data ?? []).map((s: any) => [s.key, s.value]))
    setData({
      members: members.data ?? [], attendance: attendance.data ?? [], fineSummaries: (fines.data ?? []).map((x: any) => ({ ...x, accumulated_fine: Number(x.accumulated_fine), outstanding_fine: Number(x.outstanding_fine), refundable_fine: Number(x.refundable_fine ?? 0) })),
      fineCharges: (charges.data ?? []).map((x: any) => ({ ...x, amount: Number(x.amount), paid: Number(x.paid), outstanding: Number(x.outstanding), created_at: x.created_at, activated_at: x.activated_at ?? x.created_at })),
      fineResets: resets.data ?? [],
      finePayments: (payments.data ?? []).map((x: any) => ({ ...x, amount: Number(x.amount), history_visibility: x.history_visibility ?? 'visible' })),
      fineRefunds: (refunds.data ?? []).map((x: any) => ({ ...x, amount: Number(x.amount), history_visibility: x.history_visibility ?? 'visible' })),
      finePaymentAllocations: (paymentAllocations.data ?? []).map((x: any) => ({ ...x, amount: Number(x.amount) })),
      fineRefundAllocations: (refundAllocations.data ?? []).map((x: any) => ({ ...x, amount: Number(x.amount) })),
      fineHistoryRevisions: fineRevisions.data ?? [],
      transactions: (transactions.data ?? []).map((x: any) => ({ ...x, amount: Number(x.amount), history_visibility: x.history_visibility ?? 'visible' })), transactionRevisions: revisions.data ?? [], inventory: (inventory.data ?? []).map((x: any) => ({ ...x, quantity: Number(x.quantity), minimum_stock: Number(x.minimum_stock) })),
      shopping: (shopping.data ?? []).map((x: any) => ({ ...x, requested_quantity: Number(x.requested_quantity), estimated_price: Number(x.estimated_price), actual_price: x.actual_price == null ? null : Number(x.actual_price) })),
      notices: notices.data ?? [], podiumAnnouncements: (podium.data ?? []).map((x: any) => ({ ...x, dates: x.presentation_dates ?? [], kor_articles: x.kor_articles ?? [] })), cleaningAreas: (areas.data ?? []).map((x: any) => ({ ...x, sort_order: Number(x.sort_order ?? 0) })),
      cleaningTasks: (tasks.data ?? []).map((x: any) => ({ ...x, notes: x.notes ?? '', archived: Boolean(x.archived_at), member_ids: x.cleaning_task_members?.map((m: any) => m.member_id) ?? [] })), cleaningBoardTitles: Object.fromEntries(Object.entries(settingMap).filter(([key]) => key.startsWith('cleaning_board_title:')).map(([key, value]) => [key.slice('cleaning_board_title:'.length), String(value ?? '')])), cleaningAnnouncementTitle: String(settingMap.cleaning_announcement_title ?? ''), cleaningAnnouncementBody: String(settingMap.cleaning_announcement_body ?? ''), cleaningAnnouncementUpdatedAt: (settings.data ?? []).find((setting: any) => setting.key === 'cleaning_announcement_body')?.updated_at ?? null, academicAssignments: assignments.data ?? [], academicCompletions: completions.data ?? [],
      openingBalance: Number(settingMap.opening_balance ?? 0), rotationOffset: Number(settingMap.rotation_offset ?? 0),
      operatingBalance: Number(balance.data), monthResets: monthResets.data ?? [], whereabouts: whereabouts.data ?? [], subscriptions: subscriptions.data ?? [],
      morningSession: { start: String(settingMap.morning_session_time?.start ?? '10:00'), end: String(settingMap.morning_session_time?.end ?? '11:00') },
    })
    initiallyLoaded.current = true
    setLoading(false)
  }, [isDemo, canManage])

  useEffect(() => { void refresh() }, [refresh])
  useEffect(() => {
    let timer: number
    const schedule = () => {
      const next = new Date(`${addDays(seoulDate(), 1)}T00:00:00+09:00`).getTime()
      timer = window.setTimeout(() => { if (isDemo) setData((current) => ({ ...current, whereabouts: current.whereabouts.map((entry) => ({ ...entry, location: null, activity: null, updated_at: null })) })); else void refresh(); schedule() }, Math.max(1000, next - Date.now() + 150))
    }
    schedule()
    return () => window.clearTimeout(timer)
  }, [isDemo, refresh])
  useEffect(() => {
    if (isDemo || !supabase) return
    const client = supabase
    const requestRefresh = () => {
      if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current)
      refreshTimer.current = window.setTimeout(() => void refresh(), 200)
    }
    const channel = client.channel('moojuk-live').on('postgres_changes', { event: '*', schema: 'public' }, requestRefresh).subscribe()
    const onVisible = () => { if (document.visibilityState === 'visible') requestRefresh() }
    window.addEventListener('online', requestRefresh); window.addEventListener('focus', requestRefresh); document.addEventListener('visibilitychange', onVisible)
    return () => { if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current); window.removeEventListener('online', requestRefresh); window.removeEventListener('focus', requestRefresh); document.removeEventListener('visibilitychange', onVisible); void client.removeChannel(channel) }
  }, [isDemo, refresh])

  const ensureOnline = () => {
    if (!isDemo && typeof navigator !== 'undefined' && !navigator.onLine) throw new Error('You are offline. Reconnect before changing shared data.')
  }

  const run = async (demoAction: () => void, liveAction: () => PromiseLike<{ error: { message: string } | null }>) => {
    setError(null)
    if (isDemo) { demoAction(); return }
    ensureOnline()
    const result = await liveAction()
    if (result.error) { setError(result.error.message); throw new Error(result.error.message) }
    await refresh()
  }

  const runState = async (demoAction: (current: AppData) => AppData, liveAction: () => PromiseLike<{ error: { message: string } | null }>) => {
    setError(null)
    if (isDemo) {
      try { setData(demoAction(data)) }
      catch (problem) { const message = problem instanceof Error ? problem.message : 'The operation failed.'; setError(message); throw problem }
      return
    }
    ensureOnline()
    const result = await liveAction()
    if (result.error) { setError(result.error.message); throw new Error(result.error.message) }
    await refresh()
  }

  const setAttendance = (memberId: string, date: string, status: AttendanceStatus) => runState((current) => applyAttendance(current, memberId, date, status, nowIso(), id), () => supabase!.rpc('set_attendance_status', { p_member_id: memberId, p_attendance_date: date, p_status: status }))
  const clearAttendance = (memberId: string, date: string) => runState((current) => applyAttendanceClear(current, memberId, date), () => supabase!.rpc('clear_attendance', { p_member_id: memberId, p_attendance_date: date }))
  const clearAttendanceDate = (date: string) => runState((current) => applyClearAttendanceDate(current, date), () => supabase!.rpc('clear_attendance_date', { p_attendance_date: date }))

  const setAllPresent = async (date: string) => {
    if (isDemo) {
      await runState((current) => current.members.filter((member) => member.active).reduce((next, member) => applyAttendance(next, member.id, date, 'present', nowIso(), id), current), () => Promise.resolve({ error: null }))
      return
    }
    ensureOnline()
    const result = await supabase!.rpc('set_all_present', { p_attendance_date: date }); if (result.error) { setError(result.error.message); throw new Error(result.error.message) }; await refresh()
  }

  const saveMember = (member: Partial<Member> & { name: string }) => runState((current) => applyMember(current, member, id), () => member.id ? supabase!.from('members').update({ name: member.name, room: member.room }).eq('id', member.id) : supabase!.from('members').insert({ name: member.name, room: member.room }))
  const setMemberActive = (memberId: string, active: boolean) => runState((current) => withFineSummaries({ ...current, members: current.members.map((member) => member.id === memberId ? { ...member, active } : member) }), () => supabase!.from('members').update({ active }).eq('id', memberId))
  const resetFines = (memberId?: string) => runState((current) => applyFineReset(current, memberId, nowIso(), seoulDate(), id), () => supabase!.rpc('reset_accumulated_fines', { p_member_id: memberId ?? null }))

  const recordFinePayment = (memberId: string, amount: number, note: string) => runState((current) => applyFinePayment(current, memberId, amount, note, nowIso(), seoulDate(), id), () => supabase!.rpc('record_fine_payment', { p_member_id: memberId, p_amount: amount, p_note: note, p_idempotency_key: crypto.randomUUID() }))
  const recordFineRefund = (memberId: string, amount: number, note: string) => runState((current) => applyFineRefund(current, memberId, amount, note, nowIso(), seoulDate(), id), () => supabase!.rpc('record_fine_refund', { p_member_id: memberId, p_amount: amount, p_note: note, p_idempotency_key: crypto.randomUUID() }))
  const correctFinePayment = (payment: FinePayment, amount: number, note: string) => runState((current) => applyFinePaymentCorrection(current, payment.id, amount, note, nowIso(), seoulDate(), id), () => supabase!.rpc('correct_fine_payment', { p_payment_id: payment.id, p_amount: amount, p_note: note, p_idempotency_key: crypto.randomUUID() }))
  const cancelFinePayment = (paymentId: string) => runState((current) => applyFinePaymentCancel(current, paymentId, nowIso(), id), () => supabase!.rpc('cancel_fine_payment', { p_payment_id: paymentId }))
  const correctFineRefund = (refund: FineRefund, amount: number, note: string) => runState((current) => applyFineRefundCorrection(current, refund.id, amount, note, nowIso(), seoulDate(), id), () => supabase!.rpc('correct_fine_refund', { p_refund_id: refund.id, p_amount: amount, p_note: note, p_idempotency_key: crypto.randomUUID() }))
  const cancelFineRefund = (refundId: string) => runState((current) => applyFineRefundCancel(current, refundId, nowIso(), id), () => supabase!.rpc('cancel_fine_refund', { p_refund_id: refundId }))
  const setHistoryVisibility = (recordType: 'payment' | 'refund' | 'transaction', recordId: string, visibility: HistoryVisibility) => runState((current) => applyHistoryVisibility(current, recordType, recordId, visibility), () => supabase!.rpc('set_financial_history_visibility', { p_record_type: recordType, p_record_id: recordId, p_visibility: visibility }))
  const setPaymentHistoryVisibilityBulk = (recordIds: string[], visibility: HistoryVisibility) => runState((current) => applyPaymentHistoryVisibilityBulk(current, recordIds, visibility), () => supabase!.rpc('set_payment_history_visibility_bulk', { p_record_ids: recordIds, p_visibility: visibility }))

  const addTransaction = (tx: NewTransaction) => runState((current) => applyTransaction(current, tx, id), () => supabase!.from('finance_transactions').insert({ ...tx, status: 'confirmed' }))
  const updateTransaction = (txId: string, changes: Pick<Transaction, 'occurred_on' | 'amount' | 'description'>) => runState((current) => applyTransactionEdit(current, txId, changes, nowIso(), id), () => supabase!.rpc('edit_finance_transaction', { p_transaction_id: txId, p_occurred_on: changes.occurred_on, p_amount: changes.amount, p_description: changes.description }))
  const voidTransaction = (txId: string) => runState((current) => applyTransactionVoid(current, txId, nowIso(), id), () => supabase!.rpc('void_finance_transaction', { p_transaction_id: txId }))
  const saveInventory = (item: Partial<InventoryItem> & { name: string; category: string; unit: string }) => run(() => setData((d) => ({ ...d, inventory: item.id ? d.inventory.map((i) => i.id === item.id ? { ...i, ...item } as InventoryItem : i) : [...d.inventory, { id: id('inventory'), quantity: 0, minimum_stock: 0, archived: false, ...item }] })), () => item.id ? supabase!.from('inventory_items').update(item).eq('id', item.id) : supabase!.from('inventory_items').insert(item))
  const adjustInventory = (itemId: string, quantity: number) => run(() => setData((d) => ({ ...d, inventory: d.inventory.map((i) => i.id === itemId ? { ...i, quantity: Math.max(0, quantity) } : i) })), () => supabase!.rpc('set_inventory_quantity', { p_item_id: itemId, p_quantity: Math.max(0, quantity) }))
  const archiveInventory = (itemId: string, archived: boolean) => run(() => setData((d) => ({ ...d, inventory: d.inventory.map((i) => i.id === itemId ? { ...i, archived } : i) })), () => supabase!.from('inventory_items').update({ archived }).eq('id', itemId))
  const addShopping = (item: NewShopping) => run(() => setData((d) => ({ ...d, shopping: [{ ...item, id: id('shop'), status: 'requested' }, ...d.shopping] })), () => supabase!.from('shopping_requests').insert(item))
  const setShoppingStatus = (itemId: string, status: ShoppingItem['status']) => run(() => setData((d) => ({ ...d, shopping: d.shopping.map((s) => s.id === itemId ? { ...s, status } : s) })), () => supabase!.from('shopping_requests').update({ status }).eq('id', itemId))
  const completePurchase = (itemId: string, actualPrice: number, fund: 'general' | 'rice') => run(() => setData((d) => {
    const next = structuredClone(d); const item = next.shopping.find((s) => s.id === itemId); if (!item || item.status === 'purchased') return d; item.status = 'purchased'; item.actual_price = actualPrice
    if (item.inventory_item_id) { const inv = next.inventory.find((i) => i.id === item.inventory_item_id); if (inv) inv.quantity += item.requested_quantity }
    next.transactions.unshift({ id: id('tx'), occurred_on: seoulDate(), direction: 'expense', fund, amount: actualPrice, category: 'Shopping', description: item.name, status: 'confirmed', history_visibility: 'visible', source_type: 'shopping' }); return next
  }), () => supabase!.rpc('complete_shopping_purchase', { p_request_id: itemId, p_actual_price: actualPrice, p_fund: fund, p_idempotency_key: crypto.randomUUID() }))
  const removeShopping = (itemId: string) => run(() => setData((d) => ({ ...d, shopping: d.shopping.filter((s) => s.id !== itemId) })), () => supabase!.from('shopping_requests').delete().eq('id', itemId).neq('status', 'purchased'))
  const saveNotice = (notice: Partial<Notice> & { title: string; body: string }) => run(() => setData((d) => ({ ...d, notices: notice.id ? d.notices.map((n) => n.id === notice.id ? { ...n, ...notice } as Notice : n) : [{ id: id('notice'), published: true, archived: false, published_at: seoulDate(), ...notice }, ...d.notices] })), () => notice.id ? supabase!.from('notices').update(notice).eq('id', notice.id) : supabase!.from('notices').insert({ ...notice, published_at: notice.published ? new Date().toISOString() : null }))
  const archiveNotice = (noticeId: string, archived: boolean) => run(() => setData((d) => ({ ...d, notices: d.notices.map((n) => n.id === noticeId ? { ...n, archived } : n) })), () => supabase!.from('notices').update({ archived }).eq('id', noticeId))
  const savePodium = (a: PodiumAnnouncement) => run(() => setData((d) => ({ ...d, podiumAnnouncements: d.podiumAnnouncements.some((x) => x.id === a.id) ? d.podiumAnnouncements.map((x) => x.id === a.id ? a : x) : [a, ...d.podiumAnnouncements] })), () => supabase!.from('podium_announcements').upsert({ id: a.id.startsWith('draft-') ? undefined : a.id, title: a.title, article_priority: a.article_priority, presentation_dates: a.dates, holiday: a.holiday, kor_articles: a.kor_articles, status: a.status }))
  const saveCleaningBoard = (weekStart: string, title: string, areas: CleaningArea[], tasks: CleaningTask[]) => runState((current) => applyCleaningBoard(current, weekStart, title, areas, tasks), () => supabase!.rpc('save_cleaning_board', { p_week_start: weekStart, p_title: title, p_areas: areas, p_tasks: tasks }))
  const toggleCleaningTask = (taskId: string, completed: boolean) => runState((current) => applyCleaningTaskToggle(current, taskId, completed), () => supabase!.from('cleaning_tasks').update({ completed, completed_at: completed ? new Date().toISOString() : null }).eq('id', taskId).is('archived_at', null))
  const saveCleaningAnnouncement = (title: string, body: string) => runState((current) => applyCleaningAnnouncement(current, title, body), () => supabase!.rpc('save_cleaning_announcement', { p_title: title, p_body: body }))
  const saveAcademic = (a: AcademicAssignment) => run(() => setData((d) => ({ ...d, academicAssignments: d.academicAssignments.some((x) => x.id === a.id) ? d.academicAssignments.map((x) => x.id === a.id ? a : x) : [a, ...d.academicAssignments] })), () => supabase!.from('academic_assignments').upsert({ ...a, id: a.id.startsWith('new-') ? undefined : a.id }))
  const toggleAcademicCompletion = (assignmentId: string, memberId: string, completed: boolean) => run(() => setData((d) => { const found = d.academicCompletions.find((x) => x.assignment_id === assignmentId && x.member_id === memberId); return { ...d, academicCompletions: found ? d.academicCompletions.map((x) => x === found ? { ...x, completed } : x) : [...d.academicCompletions, { id: id('completion'), assignment_id: assignmentId, member_id: memberId, completed }] } }), () => supabase!.from('academic_completions').upsert({ assignment_id: assignmentId, member_id: memberId, completed }, { onConflict: 'assignment_id,member_id' }))
  const setRotationOffset = (offset: number) => run(() => setData((d) => ({ ...d, rotationOffset: offset })), () => supabase!.from('app_settings').upsert({ key: 'rotation_offset', value: offset }))
  const setOpeningBalance = (amount: number) => runState((current) => applyOpeningBalance(current, amount), () => supabase!.rpc('set_opening_balance', { p_amount: amount }))
  const setCurrentBalance = (amount: number) => runState((current) => applyCurrentBalance(current, amount, seoulDate(), id), () => supabase!.rpc('set_current_balance', { p_target: amount }))
  const getHouseholdMonth = async (month: string): Promise<HouseholdMonth> => {
    if (isDemo) return householdMonth(data, month)
    const { data: result, error: problem } = await supabase!.rpc('get_household_month', { p_month: month })
    if (problem) throw new Error(problem.message)
    const monthData = result as HouseholdMonth
    return { income: Number(monthData.income), expenses: Number(monthData.expenses), transactions: monthData.transactions.map((tx) => ({ ...tx, amount: Number(tx.amount) })) }
  }
  const addHouseholdTransaction = (tx: Pick<Transaction, 'occurred_on' | 'direction' | 'amount' | 'description' | 'category' | 'note'>) => runState((current) => applyTransaction(current, { ...tx, fund: 'general' }, id), () => supabase!.rpc('add_household_transaction', { p_date: tx.occurred_on, p_direction: tx.direction, p_amount: tx.amount, p_description: tx.description, p_category: tx.category, p_note: tx.note ?? '', p_key: crypto.randomUUID() }))
  const editHouseholdTransaction = (txId: string, tx: Pick<Transaction, 'occurred_on' | 'amount' | 'description' | 'category' | 'note'>) => runState((current) => applyTransactionEdit(current, txId, tx, nowIso(), id), () => supabase!.rpc('edit_household_transaction', { p_id: txId, p_date: tx.occurred_on, p_amount: tx.amount, p_description: tx.description, p_category: tx.category, p_note: tx.note ?? '' }))
  const resetHouseholdMonth = (month: string) => runState((current) => applyMonthReset(current, month, nowIso()), () => supabase!.rpc('reset_household_month', { p_month: month }))
  const setMyWhereabouts = (location: string, activity: string) => runState((current) => ({ ...current, whereabouts: current.whereabouts.map((entry) => entry.profile_id === profile.id ? { ...entry, location, activity, updated_at: nowIso() } : entry) }), () => supabase!.rpc('set_my_whereabouts', { p_location: location, p_activity: activity }))
  const clearMyWhereabouts = () => runState((current) => ({ ...current, whereabouts: current.whereabouts.map((entry) => entry.profile_id === profile.id ? { ...entry, location: null, activity: null, updated_at: null } : entry) }), () => supabase!.rpc('clear_my_whereabouts'))
  const manageSubscription = (action: 'add' | 'rename' | 'delete' | 'toggle' | 'link', participantId?: string | null, profileId?: string | null, name?: string, subscribed = false) => runState((current) => {
    const subscriptions = structuredClone(current.subscriptions)
    const entry = subscriptions.find((row) => row.id === participantId && participantId || row.profile_id === profileId && profileId)
    if (action === 'add') { if (!name?.trim() || subscriptions.some((row) => row.name.toLowerCase() === name.trim().toLowerCase())) throw new Error('Use a unique name.'); subscriptions.push({ id: id('subscriber'), profile_id: null, name: name.trim(), subscribed, manual: true }) }
    else if (action === 'toggle' && entry) { entry.subscribed = subscribed; entry.id ||= id('subscriber') }
    else if (action === 'rename' && entry && entry.manual && name?.trim()) entry.name = name.trim()
    else if (action === 'delete' && entry?.manual) subscriptions.splice(subscriptions.indexOf(entry), 1)
    else if (action === 'link' && entry?.manual && profileId) { const target = subscriptions.find((row) => row.profile_id === profileId); if (!target) throw new Error('Approved account not found.'); target.subscribed ||= entry.subscribed; subscriptions.splice(subscriptions.indexOf(entry), 1) }
    else throw new Error('Subscription action could not be completed.')
    return { ...current, subscriptions }
  }, () => supabase!.rpc('manage_economist_subscription', { p_action: action, p_id: participantId ?? null, p_profile_id: profileId ?? null, p_name: name ?? null, p_subscribed: subscribed }))
  const setAcademicActive = (assignmentId: string, active: boolean) => runState((current) => ({ ...current, academicAssignments: current.academicAssignments.map((assignment) => assignment.id === assignmentId ? { ...assignment, active } : assignment) }), () => supabase!.from('academic_assignments').update({ active, updated_at: new Date().toISOString() }).eq('id', assignmentId))
  const setMorningSession = (start: string, end: string) => {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end) || start >= end) return Promise.reject(new Error('Enter valid 24-hour times with start before end.'))
    return runState((current) => ({ ...current, morningSession: { start, end } }), () => supabase!.rpc('set_morning_session_time', { p_start: start, p_end: end }))
  }
  const value = useMemo<StoreValue>(() => ({ data, profile, loading, ready: isDemo || initiallyLoaded.current, error, canManage, refresh, setAttendance, clearAttendance, clearAttendanceDate, setAllPresent, saveMember, setMemberActive, resetFines, recordFinePayment, recordFineRefund, correctFinePayment, cancelFinePayment, correctFineRefund, cancelFineRefund, setHistoryVisibility, setPaymentHistoryVisibilityBulk, addTransaction, updateTransaction, voidTransaction, saveInventory, adjustInventory, archiveInventory, addShopping, setShoppingStatus, completePurchase, removeShopping, saveNotice, archiveNotice, savePodium, saveCleaningBoard, toggleCleaningTask, saveCleaningAnnouncement, saveAcademic, toggleAcademicCompletion, setRotationOffset, setOpeningBalance, setCurrentBalance, getHouseholdMonth, addHouseholdTransaction, editHouseholdTransaction, resetHouseholdMonth, setMyWhereabouts, clearMyWhereabouts, manageSubscription, setAcademicActive, setMorningSession }), [data, profile, loading, error, canManage, refresh])
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export const useStore = () => {
  const value = useContext(StoreContext)
  if (!value) throw new Error('useStore must be inside StoreProvider')
  return value
}
