import WebSocket, { WebSocketServer } from 'ws'
import { vapiBridge } from './server/vapi.mjs'
import { once } from 'node:events'
// The private Docker network has no outside route or published ports.
import {
  Room,
  RoomEvent,
  AudioSource,
  AudioFrame,
  LocalAudioTrack,
  TrackPublishOptions,
  TrackSource,
  AudioStream,
} from '@livekit/rtc-node'
import { SipClient } from 'livekit-server-sdk'
import { setTimeout as pause } from 'node:timers/promises'
import { provision } from './scripts/trunks.mjs'
import { media } from './server/media.mjs'
import { createDesk } from './server/desk.mjs'
import { networkInterfaces } from 'node:os'
import assert from 'node:assert/strict'
const env = process.env
assert.equal(env.LIVEKIT_INTERNAL_URL, 'http://127.0.0.1:7880')
assert.equal(env.LIVEKIT_API_KEY, 'localtest')
const ip = Object.values(networkInterfaces())
  .flat()
  .find((i) => i.family === 'IPv4' && !i.internal).address
const sip = new SipClient(env.LIVEKIT_INTERNAL_URL, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET)
const a = media(env)
for (let i = 0; i < 25; i++) {
  if (
    await a
      .list()
      .then(() => true)
      .catch(() => false)
  )
    break
  await pause(600)
}
await pause(1500)
const origin = '+14155550111',
  dest = '+14155550112'
const cfg = {
  numbers: [origin, dest],
  sourceNetworks: [ip, '127.0.0.1'],
  address: ip + ':5060',
  transport: 'udp',
}
const ids = await provision(cfg, sip)
assert.deepEqual(await provision(cfg, sip), ids)
console.log('Private trunks and dispatch rule provisioned')
Object.assign(env, ids, { SIP_ALLOWED_PREFIXES: '+141555501' })
const m = media(env)
// Real SIP legs and WebRTC audio. Replace only the paid Vapi API and its socket with a local tone server.
assert.deepEqual(await m.checkTrunks(dest), { inbound: true, outbound: true, dispatch: true, telnyx: false })
await assert.rejects(m.dial('unused', dest, '+14155550199'), /Caller ID/)
const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 })
await once(wss, 'listening')
let fromCaller = 0,
  ended = false
