import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, mkdirSync, readFileSync } from 'node:fs'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'

async function launch(t) {
  mkdirSync('data', { recursive: true })
  const dir = mkdtempSync('data/test-')
  const password = randomUUID()
  const server = spawn(process.execPath, ['server.js'], {
    env: {
      PUBLIC_URL: 'https://example.test',
      PATH: process.env.PATH,
      HOST: '127.0.0.1',
      PORT: '0',
      DATA_DIR: dir,
      ADMIN_PASSWORD: password,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(async () => {
    if (server.exitCode === null) {
      server.kill()
      await once(server, 'exit')
    }
    rmSync(dir, { recursive: true })
  })
  const port = await new Promise((resolve, reject) => {
    server.once('exit', () => reject(Error('Сервер остановлен')))
    server.stdout.once('data', (buf) => resolve(String(buf).trim().split(' ').at(-1)))
  })
  const url = 'http://127.0.0.1:' + port + '/api/'
  let cookie = ''
  async function request(route, data, code = 200) {
    const headers = { 'X-Shop': 'pony', 'Content-Type': 'application/json', cookie }
    const res = await fetch(url + route, {
      headers,
      method: data ? 'POST' : 'GET',
      body: JSON.stringify(data),
    })
    const result = await res.json()
    assert.equal(res.status, code, JSON.stringify(result).slice(0, 120))
    if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0]
    return result
  }
  await request('login', { password })
  const { days } = await request('shop')
  const sample = {
    name: 'Тест',
    phone: '+70000000000',
    note: 'Торт с вишней',
    custom: true,
    day: days[4].day,
    time: '15:00',
    items: [],
    consent: true,
    nonce: randomUUID(),
    attempt: 'a'.repeat(64),
  }
  return { days, sample, request }
}
test('Обрыв связи, повтор, другая вкладка и замена личной ссылки', async (t) => {
  const { sample, request } = await launch(t)
  const { nonce, attempt } = sample
  await request('recover', { nonce, attempt }, 404)
  const first = await request('order', sample)
  assert.equal((await request('recover', { nonce, attempt })).key, first.key)
  assert.equal((await request('order', sample)).key, first.key)
  await request('recover', { nonce }, 400)
  await request('recover', { nonce, attempt: 'b'.repeat(64) }, 409)
  await request('order', { ...sample, attempt: 'b'.repeat(64) }, 409)
  await request('order', { ...sample, note: 'Другая заявка' }, 409)
  const { orders } = await request('admin')
  assert.equal(orders.length, 1)
  assert.equal((await request('services')).messages.length, 2)
  assert.equal('attempt' in orders[0], false)
  await request('manage-room', { action: 'rotate', id: first.id })
  await request('recover', { nonce, attempt }, 409)
  await request('order', sample, 409)
  await request('manage-room', { action: 'revoke', id: first.id })
  await request('recover', { nonce, attempt }, 409)
})
test('Смена даты, последнее свободное место, два решения и сохранение оплаты с эскизом', async (t) => {
  const { sample, request, days } = await launch(t)
  const { id, key } = await request('order', sample)
  const room = (args = {}, code = 200) => request('room', { key, action: 'view', ...args }, code)
  const slot = days[9].day
  const reserve = (limit) => request('day', { day: slot, limit })
  const decision = (o, params = {}, status = 200) =>
    request('decision', { id, version: o.version, seq: o.change.seq, approve: true, ...params }, status)
  const free = async (i) => (await request('shop')).days[i].free
  const design = readFileSync('public/images/item10.webp').toString('base64')
  await request('manage-room', {
    id,
    action: 'quote',
    base: 5000,
    decor: 400,
    delivery: 0,
    deposit: 2500,
    version: 0,
    text: 'С эскизом',
    design,
  })
  const quote = (await room()).quote.seq
  await room({ action: 'accept', seq: quote, acceptDesign: true })
  const pay = { key, action: 'pay', quoteSeq: quote, amount: 2500, mode: 'demo', paid: 0, confirm: true }
  await request('payment', pay)
  const o = await room()
  assert.equal(o.paid, 2500)
  await reserve(1)
  const move = { action: 'move', day: slot, time: '14:30', version: o.version, text: 'Перенесли праздник' }
  const initial = await free(4)
  await room({ ...move, day: o.day, time: o.time }, 400)
  await room({ ...move, day: days[0].day }, 409)
  const pending = await room(move)
  assert.equal(pending.payment.due, 0)
  await request('payment', { ...pay, paid: 2500, amount: 2900 }, 409)
  assert.equal(await free(4), initial)
  assert.equal(await free(9), 1)
  await room(move, 409)
  await request('manual', {
    name: 'Авито',
    phone: '',
    note: 'Второй заказ',
    day: slot,
    load: 1,
    source: 'Авито',
    total: 2500,
    paid: 0,
    address: '',
    nonce: randomUUID(),
  })
  await decision(pending, {}, 409)
  assert.equal((await room()).day, o.day)
  await reserve(2)
  await decision(pending)
  await decision(pending, {}, 409)
  assert.equal(await free(4), initial + 1)
  assert.equal(await free(9), 0)
  const after = await room()
  assert.equal(after.day, slot)
  assert.equal(after.time, '14:30')
  assert.equal(after.quote.state, 'accepted')
  assert.equal(after.paid, 2500)
  assert.equal(after.payment.due, 2900)
  await request('payment', { ...pay, paid: 2500, amount: 2900 }, 409)
  assert.equal((await request('design', { key, seq: after.quote.seq })).image, design)
  await request('design', { key, seq: quote }, 409)
  const cancel = await room({ action: 'cancel', version: after.version })
  await decision(cancel)
  const closed = await room()
  assert.equal(closed.paid, 2500)
  assert.equal(closed.quote, null)
  assert.equal(closed.status, 'Отменён')
  assert.equal(await free(9), 1)
  await request('design', { key, seq: after.quote.seq }, 409)
  await room({ action: 'move', version: closed.version }, 409)
})
test('Отзыв клиентом, отказ пекаря и перенос времени в полностью занятый день', async (t) => {
  const { sample, request } = await launch(t)
  const { id, key } = await request('order', sample)
  const room = (args = {}, code = 200) => request('room', { key, action: 'view', ...args }, code)
  const move = { action: 'move', day: sample.day, time: '17:00', version: 0 }
  await request('day', { day: sample.day, limit: 1 })
  const first = await room(move)
  const next = await room({ action: 'withdraw', version: first.version, seq: first.change.seq })
  const decision = { id, version: first.version, seq: first.change.seq, approve: true }
  await request('decision', decision, 409)
  const second = await room({ ...move, version: next.version })
  const decline = { id, version: second.version, seq: second.change.seq, approve: false }
  await request('decision', decline, 400)
  await request('decision', { ...decline, text: 'Свободна только в 15 часов' })
  const after = await room()
  assert.equal(after.time, '15:00')
  assert.equal(after.lastDecision.text, 'Свободна только в 15 часов')
  assert.equal(after.change, null)
})

test('Заказы на сегодня — прошедшее время по Москве отклонено, бронь не списана', async (t) => {
  const { sample, request } = await launch(t)
  await request('settings', { ...(await request('shop')).settings, lead: 0 })
  const { days } = await request('shop')
  const today = days[0].day
  const result = await request('order', { ...sample, day: today, time: '00:00' }, 400)
  assert.match(result.error, /по Москве/)
  assert.equal((await request('shop')).days[0].free, days[0].free)
  await request('order', { ...sample, day: today, time: '' })
  assert.equal((await request('shop')).days[0].free, days[0].free - 1)
  await request('order', { ...sample, nonce: randomUUID(), day: days[1].day, time: '00:00' })
})

test('Недельный график, разовые лимиты, перерыв и защита принятых заказов', async (t) => {
  const { request, sample, days } = await launch(t)
  const admin = () => request('admin')
  const shop = () => request('shop')
  const start = await admin()
  const week = [...start.schedule.week]
  const target = days[4].day
  week[(new Date(target).getUTCDay() + 6) % 7] = 0
  const pause = { from: days[3].day, to: days[5].day }
  const input = { ...start.schedule, week }
  await request('schedule', { ...input, week: [1, 2] }, 400)
  await request('schedule', { ...input, breaks: [pause, pause] }, 400)
  await request('schedule', { ...input, breaks: [{ from: '2028-02-31', to: target }] }, 400)
  await request('schedule', input)
  await request('schedule', input, 409)
  assert.equal((await shop()).days[11].free, 0)
  await request('order', sample, 409)
  await request('day', { day: target, limit: 2 })
  assert.equal((await shop()).days[4].free, 2)
  const old = await admin()
  const { key } = await request('order', sample)
  await request('schedule', { ...old.schedule, breaks: [pause] }, 409)
  const before = await admin()
  await request('schedule', { ...before.schedule, breaks: [pause] })
  const closed = await admin()
  assert.equal(closed.days[4].taken, 1)
  assert.equal(closed.days[4].override, 2)
  const visible = await shop()
  assert.deepEqual(
    visible.days.slice(3, 6).map((d) => d.free),
    [0, 0, 0],
  )
  assert.deepEqual(Object.keys(visible.days[4]).sort(), ['day', 'free'])
  assert.equal(visible.schedule, undefined)
  await request('order', { ...sample, nonce: randomUUID() }, 409)
  await request('room', { action: 'move', version: 0, key, day: days[5].day, time: '14:30' }, 409)
  await request('schedule', { ...closed.schedule, breaks: [] })
  assert.equal((await shop()).days[4].free, 1)
  await request('day', { day: target, limit: null })
  assert.equal((await shop()).days[4].free, 0)
  await request('logout', {})
  await request('schedule', input, 401)
})

test('Нагрузка торта по весу считается по каталогу, независимо от значений покупателя', async (t) => {
  const { request, sample, days } = await launch(t)
  const { products } = await request('shop')
  const cake = products.find((p) => p.unit === 'кг')
  const day = days[8].day
  await request('product', { ...cake, kgPerBatch: 0 }, 400)
  await request('product', { ...cake, kgPerBatch: 1.75 }, 400)
  await request('product', { ...cake, kgPerBatch: 2, load: 1 })
  const order = {
    ...sample,
    day,
    custom: false,
    items: [
      {
        ...cake,
        weight: 2.5,
        qty: 2,
        load: 1,
        kgPerBatch: 10,
        text: '',
        filling: cake.options.split('|')[0],
      },
    ],
  }
  await request('day', { day, limit: 3 })
  await request('order', order, 409)
  await request('day', { day, limit: 4 })
  await request('order', order)
  const { orders } = await request('admin')
  assert.equal(orders[0].load, 4)
  assert.equal(orders[0].total, 5 * cake.price)
  await request('product', { ...cake, kgPerBatch: null })
  assert.equal((await request('shop')).days[8].free, 0)
})

test('Отзывы после выдачи, приватность, модерация, смена версий и отзыв согласия', async (t) => {
  const { sample, request } = await launch(t)
  const { id, key } = await request('order', sample)
  const view = async () => (await request('room', { key, action: 'view' })).review
  const status = (status) =>
    request('status', { id, day: sample.day, status, paid: 0, total: 2500, load: 1, memo: '' })
  const send = (data = {}, code = 200) =>
    request(
      'feedback',
      {
        action: 'save',
        key,
        revision: null,
        score: 4,
        author: 'Лена',
        text: 'Понравился каравай',
        consent: true,
        ...data,
      },
      code,
    )
  const publish = (revision, code = 200, previous = 'pending') =>
    request('moderate', { id, revision, previous, state: 'published' }, code)
  const empty = async () => assert.equal((await request('shop')).reviews.count, 0)
  await send({}, 409)
  await status('Выдан')
  await send({ key: 'no' }, 404)
  for (const bad of [
    { score: 0 },
    { score: 2.5 },
    { score: 6 },
    { text: ' ' },
    { text: 'я'.repeat(451) },
    { author: ' ' },
    { consent: 1 },
    { text: 'тел. +7 999 123 45 67' },
    { author: 'name@site.ru' },
  ])
    await send(bad, 400)
  await send({ consent: false })
  const personal = await view()
  assert.equal(personal.state, 'private')
  assert.equal(personal.author, '')
  await publish(personal.revision, 409)
  await empty()
  await send({ revision: personal.revision })
  const submitted = await view()
  assert.equal(submitted.state, 'pending')
  await empty()
  await publish(submitted.revision)
  const shown = await view()
  const cards = [{ score: 4, author: 'Лена', text: 'Понравился каравай' }]
  assert.deepEqual((await request('shop')).reviews, { count: 1, page: 1, pages: 1, cards })
  assert.deepEqual((await request('reviews?page=12')).cards, cards)
  await request('reviews?page=-1', undefined, 400)
  await publish(submitted.revision, 409)
  assert.equal(shown.revision, submitted.revision)
  const { settings } = await request('shop')
  await request('settings', { ...settings, demo: false })
  await empty()
  await request('settings', settings)
  await send({ revision: submitted.revision, score: 2 })
  await send({ revision: submitted.revision }, 409)
  await empty()
  await publish(shown.revision, 409)
  await publish((await view()).revision)
  await request('moderate', { id, state: 'hidden', previous: 'published', revision: (await view()).revision })
  await empty()
  await publish((await view()).revision, 200, 'hidden')
  await status('Готов')
  await empty()
  await status('Выдан')
  await empty()
  const r = await view()
  assert.equal(r.state, 'private')
  await send({ revision: r.revision })
  const last = await view()
  await send({ revision: last.revision, action: 'delete' })
  assert.equal(await view(), null)
  await publish(last.revision, 409)
  await send()
  const { revision } = await view()
  await request('manage-room', { id, action: 'revoke' })
  await send({ revision }, 404)
  await request('logout', {})
  await publish(revision, 401)
})
