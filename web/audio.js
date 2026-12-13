import { Room, RoomEvent, Track } from 'livekit-client'
import { useEffect, useRef, useState } from 'react'
import { api } from './common'
export const micOptions = () => ({
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  ...(localStorage.mic ? { deviceId: { ideal: localStorage.mic } } : {}),
})
export async function preflight() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: micOptions() })
    stream.getTracks().forEach((t) => t.stop())
  } catch {
    throw Error('Allow microphone access in your browser before calling.')
  }
}
export function useAudio({ id, ticket, hold }) {
  const [status, set] = useState('Connecting'),
    [muted, mute] = useState(false),
    [people, list] = useState([]),
    [blocked, block] = useState(false)
  const [retry, reset] = useState(0)
  const room = useRef(),
    desired = useRef(),
    elements = useRef(new Set())
  desired.current = { hold, muted }
  useEffect(() => {
    const r = new Room({ audioCaptureDefaults: micOptions(), disconnectOnPageLeave: true })
    room.current = r
    let live = true
    set('Connecting')
    const refresh = () => {
      if (!live) return
      list(
        [r.localParticipant, ...r.remoteParticipants.values()].map((p) => ({
          identity: p.identity,
          name: p.name || p.identity,
          muted: !p.isMicrophoneEnabled,
          speaking: p.isSpeaking,
          me: p === r.localParticipant,
          phone: p.attributes?.['sip.callStatus'],
        })),
      )
    }
    r.on(RoomEvent.TrackSubscribed, (t) => {
      if (!live || t.kind !== Track.Kind.Audio) return
      const el = t.attach()
      el.muted = !!desired.current.hold
      elements.current.add(el)
      document.body.append(el)
      el.play().catch(() => {
        if (live) block(true)
      })
    }).on(RoomEvent.TrackUnsubscribed, (t) => {
      t.detach().forEach((el) => {
        elements.current.delete(el)
        el.remove()
      })
    })
    for (const evt of [
      RoomEvent.ParticipantConnected,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.ParticipantAttributesChanged,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.TrackPublished,
      RoomEvent.TrackUnpublished,
      RoomEvent.ActiveSpeakersChanged,
      RoomEvent.LocalTrackPublished,
      RoomEvent.TrackSubscribed,
    ])
      r.on(evt, refresh)
    r.on(RoomEvent.AudioPlaybackStatusChanged, () => live && block(!r.canPlaybackAudio))
    r.on(RoomEvent.Reconnecting, () => live && set('Reconnecting'))
    r.on(RoomEvent.Reconnected, () => live && set('Connected'))
    r.on(RoomEvent.Disconnected, () => live && set('Disconnected'))
    async function start() {
      try {
        const { url, token } = await api(ticket ? 'guestMedia' : 'media', { ticket, id })
        if (!live || !token) return
        await r.connect(url, token)
        if (!live) {
          await r.disconnect()
          return
        }
        await r.localParticipant.setMicrophoneEnabled(!desired.current.hold && !desired.current.muted)
        if (live) {
          refresh()
          set('Connected')
        }
      } catch (e) {
        if (live) {
          set('Audio unavailable')
          console.warn('Audio connection failed', e.name)
        }
      }
    }
    start()
    return () => {
      live = false
      r.disconnect()
      r.removeAllListeners()
      for (const el of elements.current) {
        el.srcObject = null
        el.remove()
      }
      elements.current.clear()
    }
  }, [id, ticket, retry])
  useEffect(() => {
    for (const el of elements.current) el.muted = !!hold
    if (status === 'Connected')
      room.current.localParticipant.setMicrophoneEnabled(!hold && !muted).catch(() => set('Microphone error'))
  }, [hold, muted, status])
  return {
    status,
    people,
    muted,
    blocked,
    toggle: () => mute((v) => !v),
    reconnect: () => reset((v) => v + 1),
    play: async () => {
      await room.current.startAudio()
      block(false)
    },
    dtmf: (digit) => room.current.localParticipant.publishDtmf('0123456789*#'.indexOf(digit), digit),
  }
}
