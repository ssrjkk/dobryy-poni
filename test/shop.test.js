import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'

test('Заявка, лимиты, права, статусы и восстановление копии', async (t) => {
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
  await request('admin', undefined, 401)
  await request('settings', {}, 401)
  await request('manual', {}, 401)
  await request('login', { password: 'incorrect' }, 401)
  await request('login', { password })
  const { days, products, settings } = await request('shop')
  assert.deepEqual(settings.featured, [11, 2, 4])
  assert.equal(settings.slices.length, 3)
  await request('settings', { ...settings, featured: [1, 2, -1] }, 400)
  await request('settings', { ...settings, slices: [{ ...settings.slices[0], image: '/wrong' }] }, 400)
  await request('settings', { ...settings, slices: [{ ...settings.slices[0], filling: 'Другой вкус' }] }, 400)
  const sharedPage = async () => (await fetch(new URL('/?item=1', url))).text()
  const card = await sharedPage()
  assert.ok(card.includes('<title>' + products[0].name + ' — ' + settings.brand + '</title>'))
  assert.ok(card.includes('https://example.test' + products[0].image))
  assert.ok(card.includes('<span class="wordmark" data-brand>' + settings.brand + '</span>'))
  for (const font of ['Manrope', 'Yeseva']) {
    const file = await fetch(new URL('/fonts/' + font + '.woff2', url))
    assert.equal(file.headers.get('content-type'), 'font/woff2')
    assert.equal(Buffer.from(await file.arrayBuffer()).toString('ascii', 0, 4), 'wOF2')
  }
  await request('settings', { ...settings, brand: 'Пироги & <Кофе>' })
  const renamed = await sharedPage()
  assert.ok(renamed.includes('<span class="wordmark" data-brand>Пироги &amp; &lt;Кофе&gt;</span>'))
  await request('settings', settings)
  const day = days[5].day
  await request('day', { day, limit: 1 })
  const sample = {
    name: 'Тест',
    phone: '+70000000000',
    consent: true,
    day,
    note: '',
    items: [
      { ...products[0], qty: 1, weight: 1.5, text: 'тест', filling: products[0].options.split('|')[0] },
    ],
    nonce: randomUUID(),
  }
  await request('order', { ...sample, items: [{ ...sample.items[0], price: 1 }] }, 409)
  await request('order', { ...sample, day: days[0].day }, 400)
  await request('order', { ...sample, consent: false }, 400)
  await request('order', { ...sample, items: [{ ...sample.items[0], guests: 10 }] }, 409)
  await request(
    'order',
    { ...sample, items: [{ ...sample.items[0], inscription: 'С праздником!', ink: 'неизвестный' }] },
    400,
  )
  const submit = (nonce) =>
    fetch(url + 'order', {
      headers: { 'X-Shop': 'pony', 'Content-Type': 'application/json' },
      method: 'POST',
      body: JSON.stringify({ ...sample, nonce }),
    })
  const nonces = [randomUUID(), randomUUID()]
  const responses = await Promise.all(nonces.map(submit))
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409])
  const winner = responses.findIndex((r) => r.ok)
  const { id } = await responses[winner].json()
  assert.equal((await request('order', { ...sample, nonce: nonces[winner] })).id, id)
  const { orders } = await request('admin')
  assert.equal(orders.length, 1)
  assert.equal(orders[0].total, 3450)
  const update = { id, day, status: 'Отменён', load: 1, paid: 0, memo: '', total: 3450 }
  await request('status', update)
  assert.equal((await request('shop')).days[5].free, 1)
  await request('day', { day, limit: 0 })
  await request('status', { ...update, status: 'Подтверждён' }, 409)
  await request('status', { ...update, status: 'Подтверждён', day: days[6].day, load: 2, paid: 500 })
  assert.equal((await request('shop')).days[6].free, settings.daily - 2)
  await request('order', { ...sample, custom: true, day: days[6].day, items: [], note: 'Большой фуршет' })
  await request('product', { ...products[0], active: false })
  assert.equal((await request('shop')).products.length, products.length - 1)
  assert.ok(!(await sharedPage()).includes(products[0].name))
  await request('settings', { ...settings, daily: 7 })
  const external = {
    nonce: randomUUID(),
    name: 'Тест',
    source: 'Авито',
    day: days[7].day,
    phone: '',
    address: '',
    note: 'Каравай на 11:00',
    total: 2500,
    paid: 500,
    load: 2,
  }
  const manual = await request('manual', external)
  assert.equal((await request('manual', external)).id, manual.id)
  assert.equal((await request('shop')).days[7].free, 5)
  await request('manual', { ...external, nonce: randomUUID(), load: 6 }, 409)
  await request('manual', { ...external, nonce: randomUUID(), day }, 409)
  assert.equal((await request('admin')).orders[0].status, 'Подтверждён')
  const { examples } = await request('shop')
  assert.equal(examples.length, 4)
  const ref = {
    ...sample,
    custom: true,
    day: days[10].day,
    items: [],
    exampleId: examples[0].id,
    exampleImage: examples[0].image,
    nonce: randomUUID(),
  }
  await request('order', { ...ref, exampleImage: examples[1].image }, 409)
  await request('order', ref)
  await request('example', { ...examples[0], active: false, title: 'Изменённый пример' })
  assert.equal((await request('shop')).examples.length, 3)
  assert.equal((await request('admin')).orders[0].example.title, examples[0].title)
  await request('order', { ...ref, nonce: randomUUID() }, 409)
  await request('settings', { ...settings, demo: false })
  assert.equal((await request('shop')).examples.length, 0)
  assert.equal((await request('shop')).settings.slices.length, 0)
  const { file } = await request('backup', {})
  const copy = new DatabaseSync(dir + '/backups/' + file, { readOnly: true })
  assert.equal(copy.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
  assert.equal(copy.prepare('SELECT count(*) n FROM orders').get().n, 4)
  copy.close()
  await request('logout', {})
  await request('admin', undefined, 401)
})
