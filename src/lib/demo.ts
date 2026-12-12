import type { AppData, Member } from '../types'
import { seoulDate } from './date'

const today = seoulDate()
const members: Member[] = Array.from({ length: 12 }, (_, i) => ({ id: `m${i + 1}`, name: `Member ${i + 1}`, active: i < 10, room: `${201 + (i % 6)}` }))

export const demoData: AppData = {
  members,
  attendance: [],
  fineSummaries: members.map((member) => ({ member_id: member.id, accumulated_fine: 0, outstanding_fine: 0, refundable_fine: 0 })),
  fineCharges: [],
  fineResets: [],
  finePayments: [],
  fineRefunds: [],
  finePaymentAllocations: [],
  fineRefundAllocations: [],
  fineHistoryRevisions: [],
  transactions: [],
  transactionRevisions: [],
  inventory: [],
  shopping: [],
  notices: [{ id: 'n1', title: 'Welcome to MOOJUK', body: 'Shared announcements will appear here.', published: true, archived: false, published_at: today }],
  podiumAnnouncements: [{
    id: 'p1', title: 'Morning Podium for the 2nd week of December (9th–10th)', article_priority: 'Article selection priority follows the room order.', holiday: false, status: 'published', created_at: today,
    dates: [{ date: '9th Wed', rooms: '201 & 205', presenters: ['Member 1', 'Member 5'] }, { date: '10th Thu', rooms: '203 & 202', presenters: ['Member 3', 'Member 2'] }],
    kor_articles: [{ page: '1', title: 'A changing world' }, { page: '2', title: 'Ideas for tomorrow' }],
  }],
  cleaningAreas: ['Canteen', 'Bathroom', 'Mantra', 'Yard', 'Stair', 'Recycling'].map((name, i) => ({ id: `c${i + 1}`, name, instructions: '', archived: false, sort_order: i })),
  cleaningTasks: [],
  cleaningBoardTitles: {},
  cleaningAnnouncementTitle: '',
  cleaningAnnouncementBody: '',
  cleaningAnnouncementUpdatedAt: null,
  academicAssignments: [
    { id: 'ac1', kind: 'npr', title: 'NPR Listening Homework', instructions: 'Complete today’s listening homework.', deadline: `${today}T21:00`, active: true },
    { id: 'ac2', kind: 'kor', title: 'Memorizing KOR', instructions: 'Review the assigned KOR articles.', active: true },
    { id: 'ac3', kind: 'economist', title: 'The Economist', instructions: 'Subscription information and weekly reading.', active: true },
  ],
  academicCompletions: [],
  openingBalance: 0,
  rotationOffset: 0,
  monthResets: [],
  whereabouts: [{ profile_id: 'demo-admin', display_name: 'Demo Administrator', location: null, activity: null, updated_at: null }, ...members.filter((member) => member.active).map((member) => ({ profile_id: `demo-${member.id}`, display_name: member.name, location: null, activity: null, updated_at: null }))],
  subscriptions: [{ id: null, profile_id: 'demo-admin', name: 'Demo Administrator', subscribed: false, manual: false }, ...members.filter((member) => member.active).map((member) => ({ id: null, profile_id: `demo-${member.id}`, name: member.name, subscribed: false, manual: false }))],
  morningSession: { start: '10:00', end: '11:00' },
}
