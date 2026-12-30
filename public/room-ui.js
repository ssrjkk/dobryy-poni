import { h, money, toast, $ } from './ui.js'
export function timeline(events) {
  return (
    events
      .map((e) => {
        const label = { baker: 'Анна', customer: 'Заказчик', system: 'Заказ' }[e.actor]
        const at = new Date(e.at).toLocaleString('ru-RU', {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
          timeZone: 'Europe/Moscow',
        })
        return `<div class="post ${e.actor}"><small>${label} · ${at} МСК</small><p>${h(e.content)}</p></div>`
      })
      .join('') || '<small>Здесь появится история заказа.</small>'
  )
}
export const quoteState = { waiting: 'На согласовании', revision: 'Нужны изменения', accepted: 'Согласовано' }
export function breakdown(q, paid) {
  const due = Math.max(q.deposit - paid, 0)
  return `<div class="breakdown">
 ${[
   ['Изделия', q.base],
   ['Оформление', q.decor],
   ['Доставка', q.delivery],
   ['Итого', q.total],
 ]
   .map(([name, n]) => `<div class="spread"><span>${name}</span><b>${money(n)}</b></div>`)
   .join('')}
 </div>
 ${q.note ? `<p class="note">${h(q.note)}</p>` : ''}
 ${q.deposit ? `<p>Предоплата · ${money(q.deposit)}<br><small>${due ? 'Осталось внести в счёт предоплаты ' + money(due) : 'Предоплата получена'}</small></p>` : ''}`
}
export async function copyLink(url, box) {
  try {
    await navigator.clipboard.writeText(url)
    toast('Ссылка скопирована')
  } catch {
    let link = $('.manual-copy', box)
    if (!link) {
      link = document.createElement('input')
      link.readOnly = true
      link.className = 'manual-copy'
      link.setAttribute('aria-label', 'Скопируйте ссылку')
      box.appendChild(link)
    }
    link.value = url
    link.select()
  }
}
