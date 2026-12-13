import WebSocket from 'ws'
import { greetingFor } from './greeting.mjs'

const hz = 16000
export function vapiPayload(route, channel, team) {
  return {
    assistantId: route.assistantId,
    assistantOverrides: {
      firstMessageMode: 'assistant-speaks-first',
      firstMessage: greetingFor(route, channel === 'Phone'),
      variableValues: {
        switchboardInstructions: route.instructions,
        switchboardTeam: team,
        switchboardLanguage: route.language === 'es' ? 'Spanish' : 'English',
      },
      artifactPlan: { recordingEnabled: false, loggingEnabled: false, transcriptPlan: { enabled: false } },
      clientMessages: [
        'transcript',
        'tool-calls',
        'speech-update',
        'user-interrupted',
        'status-update',
        'hang',
      ],
    },
    transport: {
      provider: 'vapi.websocket',
      audioFormat: { format: 'pcm_s16le', container: 'raw', sampleRate: hz },
    },
  }
}
export function wantsHuman(event) {
  const msg = event.message || event
  if (msg.type === 'tool-calls')
    return (msg.toolCallList || msg.toolCalls || []).some((t) => t.function?.name === 'request_human')
  if (msg.type !== 'transcript' || msg.role !== 'user' || msg.transcriptType !== 'final') return false
  const phrase = String(msg.transcript || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
  return /^(?:an? |un |una )?(?:human|person|agent|representative|persona|agente|representante|humano)(?: please| por favor)?[.!?]*$|\b(?:speak|talk|connect|transfer)(?: me)? (?:with|to) (?:a |an )?(?:real |live )?(?:person|human|agent|representative)\b|\b(?:hablar con|pasame con|comunicarme con) (?:un |una )?(?:persona|agente|representante|humano|asesor)\b/.test(
    phrase,
  )
}
export function vapiBridge(
  env,
  media,
  {
    request = fetch,
    socket = (url) => new WebSocket(url, { maxPayload: 1048576, handshakeTimeout: 7000 }),
  } = {},
) {
  const key = env.VAPI_PRIVATE_KEY?.trim()
  if (!key) return null
  const max = Math.min(20, Math.max(1, Number.parseInt(env.VAPI_CONCURRENCY, 10) || 3))
  const duration = Math.min(1800, Math.max(30, Number.parseInt(env.VAPI_MAX_SECONDS, 10) || 300))
  return {
    max,
    async run({ call, route, caller, team, signal, connected }) {
      // The assistant receives only the original caller's track, never a conference mix.
      const {
        Room,
        RoomEvent,
        AudioSource,
        AudioFrame,
        AudioStream,
        TrackSource,
        TrackKind,
        LocalAudioTrack,
        TrackPublishOptions,
      } = await import('@livekit/rtc-node')
      signal.throwIfAborted()
      const room = new Room()
      let resolve,
        ended = false,
        ws,
        track,
        source,
        reader,
        started = false,
        playing = false,
        output = Buffer.alloc(0),
        firstAudio = false
      const done = new Promise((r) => (resolve = r))
      const controller = new AbortController()
      const stop = (why) => {
        if (ended) return
        ended = true
        controller.abort()
        if (ws?.readyState === 1) ws.send(JSON.stringify({ type: 'end-call' }))
        if (ws?.readyState === 0 || ws?.readyState === 1) ws.close()
        if (reader) reader.cancel().catch(() => {})
        source?.clearQueue()
        resolve(why)
      }
      const abort = () => stop('cancelled')
      signal.addEventListener('abort', abort, { once: true })
      const setup = setTimeout(() => stop('unavailable'), 22000)
      const cap = setTimeout(() => stop('limit'), duration * 1000)
      function control(bytes) {
        const event = JSON.parse(bytes.toString())
        const msg = event.message || event
        if (wantsHuman(msg)) return stop('requested')
        if (
          msg.type === 'user-interrupted' ||
          (msg.type === 'speech-update' && msg.role === 'user' && msg.status === 'started')
        ) {
          output = Buffer.alloc(0)
          source.clearQueue()
        }
        if (msg.type === 'hang' || (msg.type === 'status-update' && msg.status === 'ended'))
          stop('disconnected')
      }
      async function play() {
        if (playing) return
        playing = true
        try {
          while (!ended && output.length >= 640) {
            const block = output.subarray(0, 640)
            output = output.subarray(640)
            const samples = new Int16Array(320)
            Buffer.from(samples.buffer).set(block)
            await source.captureFrame(new AudioFrame(samples, hz, 1, 320))
          }
        } finally {
          playing = false
        }
      }
      async function receive(remote) {
        const input = new AudioStream(remote, { sampleRate: hz, numChannels: 1, frameSizeMs: 20 })
        reader = input.getReader()
        while (!ended) {
          const frame = await reader.read()
          if (ended || frame.done) break
          if (ws?.readyState === 1) {
            if (ws.bufferedAmount > hz * 2) return stop('unavailable')
            const data = frame.value.data
            ws.send(Buffer.from(data.buffer, data.byteOffset, data.byteLength))
          }
        }
        if (!ended) stop('disconnected')
      }
      async function connectVapi() {
        const res = await request('https://api.vapi.ai/call', {
          method: 'POST',
          redirect: 'error',
          headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify(vapiPayload(route, call.type, team)),
        })
        if (!res.ok) throw Error('Vapi unavailable')
        const body = await res.json()
        if (ended) return
        const url = new URL(body.transport.websocketCallUrl)
        if (
          url.protocol !== 'wss:' ||
          !url.hostname.endsWith('.vapi.ai') ||
          url.username ||
          url.password ||
          (url.port && url.port !== '443')
        )
          throw Error('Unexpected voice endpoint')
        ws = socket(url.href)
        ws.on('error', () => stop('unavailable'))
        ws.on('close', () => stop('disconnected'))
        ws.on('message', (raw, binary) => {
          if (ended) return
          try {
            if (!binary) return control(raw)
            if (!raw.length) return
            if (!firstAudio) {
              firstAudio = true
              clearTimeout(setup)
              connected()
            }
            if (output.length + raw.length > hz * 2 * 15) return stop('unavailable')
            output = Buffer.concat([output, raw])
            play().catch(() => stop('unavailable'))
          } catch {
            stop('unavailable')
          }
        })
      }
      let incoming
      function start() {
        if (ended || started || !incoming || !track) return
        started = true
        receive(incoming).catch(() => stop('unavailable'))
        connectVapi().catch(() => stop('unavailable'))
      }
      room.on(RoomEvent.TrackSubscribed, (remote, pub, p) => {
        if (p.identity !== caller || remote.kind !== TrackKind.KIND_AUDIO) return
        incoming = remote
        start()
      })
      room.on(RoomEvent.DtmfReceived, (code, digit, p) => {
        if (p?.identity === caller && (digit === '0' || code === 0)) stop('requested')
      })
      room.on(RoomEvent.ParticipantDisconnected, (p) => {
        if (p.identity === caller) stop('left')
      })
      room.on(RoomEvent.Disconnected, () => stop('disconnected'))
      async function join() {
        const { token } = await media.grant(call.room, 'ai-' + call.id, route.name + ' · AI')
        if (ended) return
        await room.connect((env.LIVEKIT_INTERNAL_URL || env.LIVEKIT_URL).replace(/^http/, 'ws'), token, {
          autoSubscribe: true,
          dynacast: true,
        })
        if (ended) {
          await room.disconnect()
          return
        }
        source = new AudioSource(hz, 1, 120)
        const mic = LocalAudioTrack.createAudioTrack('assistant', source)
        const opts = new TrackPublishOptions()
        opts.source = TrackSource.SOURCE_MICROPHONE
        track = mic
        await room.localParticipant.publishTrack(mic, opts)
        start()
      }
      join().catch(() => stop('unavailable'))
      const why = await done
      clearTimeout(cap)
      clearTimeout(setup)
      signal.removeEventListener('abort', abort)
      await room.disconnect().catch(() => {})
      await track?.close(true).catch(() => {})
      return why
    },
  }
}
