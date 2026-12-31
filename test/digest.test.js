import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { tasksFor, digestBody } from '../public/tasks.js'

test('Срочность, предоплата, доставка, возврат и долг закрытого заказа', () => {
  const base = {
    id: 1,
    day: '2026-01-04',
    time: '15:00',
    status: 'Подтверждён',
    total: 3400,
    paid: 1200,
    quote: { state: 'accepted', deposit: 1500 },
    delivery: true,
  }
  const orders = [
    base,
    { ...base, id: 2, status: 'Выдан' },
    { ...base, id: 3, status: 'Отменён' },
    { ...base, id: 4, status: 'Готов', dispatchStatus: 'ready_for_approval', paid: 3400 },
  ]
  const tasks = tasksFor(orders, '2026-01-03', '2026-01-04')
  assert.equal(tasks[0].priority, 0)
  assert.equal(tasks.find((t) => t.id === 1 && t.type === 'money').amount, 300)
  assert.equal(tasks.find((t) => t.id === 2).amount, 2200)
  assert.equal(tasks.find((t) => t.id === 3).amount, 1200)
  assert.equal(tasks.find((t) => t.id === 4).title, 'Подтвердить тариф курьера')
  assert.equal(tasks.filter((t) => [2, 3, 4].includes(t.id)).length, 3)
  const body = digestBody(orders, '2026-01-03', '2026-01-04')
  assert.ok(body.includes('на завтра — 2'))
  assert.ok(!body.includes('3400'))
})

test('Сводка по Москве один раз за день. Учебная очередь изолирована от рабочего расписания', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pony-digest-'))
  process.env.DATA_DIR = dir
  const { db, config } = await import('../store.js')
  await import('../courier.js')
  const { sendDigest, digestPreview, configureDigest } = await import('../digest.js')
  const { outbox } = await import('../integrations.js')
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true })
  })
  db.prepare(
    "INSERT INTO orders(day,load,status,paid,json,nonce) VALUES('2026-01-03',1,'Новый',0,?,'x')",
  ).run(JSON.stringify({ name: 'Мария', address: 'Улица', demo: true, phone: '0000000000' }))
  const now = Date.parse('2026-01-03T06:00:00Z')
  assert.equal(sendDigest(now), false)
  assert.throws(() => configureDigest({ hour: 25, demo: true }))
  assert.throws(() => configureDigest({ hour: 9, demo: false }))
  configureDigest({ hour: 9, demo: true })
  assert.equal(sendDigest(now - 1), false)
  assert.equal(sendDigest(now), true)
  assert.equal(sendDigest(now + 10000), false)
  assert.equal(outbox().length, 2)
  for (const m of outbox()) {
    assert.equal(m.status, 'demo')
    assert.ok(m.body.includes('№1'))
    assert.doesNotMatch(m.body, /Мария|Улица|000000/)
  }
  assert.equal(sendDigest(now + 86400000), true)
  db.prepare('UPDATE config SET json=?').run(JSON.stringify({ ...config(), demo: false }))
  assert.equal(sendDigest(now + 2 * 86400000), false)
  assert.ok(!digestPreview(now).body.includes('№1'))
  assert.equal(outbox().length, 4)
})
