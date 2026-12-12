export type Role = 'administrator' | 'member'
export type AccountStatus = 'pending' | 'approved' | 'rejected' | 'revoked'
export type AttendanceStatus = 'present' | 'absent' | 'personal_leave'
export type HistoryVisibility = 'visible' | 'trash' | 'hidden'
export type Department = 'attendance' | 'finance' | 'inventory' | 'shopping' | 'cleaning' | 'academic' | 'podium' | 'notice'

export interface Profile { id: string; display_name: string; role: Role; account_status: AccountStatus; permissions: Department[] }
export interface Member { id: string; name: string; active: boolean; room?: string | null; profile_id?: string | null }
export interface Attendance { id: string; member_id: string; attendance_date: string; status: AttendanceStatus }
export interface FineSummary { member_id: string; accumulated_fine: number; outstanding_fine: number; refundable_fine: number }
export interface FineCharge { id: string; member_id: string; fine_date: string; amount: number; paid: number; outstanding: number; voided: boolean; created_at: string; activated_at: string }
export interface FineReset { id: string; member_id: string | null; effective_date: string; created_at: string }
export interface FinePayment { id: string; member_id: string; amount: number; note: string; received_at: string; status: 'confirmed' | 'voided'; history_visibility: HistoryVisibility; voided_at?: string | null }
export interface FineRefund { id: string; member_id: string; amount: number; note: string; refunded_at: string; status: 'confirmed' | 'voided'; history_visibility: HistoryVisibility; voided_at?: string | null }
export interface FinePaymentAllocation { payment_id: string; fine_charge_id: string; amount: number }
export interface FineRefundAllocation { refund_id: string; fine_charge_id: string; amount: number }
export interface FineHistoryRevision { id: string; record_type: 'payment' | 'refund'; record_id: string; action: 'void' | 'correct'; previous: Record<string, unknown>; changed_at: string }
export interface Transaction { id: string; occurred_on: string; direction: 'income' | 'expense'; fund: 'general' | 'rice'; amount: number; category: string; description: string; note?: string; created_at?: string; status: 'confirmed' | 'voided'; history_visibility: HistoryVisibility; source_type?: string; source_id?: string }
export interface HouseholdMonth { transactions: Transaction[]; income: number; expenses: number }
export interface MonthReset { month_start: string; cutoff_at: string }
export interface WhereaboutsEntry { profile_id: string; display_name: string; location: string | null; activity: string | null; updated_at: string | null }
export interface SubscriptionParticipant { id: string | null; profile_id: string | null; name: string; subscribed: boolean; manual: boolean }
export interface TransactionRevision { id: string; transaction_id: string; action: 'edit' | 'void'; previous: Partial<Transaction>; changed_at: string }
export interface InventoryItem { id: string; name: string; category: string; quantity: number; unit: string; minimum_stock: number; archived: boolean }
export interface ShoppingItem { id: string; name: string; requested_quantity: number; unit: string; estimated_price: number; actual_price?: number | null; status: 'requested' | 'approved' | 'purchased'; inventory_item_id?: string | null; requested_by?: string | null }
export interface Notice { id: string; title: string; body: string; published: boolean; archived: boolean; published_at?: string | null }
export interface PodiumDate { date: string; rooms: string; presenters: string[] }
export interface KorArticle { page: string; title: string }
export interface PodiumAnnouncement { id: string; title: string; article_priority: string; dates: PodiumDate[]; holiday: boolean; kor_articles: KorArticle[]; status: 'draft' | 'published'; created_at: string }
export interface CleaningArea { id: string; name: string; instructions: string; archived: boolean; sort_order: number }
export interface CleaningTask { id: string; area_id: string; scheduled_date: string; member_ids: string[]; completed: boolean; notes: string; archived: boolean }
export interface AcademicAssignment { id: string; kind: 'economist' | 'printing' | 'npr' | 'kor'; title: string; instructions: string; deadline?: string | null; active: boolean }
export interface AcademicCompletion { id: string; assignment_id: string; member_id: string; completed: boolean }

export interface AppData {
  members: Member[]
  attendance: Attendance[]
  fineSummaries: FineSummary[]
  fineCharges: FineCharge[]
  fineResets: FineReset[]
  finePayments: FinePayment[]
  fineRefunds: FineRefund[]
  finePaymentAllocations: FinePaymentAllocation[]
  fineRefundAllocations: FineRefundAllocation[]
  fineHistoryRevisions: FineHistoryRevision[]
  transactions: Transaction[]
  transactionRevisions: TransactionRevision[]
  inventory: InventoryItem[]
  shopping: ShoppingItem[]
  notices: Notice[]
  podiumAnnouncements: PodiumAnnouncement[]
  cleaningAreas: CleaningArea[]
  cleaningTasks: CleaningTask[]
  cleaningBoardTitles: Record<string, string>
  cleaningAnnouncementTitle: string
  cleaningAnnouncementBody: string
  cleaningAnnouncementUpdatedAt: string | null
  academicAssignments: AcademicAssignment[]
  academicCompletions: AcademicCompletion[]
  openingBalance: number
  rotationOffset: number
  operatingBalance?: number
  monthResets: MonthReset[]
  whereabouts: WhereaboutsEntry[]
  subscriptions: SubscriptionParticipant[]
  morningSession: { start: string; end: string }
}