wss.on('connection', (socket) => {
  socket.on('message', (chunk, binary) => {
    if (!binary) {
      ended = JSON.parse(chunk.toString()).type === 'end-call'
      return
    }
    assert.equal(chunk.length % 2, 0)
    const pcm = new Int16Array(chunk.buffer, chunk.byteOffset, chunk.length / 2)
    if (pcm.some((n) => Math.abs(n) > 1200)) fromCaller++
    const tone = Int16Array.from({ length: 320 }, (_, i) =>
      Math.round(9600 * Math.sin((2 * Math.PI * 600 * i) / 16000)),
    )
    socket.send(tone.buffer)
  })
})
const ai = vapiBridge({ ...env, VAPI_PRIVATE_KEY: 'test-key' }, m, {
  request: async (url, opts) => {
    assert.equal(url, 'https://api.vapi.ai/call')
    const body = JSON.parse(opts.body)
    assert.equal(body.transport.audioFormat.sampleRate, 16000)
    assert.match(body.assistantOverrides.firstMessage, /Press zero|button on your screen/)
    return Response.json({ transport: { websocketCallUrl: 'wss://api.vapi.ai/test/transport' } })
  },
  socket: () => new WebSocket('ws://127.0.0.1:' + wss.address().port),
})
const d = createDesk({ path: ':memory:', media: m, adminKey: env.ADMIN_KEY, local: false, ai })
const session = d.login(env.ADMIN_KEY)
const op = (action, p = {}) => d.request({ action, ...p }, session)
const q = (await op('desk')).queues[1]
await op('queue', { id: q.id, name: q.name, phone: dest })
const support = (await op('desk')).queues[0]
await op('queue', { id: support.id, name: support.name, phone: origin })
const { secret } = await op('agent', { name: 'Dialer', queues: [support.id] })
const callerSession = d.login(secret)
const outbound = (action, params) => d.request({ action, ...params }, callerSession)
async function endpoint(token, hz) {
  const room = new Room()
  const state = { frames: 0, room, stopped: false }
  room.on(RoomEvent.TrackSubscribed, async (track) => {
    const stream = new AudioStream(track)
    for await (const frame of stream) {
      if (frame.data.some((n) => Math.abs(n) > 1200)) state.frames++
      if (state.stopped) break
    }
  })
  await room.connect('ws://127.0.0.1:7880', token, { autoSubscribe: true, dynacast: true })
  const src = new AudioSource(16000, 1)
  const track = LocalAudioTrack.createAudioTrack('mic', src)
  const opts = new TrackPublishOptions()
  opts.source = TrackSource.SOURCE_MICROPHONE
  await room.localParticipant.publishTrack(track, opts)
  const pcm = Int16Array.from({ length: 320 }, (_, i) =>
    Math.round(9500 * Math.sin((2 * Math.PI * hz * i) / 16000)),
  )
  state.pump = (async () => {
    while (!state.stopped) await src.captureFrame(new AudioFrame(pcm, 16000, 1, 320))
  })()
  return state
}
await op('routing', {
  ...q.routing,
  id: q.id,
  phone: dest,
  mode: 'ai',
  phoneAI: true,
  assistantId: '8119dcff-433f-4986-b4d5-b740e8781429',
})
const { id: outId } = await outbound('start', { queue: support.id, phone: dest })
const left = await endpoint((await outbound('media', { id: outId })).token, 400)
let problem
const call = outbound('dial', { id: outId, phone: dest }).catch((e) => {
  problem = e
})
const timeout = Date.now() + 17000
while (Date.now() < timeout && !problem) {
  await d.sync()
  if ((await op('desk')).calls.some((c) => c.type === 'Phone')) break
  await pause(350)
}
if (problem) throw problem
const list = (await op('desk')).calls.filter((c) => c.type === 'Phone')
assert.equal(list.length, 1)
assert.equal(list[0].queue, q.id)
assert.equal(list[0].phone, origin)
assert.equal(list[0].owner, 'vapi')
const until = Date.now() + 14500
while (Date.now() < until && (fromCaller < 15 || left.frames < 15) && !problem) await pause(150)
if (problem) throw problem
console.log('Non-silent frames across SIP ↔ Vapi test socket', fromCaller, left.frames)
assert.ok(fromCaller >= 15 && left.frames >= 15)
await left.room.localParticipant.publishDtmf(0, '0')
const deadline = Date.now() + 6000
const incoming = async () => (await op('desk')).calls.find((c) => c.id === list[0].id)
while (Date.now() < deadline && (await incoming())?.owner) await pause(120)
assert.equal((await incoming()).handoff, 'Caller requested a person')
assert.equal(ended, true)
console.log('Phone keypad 0 ended the AI session and requeued the original call')
left.frames = 0
console.log('Outbound SIP reached the inbound gateway and routed to Sales')
await op('answer', { id: list[0].id })
assert.equal((await op('desk')).mine, list[0].id)
const right = await endpoint((await op('media', { id: list[0].id })).token, 700)
const result = await call
if (problem) throw problem
assert.ok(result.answered)
const limit = Date.now() + 7000
while (Date.now() < limit && (left.frames < 15 || right.frames < 15)) await pause(200)
console.log('Non-silent frames received at each endpoint', left.frames, right.frames)
assert.ok(left.frames >= 15 && right.frames >= 15, 'Missing audio in one or more directions')
left.stopped = right.stopped = true
await Promise.all([left.pump, right.pump])
await op('end', { id: list[0].id })
await outbound('end', { id: outId })
await pause(500)
assert.equal((await op('desk')).history.find((h) => h.id === list[0].id).phone, origin)
console.log('Phone queue, audio, pickup and call log verified')
fromCaller = 0
ended = false
const guest = await op('join', { link: q.link, name: 'Web guest', acceptAI: true })
const client = await endpoint((await op('guestMedia', guest)).token, 550)
const stopAt = Date.now() + 12000
while (Date.now() < stopAt && (fromCaller < 15 || client.frames < 15)) await pause(100)
assert.ok(fromCaller >= 15 && client.frames >= 15)
const active = (await op('desk')).calls.find((c) => c.type === 'Browser')
assert.equal(active.ai, 'talking')
await op('takeover', { id: active.id })
assert.equal(ended, true)
assert.equal((await op('guest', guest)).ready, true)
client.frames = 0
const staff = await endpoint((await op('media', { id: active.id })).token, 650)
const untilStaff = Date.now() + 6000
while (Date.now() < untilStaff && (staff.frames < 15 || client.frames < 15)) await pause(150)
assert.ok(staff.frames >= 15 && client.frames >= 15)
console.log('Browser caller stayed connected across AI → human takeover', client.frames, staff.frames)
client.stopped = staff.stopped = true
await Promise.all([client.pump, staff.pump])
await op('end', { id: active.id })
await pause(300)
d.close()
await import('./server/index.mjs')
await pause(200)
assert.equal((await fetch('http://127.0.0.1:4173/health')).ok, true)
console.log('Container health check passed')
process.exit(0)
