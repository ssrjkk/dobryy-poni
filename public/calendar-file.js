// Никаких ссылок на заказ и персональных данных в календарном файле.
const stamp = (date) => date.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
export function eventFile({ id, day, time, delivery }, now = new Date()) {
  const summary = (delivery ? 'Доставка' : 'Самовывоз') + ' · заказ №' + id
  const start = time ? new Date(day + 'T' + time + ':00+03:00') : new Date(day + 'T00:00:00Z')
  const end = new Date(+start + (time ? 1800000 : 86400000))
  const when = time
    ? ['DTSTART:' + stamp(start), 'DTEND:' + stamp(end)]
    : ['DTSTART;VALUE=DATE:' + stamp(start).slice(0, 8), 'DTEND;VALUE=DATE:' + stamp(end).slice(0, 8)]
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Bakery//Order//RU',
    'BEGIN:VEVENT',
    'UID:order-' + id + '@' + location.hostname,
    'DTSTAMP:' + stamp(now),
    ...when,
    'SUMMARY:' + summary,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:' + summary,
    time ? 'TRIGGER:-PT1H' : 'TRIGGER:-PT12H',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n')
}
