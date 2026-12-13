import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createDesk } from '../server/desk.mjs'
import { providers } from '../server/providers.mjs'
import { domestic } from '../server/routing.mjs'
import { provision } from '../scripts/trunks.mjs'
import { wantsHuman, vapiPayload } from '../server/vapi.mjs'
import { setImmediate as flush } from 'node:timers/promises'
const assistantId = '8119dcff-433f-4986-b4d5-b740e8781429'
const make = async (t, overrides = {}) => {
  const sessions = []
  const ai = {
    max: 2,
    run: async (job) =>
      new Promise((resolve) => {
        sessions.push({ ...job, resolve })
        job.signal.addEventListener('abort', () => resolve('cancelled'), { once: true })
        job.connected()
      }),
  }
  const dialled = []
  const desk = createDesk({
    path: ':memory:',
    local: false,
    adminKey: 'key',
    ai,
    media: {
      close: async () => {},
      list: async () => [],
      members: async () => [{ identity: 'agent-owner-0' }],
      grant: async (room) => room,
      kick: async () => {},
      outbound: true,
      prefixes: ['+1', '+52', '+502'],
      dial: async (...a) => {
        dialled.push(a)
        return true
      },
    },
    ...overrides,
  })
  t.after(() => desk.close())
  const as =
    (session) =>
    (action, args = {}) =>
      desk.request({ action, ...args }, session)
  const admin = as(desk.login('key'))
  const [q, next] = (await admin('desk')).queues
  const save = (config = {}) =>
    admin('routing', { ...q.routing, id: q.id, mode: 'ai', assistantId, escalate: next.id, ...config })
  const call = async (acceptAI = true) => admin('join', { name: 'First', link: q.link, acceptAI })
  const first = async () => (await admin('desk')).calls[0]
  return { admin, desk, as, first, sessions, dialled, q, next, save, call }
}
test('Domestic calling separates US and Mexico, Guatemala and other +1 countries', () => {
  for (const [raw, country, expected] of [
    ['4155550123', 'US', '+14155550123'],
    ['55 1234 5678', 'MX', '+525512345678'],
    ['2234-5678', 'GT', '+50222345678'],
    ['+50255551234', 'GT', '+50255551234'],
    ['+14165550100', 'US', null],
    ['+18765550123', 'US', null],
    ['+14155550123', 'GT', null],
    ['+5215512345678', 'MX', null],
    ['+525512345678', 'US', null],
    ['+19005550111', 'US', null],
    ['911', 'US', null],
  ])
    assert.equal(domestic(raw, country), expected, raw)
})
test('Dial pad and in-call add enforce the same local caller ID and destination', async (t) => {
  const { admin, q, save, dialled } = await make(t)
  await save({ country: 'MX', phone: '5512345678' })
  await assert.rejects(admin('start', { queue: q.id, phone: '+14155550123' }), /regions/)
  const { id } = await admin('start', { queue: q.id, phone: '5512345679' })
  await assert.rejects(admin('dial', { id, phone: '+50255551234' }), /regions/)
  await admin('dial', { id, phone: '5512345679' })
  assert.deepEqual(dialled[0].slice(1), ['+525512345679', '+525512345678'])
  await assert.rejects(save({ country: 'US' }), /Finish calls/)
})
test('A browser caller may decline AI and a missing key never starts a paid call', async (t) => {
  for (const enabled of [true, false]) {
    const { admin, save, call, first, sessions } = await make(t, enabled ? {} : { ai: null })
    await save()
    await call(!enabled)
    const { id, owner } = await first()
    assert.equal(owner, null)
    await admin('answer', { id })
    await admin('end', { id })
    assert.equal(sessions.length, 0)
  }
})
test('Requesting a human cancels AI, routes to the chosen team once and retains the room', async (t) => {
  const { admin, next, first, call, save, sessions, desk } = await make(t)
  await save()
  const ticket = await call()
  assert.equal((await first()).ai, 'talking')
  const room = await admin('guestMedia', ticket)
  await admin('human', ticket)
  assert.equal(sessions[0].signal.aborted, true)
  assert.equal((await first()).queue, next.id)
  assert.equal((await admin('guest', ticket)).position, 1)
  await desk.sync()
  const { id } = await first()
  await admin('answer', { id })
  assert.equal(await admin('media', { id }), room)
  assert.equal(sessions.length, 1)
  await admin('end', { id })
  assert.equal((await admin('desk')).history[0].aiName, 'Alex')
})
test('Secrets and prompts remain admin-only. Only assigned agents can take over', async (t) => {
  const { desk, admin, as, q, next, save, call, first, sessions } = await make(t)
  await save({ instructions: 'Private support policy' })
  const sales = as(desk.login((await admin('agent', { name: 'Sales', queues: [next.id] })).secret))
  const team = as(desk.login((await admin('agent', { name: 'Team', queues: [q.id] })).secret))
  await call()
  const { id } = await first()
  assert.ok(!JSON.stringify(await team('desk')).includes('Private support policy'))
  assert.ok(!JSON.stringify(await team('desk')).includes(assistantId))
  await assert.rejects(team('routing', { id: q.id }), /denied/)
  await assert.rejects(team('checkProvider', { provider: 'telnyx' }), /denied/)
  await assert.rejects(sales('takeover', { id }), /denied/)
  const result = await Promise.allSettled([team('takeover', { id }), admin('takeover', { id })])
  assert.deepEqual(
    result.map((r) => r.status),
    ['fulfilled', 'rejected'],
  )
  assert.equal(sessions[0].signal.aborted, true)
  assert.equal((await team('desk')).mine, id)
})
test('Delayed pickup cancels on answer and fires once if nobody responds', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 5000000 })
  const { desk, admin, save, call, first, sessions } = await make(t)
  await save({ mode: 'overflow', seconds: 10 })
  await call()
  t.mock.timers.tick(8000)
  await desk.sync()
  assert.equal(sessions.length, 0)
  const { id } = await first()
  await admin('answer', { id })
  t.mock.timers.tick(4000)
  await desk.sync()
  assert.equal(sessions.length, 0)
  await admin('end', { id })
  await call()
  t.mock.timers.tick(10001)
  await desk.sync()
  await flush()
  assert.equal(sessions.length, 1)
  sessions[0].resolve('unavailable')
  await flush()
  assert.equal((await first()).handoff, 'AI unavailable')
  t.mock.timers.tick(20000)
  await desk.sync()
  assert.equal(sessions.length, 1)
})
test('Vapi receives selected settings, disclosure and no contact notes or secrets', () => {
  const route = {
    assistantId,
    name: 'Ana',
    language: 'es',
    instructions: 'Use Spanish.',
    greeting: '¡Bienvenidos!',
    notes: 'Do not send',
  }
  const body = vapiPayload(route, 'Phone', 'Ayuda')
  assert.ok(body.assistantOverrides.firstMessage.includes('marca cero'))
  assert.equal(body.assistantOverrides.variableValues.switchboardInstructions, 'Use Spanish.')
  assert.equal(body.assistantOverrides.artifactPlan.recordingEnabled, false)
  assert.equal(body.transport.provider, 'vapi.websocket')
  assert.ok(!JSON.stringify(body).includes('Do not send'))
  const msg = { type: 'transcript', transcriptType: 'final', role: 'user' }
  for (const transcript of ['I need to speak with a human', 'Quiero hablar con una persona', 'Agente'])
    assert.ok(wantsHuman({ ...msg, transcript }))
  assert.ok(!wantsHuman({ ...msg, transcript: 'Agent', role: 'assistant' }))
  assert.ok(wantsHuman({ type: 'tool-calls', toolCallList: [{ function: { name: 'request_human' } }] }))
})
test('Provider checks use fixed destinations and return minimal results', async () => {
  const services = providers(
    { TELNYX_API_KEY: 't', VAPI_PRIVATE_KEY: 'v', TELNYX_CONNECTION_ID: '123' },
    async (url, opts) => {
      assert.equal(opts.redirect, 'error')
      if (String(url).startsWith('https://api.telnyx.com/v2/phone_numbers?')) {
        assert.equal(opts.headers.Authorization, 'Bearer t')
        return Response.json({
          data: [{ phone_number: '+14155550123', connection_id: '123', status: 'active' }],
        })
      }
      assert.equal(url, 'https://api.vapi.ai/assistant/' + assistantId)
      assert.equal(opts.headers.Authorization, 'Bearer v')
      return Response.json({
        id: assistantId,
        name: 'Ana',
        model: { messages: [{ content: '{{switchboardInstructions}}' }] },
        extra: 'secret',
      })
    },
  )
  assert.deepEqual(await services.assistant(assistantId), { name: 'Ana', template: true })
  assert.deepEqual(await services.number('+14155550123'), {
    owned: true,
    matches: true,
    assigned: true,
    status: 'active',
  })
  await assert.rejects(services.assistant('../example'))
})
test('Telnyx trunk setup pins destination, requires source restrictions and sends digest username', async () => {
  const config = {
    provider: 'telnyx',
    address: 'sip.telnyx.com',
    numbers: ['+14155550111'],
    sourceNetworks: ['192.0.2.17'],
    username: 'tester',
    password: 'secret',
    transport: 'tcp',
  }
  const sip = {
    listSipInboundTrunk: () => [],
    listSipOutboundTrunk: () => [],
    listSipDispatchRule: () => [],
    createSipDispatchRule: () => {},
    createSipInboundTrunk: () => ({ sipTrunkId: 'in' }),
    createSipOutboundTrunk: (_n, addr, _ns, opts) => {
      assert.equal(addr, 'sip.telnyx.com')
      assert.equal(opts.headers['X-Telnyx-Username'], 'tester')
      assert.equal(opts.transport, 2)
      return { sipTrunkId: 'out' }
    },
  }
  await assert.rejects(provision({ ...config, sourceNetworks: [] }, sip))
  await assert.rejects(provision({ ...config, address: 'other.invalid' }, sip))
  assert.deepEqual(await provision(config, sip), { SIP_INBOUND_ID: 'in', SIP_OUTBOUND_ID: 'out' })
})
