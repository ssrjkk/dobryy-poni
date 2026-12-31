import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, mkdirSync, readFileSync } from 'node:fs'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'

test('Личные ссылки, смета и разграничение доступа', async (t) => {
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
    name: 'Марина',
    phone: '+70000000000',
    note: 'Мой адрес',
    day: days[3].day,
    custom: true,
    items: [],
    consent: true,
    nonce: randomUUID(),
  }
  const { id, key } = await request('order', sample)
  assert.equal((await request('order', sample)).key, undefined)
  await request('order', { ...sample, nonce: randomUUID(), reference: 'abc' }, 400)
  assert.equal((await request('admin')).orders.length, 1)
  const quote = {
    id,
    action: 'quote',
    version: 0,
    base: 5000,
    decor: 800,
    delivery: 0,
    deposit: 2500,
    text: 'Торт к 15 часам',
  }
  await request('manage-room', { ...quote, deposit: 5900 }, 400)
  const design = readFileSync('public/images/runner.webp').toString('base64')
  await request('manage-room', { ...quote, design: 'invalid' }, 400)
  await request('manage-room', { ...quote, design })
  const guest = async (fields = {}, status = 200) =>
    request('room', { action: 'view', key, ...fields }, status)
  const r = await guest()
  for (const field of ['name', 'address', 'phone', 'memo', 'note', 'actualCost', 'production', 'nonce'])
    assert.equal(field in r, false)
  assert.equal(r.quote.design, true)
  assert.equal((await request('design', { key, seq: r.quote.seq })).image, design)
  await request('design', { key: 'invalid', seq: r.quote.seq }, 404)
  await guest({ action: 'accept', seq: r.quote.seq }, 409)
  await guest({ key: 'invalid' }, 404)
  await guest({ action: 'revise', seq: r.quote.seq, text: 'Изменить цвет' })
  await guest({ action: 'accept', seq: r.quote.seq }, 409)
  await request('manage-room', { ...quote, version: 2, decor: 500 })
  await request('design', { key, seq: r.quote.seq }, 409)
  const next = await guest()
  await guest({ action: 'accept', seq: r.quote.seq }, 409)
  const result = await guest({ action: 'accept', seq: next.quote.seq })
  assert.equal(result.total, 5500)
  assert.equal(result.status, 'Подтверждён')
  await guest({ action: 'accept', seq: next.quote.seq }, 409)
  await request(
    'status',
    { id, day: days[3].day, version: 0, total: 5500, paid: 0, memo: '', status: 'Готов', load: 1 },
    409,
  )
  await request('operations', { action: 'estimate', id, weight: 2 }, 400)
  await request('payment', {
    key,
    action: 'pay',
    quoteSeq: next.quote.seq,
    amount: 2500,
    mode: 'demo',
    paid: 0,
    confirm: true,
  })
  await request(
    'payment',
    { key, action: 'pay', quoteSeq: next.quote.seq, amount: 3000, mode: 'demo', paid: 0, confirm: true },
    409,
  )
  assert.equal((await guest()).paid, 2500)
  const { key: replacement } = await request('manage-room', { id, action: 'rotate' })
  await guest({}, 404)
  await guest({ key: replacement })
  await request('manage-room', { action: 'revoke', id })
  await guest({ key: replacement }, 404)
  await request('kitchen', {
    version: 0,
    action: 'ingredient',
    name: 'Мука',
    unit: 'г',
    stock: 100,
    pack: 500,
    price: 100,
  })
  await request('kitchen', { version: 1, action: 'stock', id: 1, count: 2 })
  await request('kitchen', { version: 1, action: 'stock', id: 1, count: 2 }, 409)
  assert.equal((await request('admin')).book.ingredients[0].stock, 1100)
  await request('logout', {})
  await request('manage-room', { id, action: 'rotate' }, 401)
  await request('kitchen', { version: 2, action: 'stock', id: 1, count: 1 }, 401)
  const shop = await request('shop')
  assert.equal('book' in shop, false)
})
