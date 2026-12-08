export const seoulDate = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date)
  const get = (type: string) => parts.find((p) => p.type === type)?.value
  return `${get('year')}-${get('month')}-${get('day')}`
}

export const formatLongDate = (iso: string) => new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Seoul', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
}).format(new Date(`${iso}T12:00:00+09:00`))

export const addDays = (iso: string, days: number) => {
  const date = new Date(`${iso}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export const weeklyTurn = (iso: string, offset = 0) => {
  const anchor = Date.UTC(2026, 11, 7)
  const selected = new Date(`${iso}T00:00:00Z`)
  const day = selected.getUTCDay() || 7
  const monday = Date.UTC(selected.getUTCFullYear(), selected.getUTCMonth(), selected.getUTCDate() - day + 1)
  const weeks = Math.floor((monday - anchor) / 604800000) + offset
  return Math.abs(weeks % 2) === 0 ? 'Male' : 'Female'
}

export const won = (value: number) => {
  const rounded = Math.round(value)
  return `${rounded < 0 ? '−' : ''}₩${Math.abs(rounded).toLocaleString('ko-KR')}`
}
