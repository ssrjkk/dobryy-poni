import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('Платёж по данным сервиса, повторное событие, возврат, вызов и бесплатная отмена. Все сетевые ответы подставлены', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pony-tests-'))
  const configForTest = {
    DATA_DIR: dir,
    PUBLIC_URL: 'https://example.test',
    YOO_SHOP_ID: '123',
    YOO_SECRET: 'live_not_a_key',
    YOO_MODE: 'live',
    YOO_RECEIPTS: 'external',
    YANDEX_DELIVERY: 'live',
    YANDEX_TOKEN: 'not_a_key',
    YANDEX_FROM_ADDRESS: 'Петербург, адрес теста',
    YANDEX_FROM_PHONE: '+70000000000',
    TELEGRAM_TOKEN: 'example',
    TELEGRAM_CHAT: '123',
    MAX_TOKEN: 'example',
    MAX_CHAT: '123',
  }
  const old = { ...process.env }
  Object.assign(process.env, configForTest)
  const calls = []
  let payment,
    claim,
    denyCancel = true,
    failOnce = true,
    telegramFails = true
  const fake = async (url, params) => {
    const req = { url, headers: params.headers, body: params.body ? JSON.parse(params.body) : null }
    calls.push(req)
    if (url.endsWith('/v3/payments')) {
      if (failOnce) {
        failOnce = false
        throw Error('offline')
      }
      payment = {
        ...req.body,
        id: 'PAYMENT',
        status: 'pending',
        test: false,
        confirmation: { confirmation_url: 'https://yoomoney.ru/example' },
      }
      return Response.json(payment)
    }
    if (url.endsWith('/payments/PAYMENT')) return Response.json(payment)
    if (url.endsWith('/v3/refunds')) return Response.json({ ...req.body, status: 'succeeded', id: 'refund1' })
    if (url.endsWith('/check-price'))
      return Response.json({ price: '380.50', currency_rules: { code: 'RUB' } })
    if (url.includes('/claims/create?')) {
      claim = { id: '12345678901234567890123456789012', status: 'estimating', version: 1 }
      return Response.json(claim)
    }
    if (url.includes('/claims/info?')) return Response.json(claim)
    if (url.includes('/claims/accept?')) return Response.json({ id: claim.id })
    if (url.includes('/claims/cancel-info?'))
      return Response.json({ cancel_state: denyCancel ? 'paid' : 'free' })
    if (url.includes('/claims/cancel?')) return Response.json({ id: claim.id })
    if (url.includes('api.telegram.org')) return Response.json({ ok: !telegramFails })
    if (url.includes('max.ru/messages')) return Response.json({ message: { id: 'test' } })
    throw Error('unhandled stub')
  }
  t.mock.method(globalThis, 'fetch', fake)
  const { db, config } = await import('../store.js')
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
    for (const key of Object.keys(configForTest)) {
      if (old[key] === undefined) delete process.env[key]
      else process.env[key] = old[key]
    }
  })
  db.prepare('UPDATE config SET json=?').run(JSON.stringify({ ...config(), demo: false }))
  const { charge, hook, refundOrder, payInfo, protectCharge } = await import('../payments.js')
  const { getOrder, deliver, outbox } = await import('../integrations.js')
  const { courier, protectDelivery } = await import('../courier.js')
  const day = new Date(Date.now() + 10800000).toISOString().slice(0, 10)
  const row = {
    quote: { seq: 1, state: 'accepted', total: 3000, deposit: 1200, delivery: 400 },
    total: 3000,
    delivery: true,
    dispatchConsent: true,
    demo: false,
    phone: '+70000000001',
    name: 'Тест',
    address: 'Петербург, улица тестов',
  }
  db.prepare("INSERT INTO orders(id,day,status,paid,json) VALUES(1,?,'Готов',0,?)").run(
    day,
    JSON.stringify(row),
  )
  const pay = { action: 'pay', paid: 0, quoteSeq: 1, amount: 1200, mode: 'live', confirm: true }
  await assert.rejects(charge(1, { ...pay, amount: 1 }))
  await assert.rejects(charge(1, pay))
  assert.throws(() => protectCharge(1))
  await charge(1, { action: 'check' })
  assert.equal(calls[0].headers['Idempotence-Key'], calls[1].headers['Idempotence-Key'])
  assert.equal(calls[0].body.confirmation.return_url, 'https://example.test/order?return=1')
  const forged = { event: 'payment.succeeded', object: { id: payment.id, status: 'succeeded', paid: true } }
  await hook(forged)
  assert.equal(getOrder(1).paid, 0)
  payment = { ...payment, status: 'succeeded', paid: true, amount: { value: '10.00', currency: 'RUB' } }
  await assert.rejects(hook(forged))
  assert.equal(getOrder(1).paid, 0)
  payment.amount.value = '1200.00'
  await Promise.all([hook(forged), hook(forged)])
  await hook(forged)
  assert.equal(getOrder(1).paid, 1200)
  await assert.rejects(charge(1, { ...pay, amount: 1800 }))
  assert.throws(() => protectCharge(1, 0))
  const info = payInfo(getOrder(1), true)
  assert.equal(info.due, 1800)
  const refund = { charge: info.charges[0].id, amount: 1200, confirm: true }
  await refundOrder(1, refund)
  await assert.rejects(refundOrder(1, refund))
  assert.equal(getOrder(1).paid, 0)
  await deliver()
  assert.ok(outbox().some((m) => m.channel === 'Telegram' && m.status === 'queued'))
  assert.ok(outbox().some((m) => m.channel === 'MAX' && m.status === 'sent'))
  telegramFails = false
  db.exec("UPDATE outbox SET next=0 WHERE status='queued'")
  await deliver()
  assert.ok(outbox().every((m) => m.status === 'sent' && !m.body.includes(row.phone)))
  const estimate = await courier(1, { action: 'estimate', weight: 3 })
  assert.equal(estimate.estimate, 380.5)
  await courier(1, { action: 'create', confirm: true })
  assert.throws(() => protectDelivery(1))
  await assert.rejects(courier(1, { action: 'create', confirm: true }))
  assert.equal(calls.filter((c) => c.url.includes('/claims/create?')).length, 1)
  assert.ok(!calls.some((c) => c.url.includes('/claims/accept?')))
  claim = {
    ...claim,
    status: 'ready_for_approval',
    version: 2,
    pricing: { offer: { price: '360.00', price_with_vat: '400.00' } },
  }
  const s = await courier(1, { action: 'sync' })
  assert.equal(s.price, 400)
  await assert.rejects(courier(1, { action: 'accept', version: 1, price: 400, confirm: true }))
  await courier(1, { action: 'accept', version: 2, price: 400, confirm: true })
  assert.deepEqual(calls.at(-1).body, { version: 2 })
  await assert.rejects(courier(1, { action: 'cancel', confirm: true }))
  assert.ok(!calls.some((c) => c.url.includes('/claims/cancel?')))
  denyCancel = false
  await courier(1, { action: 'cancel', confirm: true })
  assert.deepEqual(calls.at(-1).body, { version: 2, cancel_state: 'free' })
  protectDelivery(1)
})
