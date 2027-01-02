import { db } from './store.js'
import { createHash } from 'node:crypto'
import { verify } from './integrations.js'

db.exec('CREATE TABLE IF NOT EXISTS schedule(id INTEGER PRIMARY KEY, json TEXT NOT NULL)')

export function readRules(today) {
  const row = db.prepare('SELECT json FROM schedule WHERE id=1').get()
  const rules = row ? JSON.parse(row.json) : { week: Array(7).fill(null), breaks: [] }
  rules.breaks = rules.breaks.filter((b) => b.to >= today)
  return rules
}

// Обновление из второй вкладки не должно перезаписать новые лимиты или скрыть свежий заказ.
export function timetable(days, daily) {
  const rules = readRules(days[0].day)
  const stamp = createHash('sha256')
    .update(JSON.stringify([daily, rules, days]))
    .digest('hex')
  return { ...rules, stamp }
}

export function changeSchedule(body, days, daily) {
  const old = timetable(days, daily)
  verify(body.stamp === old.stamp, 'Календарь изменился. Обновите его и проверьте новые заказы.', 409)
  const { week, breaks } = body
  verify(
    Array.isArray(week) &&
      week.length === 7 &&
      week.every((n) => n === null || (Number.isInteger(n) && n >= 0 && n <= 100)),
    'Лимит на день — от 0 до 100.',
  )
  verify(Array.isArray(breaks) && breaks.length <= 12, 'Можно запланировать до 12 перерывов.')
  const periods = breaks
    .map((b) => {
      const from = b?.from,
        to = b?.to
      const saved = old.breaks.some((p) => p.from === from && p.to === to)
      verify(
        saved || (days.some((d) => d.day === from) && days.some((d) => d.day === to) && from <= to),
        'Проверьте начало и конец перерыва.',
      )
      return { from, to }
    })
    .sort((a, b) => a.from.localeCompare(b.from))
  verify(
    periods.every((b, i) => !i || periods[i - 1].to < b.from),
    'Перерывы не должны пересекаться.',
  )
  db.prepare('INSERT OR REPLACE INTO schedule VALUES(1,?)').run(JSON.stringify({ week, breaks: periods }))
}
