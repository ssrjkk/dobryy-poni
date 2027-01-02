import { $, h, api, show, toast } from './ui.js'
const states = {
  private: 'Только для пекарни',
  pending: 'На проверке',
  published: 'На витрине',
  hidden: 'Скрыт с витрины',
}
const stars = (n) =>
  `<span class="score" aria-label="Оценка ${n} из 5">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>`

export function reviewPrompt(o, key, refresh) {
  const r = o.review
  const issued = o.status === 'Выдан'
  if (!issued && !r) return
  $('#summary').insertAdjacentHTML(
    'afterbegin',
    `<section class="paper stack feedback">
    <h2>${r ? 'Ваш отзыв' : 'Как всё прошло?'}</h2>
    ${
      r
        ? `<div class="spread">${stars(r.score)} <small>${states[r.state]}</small></div>
    <p class="note">${h(r.text)}</p>`
        : '<p>Расскажите, что понравилось и что можно улучшить к следующему празднику.</p>'
    }
    <div class="actions">
    ${issued ? `<button class="btn" id="review-edit">${r ? 'Изменить отзыв' : 'Оставить отзыв'}</button>` : ''}
    ${r ? '<button class="link" id="review-remove">Удалить отзыв</button>' : ''}
    </div>
  </section>`,
  )
  const submit = (action, fields) =>
    api('feedback', { key, revision: r?.revision ?? null, action, ...fields }, 12000)
  if (r)
    $('#review-remove').onclick = async (e) => {
      if (!confirm('Удалить отзыв из заказа и с витрины?')) return
      const button = e.currentTarget
      button.disabled = true
      try {
        await submit('delete')
        toast('Отзыв удалён')
      } catch (e) {
        toast(e.message)
      } finally {
        button.disabled = false
        await refresh()
      }
    }
  if (!issued) return
  $('#review-edit').onclick = () => {
    const shared = r && r.state !== 'private'
    show(`<h2>Ваш отзыв</h2>
    <form class="stack" id="feedback-form">
      <fieldset><legend>Ваша оценка</legend>
      <div class="star-choice">${[1, 2, 3, 4, 5].map((n) => `<label><input required type="radio" name="score" value="${n}" aria-label="${n} из 5" ${n === r?.score ? 'checked' : ''}><span aria-hidden="true">★</span></label>`).join('')}</div></fieldset>
      <label>Впечатления от заказа<textarea name="text" required maxlength="450" rows="4" placeholder="Как вам вкус, оформление и выдача?">${h(r?.text)}</textarea></label>
      <label class="row"><input type="checkbox" name="consent" ${shared ? 'checked' : ''}>Разрешаю опубликовать оценку, отзыв и подпись на сайте</label>
      <label id="review-name">Подпись на сайте<input name="author" maxlength="40" autocomplete="off" value="${h(r?.author)}" placeholder="Имя или псевдоним"></label>
      <small id="visibility"></small>
      <p class="error" role="alert"></p>
      <button class="btn" type="submit"></button>
    </form>`)
    const f = $('#feedback-form')
    const { consent, author } = f.elements
    const button = $('[type=submit]', f)
    function describe() {
      $('#review-name').hidden = !consent.checked
      author.required = consent.checked
      $('#visibility').textContent = consent.checked
        ? 'Не указывайте контакты и адрес. Отзыв появится на сайте только после проверки. Можно удалить его в любой момент.'
        : 'Этот отзыв увидит только пекарня. На витрине его не будет.'
      button.textContent = consent.checked ? 'Отправить на проверку' : 'Отправить только пекарне'
    }
    consent.onchange = describe
    describe()
    f.onsubmit = async (e) => {
      e.preventDefault()
      button.disabled = true
      const modal = $('dialog')
      const fields = Object.fromEntries(new FormData(f))
      try {
        await submit('save', { ...fields, consent: consent.checked, score: Number(fields.score) })
        if (f.isConnected) modal.close()
        toast('Спасибо за отзыв!')
        await refresh()
      } catch (e) {
        $('.error', f).textContent = e.message
      } finally {
        button.disabled = false
      }
    }
  }
}

export function reviewPanel(view, reviews, load) {
  const waiting = reviews.filter((r) => r.state === 'pending').length
  view.innerHTML = `<div class="heading"><h2>Отзывы</h2><button class="link" id="refresh">Обновить</button></div>
    <div class="stack">
    <label>Показать<select id="review-state"><option value="">Все отзывы · ${reviews.length}</option>
    ${Object.entries(states)
      .map(
        ([key, name]) =>
          `<option value="${key}">${name} · ${reviews.filter((r) => r.state === key).length}</option>`,
      )
      .join('')}</select></label>
    <div class="stack" id="review-list"></div></div>`
  $('#refresh').onclick = load
  const filter = $('#review-state')
  if (waiting) filter.value = 'pending'
  const list = $('#review-list')
  function draw() {
    list.innerHTML =
      reviews
        .filter((r) => !filter.value || r.state === filter.value)
        .map(
          (r) => `<article class="box stack feedback">
      <div class="actions">${stars(r.score)} <b>${h(r.author)}</b><span class="state">${states[r.state]}</span>
      <button class="link" data-order="${r.orderId}">Заказ №${r.orderId}${r.demo ? ' · Тест' : ''}</button></div>
      <p class="note">${h(r.text)}</p>
      ${
        r.state === 'private'
          ? '<small>Покупатель оставил отзыв только для пекарни.</small>'
          : `
      ${r.state !== 'published' ? '<small>Перед публикацией проверьте подпись и текст. В них не должно быть адресов, контактов и личных данных.</small>' : ''}
      <div class="actions">
        ${r.state !== 'published' ? `<button class="btn" data-decision="published" data-id="${r.orderId}">Опубликовать</button>` : ''}
        ${r.state !== 'hidden' ? `<button class="btn outline" data-decision="hidden" data-id="${r.orderId}">${r.state === 'pending' ? 'Не публиковать' : 'Снять с витрины'}</button>` : ''}
      </div>`
      }
    </article>`,
        )
        .join('') || '<p class="box">Здесь пока нет отзывов.</p>'
  }
  filter.onchange = draw
  draw()
  list.onclick = async (e) => {
    const btn = e.target.closest('[data-decision]')
    if (!btn) return
    const id = Number(btn.dataset.id)
    const { revision, state: previous } = reviews.find((r) => r.orderId === id)
    btn.disabled = true
    try {
      await api('moderate', { id, revision, previous, state: btn.dataset.decision })
      toast('Решение сохранено')
    } catch (e) {
      toast(e.message)
    }
    await load()
  }
}
