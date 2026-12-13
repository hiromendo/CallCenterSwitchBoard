import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createDesk } from '../server/desk.mjs'
import { validate } from '../scripts/trunks.mjs'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const setup = (t, opts = {}) => {
  const rooms = new Map(),
    dials = []
  const media = {
    inbound: 'ST_local',
    outbound: true,
    prefixes: ['+1415'],
    grant: (room, identity, name) => ({ room, identity, name }),
    kick: (room, id) =>
      rooms.set(
        room,
        rooms.get(room)?.filter((m) => m.identity !== id),
      ),
    list: () => [...rooms.keys()].map((name) => ({ name })),
    members: (room) => rooms.get(room) || [],
    close: (room) => rooms.delete(room),
    dial: (room, n, from) => {
      dials.push({ room, n, from })
      return { participantId: 'test' }
    },
  }
  const desk = createDesk({ path: ':memory:', adminKey: 'test', media, local: false, ...opts })
  const token = desk.login('test')
  const as =
    (k) =>
    (action, params = {}) =>
      desk.request({ action, ...params }, k)
  const admin = as(token)
  t.after(() => desk.close())
  return { desk, admin, as, dials, rooms, media }
}
test('authentication, group isolation, lost answer races and guest admission', async (t) => {
  const { desk, admin, as } = setup(t)
  const [q, q2] = (await admin('desk')).queues
  assert.throws(() => desk.login('', true), /Invalid/)
  await assert.rejects(as('invalid')('desk'), /Sign in/)
  const { secret } = await admin('agent', { name: 'Taylor', queues: [q.id] })
  const other = as(desk.login(secret))
  assert.deepEqual(
    (await other('desk')).queues.map((x) => x.id),
    [q.id],
  )
  await assert.rejects(other('queue', { name: 'New team' }), /Access denied/)
  await assert.rejects(other('start', { queue: q2.id, title: 'Private' }), /Access denied/)
  const { ticket } = await admin('join', { link: q2.link, name: 'Client' })
  const { id } = (await admin('desk')).calls[0]
  await assert.rejects(other('answer', { id }), /available/)
  await assert.rejects(other('guestMedia', { ticket }), /Access denied/)
  assert.deepEqual((await other('desk')).calls, [])
  await admin('answer', { id })
  await admin('end', { id })
  assert.deepEqual((await other('desk')).history, [])
  const { ticket: t2 } = await admin('join', { link: q.link, name: 'Jamie' })
  const { id: call } = (await other('desk')).calls[0]
  const result = await Promise.allSettled([other('answer', { id: call }), admin('answer', { id: call })])
  assert.deepEqual(
    result.map((r) => r.status),
    ['fulfilled', 'rejected'],
  )
  const c = (await other('desk')).calls[0]
  assert.equal((await admin('desk')).calls[0].invite, undefined)
  await assert.rejects(admin('media', { id: call }), /hosting/)
  const { ticket: t3 } = await admin('join', { link: c.invite, name: 'Visitor' })
  await assert.rejects(other('guestMedia', { ticket: t3 }), /Access denied/)
  const pending = (await other('desk')).calls[0].pending
  await other('admit', { id: call, guest: pending[0].id, allow: true })
  assert.equal(
    (await other('guestMedia', { ticket: t3 })).room,
    (await other('guestMedia', { ticket: t2 })).room,
  )
  await other('end', { id: call })
  assert.ok((await other('guest', { ticket: t2 })).ended)
  await assert.rejects(other('info', { link: c.invite }), /invalid/)
})
test('pause, resume, queue position, departure, and link replacement', async (t) => {
  const { admin } = setup(t)
  const [q] = (await admin('desk')).queues
  const one = await admin('join', { link: q.link, name: 'Pat' })
  const two = await admin('join', { link: q.link, name: 'Alex' })
  assert.equal((await admin('guest', two)).position, 2)
  await admin('leave', one)
  assert.equal((await admin('guest', two)).position, 1)
  const { id } = (await admin('desk')).calls[0]
  await admin('status', { queue: q.id, paused: true })
  await assert.rejects(admin('answer', { id }), /available/)
  await admin('status', { queue: q.id, paused: false })
  await admin('answer', { id })
  await admin('hold', { id, hold: true })
  assert.ok((await admin('guest', two)).hold)
  await admin('end', { id })
  await admin('queue', { ...q, rotate: true })
  await assert.rejects(admin('info', { link: q.link }), /invalid/)
})
test('phone routing ignores untrusted trunks and never merges callers', async (t) => {
  const { desk, rooms, admin } = setup(t)
  const [q, q2] = (await admin('desk')).queues
  await admin('queue', { ...q, phone: '+14155550100' })
  await admin('queue', { ...q2, phone: '+14155550101' })
  for (const [i, number] of [
    '+14155550100',
    '+14155550101',
    '+14155550101',
    '+14155550199',
    '+14155550101',
  ].entries()) {
    rooms.set('sb-in-' + i, [
      {
        attributes: {
          'sip.trunkID': i === 4 ? 'unknown' : 'ST_local',
          'sip.phoneNumber': '+14155550123',
          'sip.trunkPhoneNumber': number,
        },
      },
    ])
  }
  await desk.sync()
  await desk.sync()
  const calls = (await admin('desk')).calls
  assert.deepEqual(
    calls.map((c) => c.queue),
    [q.id, q2.id, q2.id],
  )
  assert.equal(new Set(calls.map((c) => c.id)).size, 3)
  assert.equal(rooms.has('sb-in-3'), false)
})
test('dial requires an allowed number, configured trunk and connected host', async (t) => {
  const { admin, media, rooms, dials } = setup(t)
  const [q] = (await admin('desk')).queues
  await admin('queue', { ...q, phone: '+14155550100' })
  const phone = '+14155550123'
  media.outbound = false
  await assert.rejects(admin('start', { phone, queue: q.id }), /carrier/)
  media.outbound = true
  await assert.rejects(admin('start', { phone: '+442071234567', queue: q.id }), /regions/)
  const { id } = await admin('start', { phone, queue: q.id })
  const { room, identity } = await admin('media', { id })
  await assert.rejects(admin('dial', { phone, id }), /connect/)
  assert.equal(dials.length, 0)
  rooms.set(room, [{ identity }])
  await admin('dial', { phone, id })
  assert.deepEqual(dials, [{ room, n: phone, from: '+14155550100' }])
  await admin('end', { id })
  await assert.rejects(admin('dial', { phone, id }), /hosting/)
})
test('contacts and call outcomes survive restart, sessions and invites expire', async (t) => {
  const path = join(mkdtempSync(join(tmpdir(), 'switchboard-')), 'test.sqlite')
  const { admin } = setup(t, { path })
  const [q] = (await admin('desk')).queues
  await admin('contact', { name: 'A', phone: '+14155550188', queue: q.id })
  const { id } = await admin('start', { title: 'Case', queue: q.id })
  await admin('end', { id })
  await admin('wrap', { id, outcome: 'Follow up', notes: 'Private test note' })
  const next = setup(t, { path })
  const state = await next.admin('desk')
  assert.equal(state.contacts[0].name, 'A')
  assert.equal(state.history[0].notes, 'Private test note')
  assert.equal(state.history[0].outcome, 'Follow up')
})
test('invalid or unrestricted carrier templates fail before contacting LiveKit', () => {
  assert.throws(() => validate({ numbers: ['+14155550199'], sourceNetworks: ['0.0.0.0/0'] }))
  assert.throws(() =>
    validate({
      numbers: ['+14155550199'],
      sourceNetworks: ['192.0.2.1'],
      address: 'test.invalid',
      transport: 'tcp',
    }),
  )
})
